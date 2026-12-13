import { strToU8, zipSync } from 'fflate';
import { buildExportTracks, sanitizeFileName } from '../domain/document';
import { pathMetaAt } from '../domain/track';
import type { ExportOptions, ExportTrack, PathMeta, PlanDocument, TrackLayer } from '../domain/types';
import { serializeGpx } from './gpx';

export type ExportMode = 'single' | 'merged';

export interface ExportFile {
  name: string;
  content: string;
}

export interface ExportPlan {
  files: ExportFile[];
  warnings: string[];
  pointCount: number;
  byteLength: number;
}

const NO_CONTENT_WARNING = '没有可导出的内容';

function stripGpxExtension(name: string): string {
  return name.replace(/\.gpx$/i, '').trim();
}

function insertBeforeExtension(fileName: string, suffix: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return `${fileName}${suffix}`;
  return `${fileName.slice(0, dot)}${suffix}${fileName.slice(dot)}`;
}

function uniqueFileName(fileName: string, used: Set<string>): string {
  let candidate = fileName;
  let index = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = insertBeforeExtension(fileName, ` (${index})`);
    index += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function singleFileName(layerName: string, used: Set<string>): string {
  const base = stripGpxExtension(sanitizeFileName(layerName)) || 'trail';
  return uniqueFileName(`${base}.gpx`, used);
}

function mergedFileName(requested: string): string {
  const base = stripGpxExtension(sanitizeFileName(requested)) || 'trail';
  return `${base}.gpx`;
}

function encodedLength(content: string): number {
  return new TextEncoder().encode(content).length;
}

function countExportedPoints(content: string): number {
  return content.match(/<trkpt /g)?.length ?? 0;
}

export function planExport(
  doc: PlanDocument,
  layerIds: string[],
  options: ExportOptions,
  mode: ExportMode,
): ExportPlan {
  const selectedIds = [...new Set(layerIds)];
  const warnings: string[] = [];

  if (mode === 'single') {
    const files: ExportFile[] = [];
    const usedNames = new Set<string>();
    let pointCount = 0;

    for (const layerId of selectedIds) {
      const built = buildExportTracks(doc, [layerId], options);
      warnings.push(...built.warnings);
      if (built.tracks.length === 0) continue;

      const layerName = built.tracks[0].name;
      const content = serializeGpx({
        name: layerName,
        tracks: built.tracks,
        includeWaypoints: options.includeWaypoints,
        includeElevation: options.includeElevation,
        includeTime: options.includeTime,
        includeRoutes: options.includeRoutes,
      });
      const exported = countExportedPoints(content);
      if (built.pointCount > exported) {
        warnings.push(`图层「${layerName}」跳过了 ${built.pointCount - exported} 个越界或无效点`);
      }
      pointCount += exported;
      files.push({
        name: singleFileName(layerName, usedNames),
        content,
      });
    }

    if (files.length === 0) warnings.push(NO_CONTENT_WARNING);
    return {
      files,
      warnings,
      pointCount,
      byteLength: files.reduce((total, file) => total + encodedLength(file.content), 0),
    };
  }

  const built = buildExportTracks(doc, selectedIds, options);
  warnings.push(...built.warnings);

  if (built.tracks.length === 0) {
    warnings.push(NO_CONTENT_WARNING);
    return { files: [], warnings, pointCount: 0, byteLength: 0 };
  }

  const fileName = mergedFileName(options.fileName);
  const gpxName = stripGpxExtension(fileName) || 'trail';
  const content = serializeGpx({
    name: gpxName,
    tracks: built.tracks,
    includeWaypoints: options.includeWaypoints,
    includeElevation: options.includeElevation,
    includeTime: options.includeTime,
    includeRoutes: options.includeRoutes,
  });

  const exported = countExportedPoints(content);
  if (built.pointCount > exported) {
    warnings.push(`合并导出跳过了 ${built.pointCount - exported} 个越界或无效点`);
  }
  return {
    files: [{ name: fileName, content }],
    warnings,
    pointCount: exported,
    byteLength: encodedLength(content),
  };
}

export function zipExportFiles(files: ExportFile[]): Uint8Array {
  const archive: Record<string, Uint8Array> = {};
  const usedNames = new Set<string>();

  for (const file of files) {
    const name = uniqueFileName(file.name, usedNames);
    archive[name] = strToU8(file.content);
  }

  return zipSync(archive);
}

export type PathExportMode = 'single' | 'merged' | 'by-leg' | 'by-path';

export interface PathSelection {
  layerId: string;
  pathIndex: number;
}

interface SelectedPathItem {
  layer: TrackLayer;
  pathIndex: number;
  segment: TrackLayer['track']['segments'][number];
  name: string;
  legId: string | null;
  legName: string | null;
}

interface SelectedPaths {
  items: SelectedPathItem[];
  warnings: string[];
  layerIds: string[];
}

function collectPathSelections(doc: PlanDocument, selections: PathSelection[]): SelectedPaths {
  const warnings: string[] = [];
  const items: SelectedPathItem[] = [];
  const layerIds: string[] = [];
  const seen = new Set<string>();
  for (const selection of selections) {
    const key = `${selection.layerId}:${selection.pathIndex}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const layer = doc.layers.find((item) => item.id === selection.layerId);
    if (!layer) {
      warnings.push('已忽略一个不存在的图层选择');
      continue;
    }
    if (!layerIds.includes(layer.id)) layerIds.push(layer.id);
    const segment = layer.track.segments[selection.pathIndex];
    if (!segment) {
      warnings.push(`图层「${layer.name}」的路径 ${selection.pathIndex + 1} 不存在`);
      continue;
    }
    const meta: PathMeta | null = pathMetaAt(layer.track, selection.pathIndex);
    const name = meta?.name ?? `路径 ${selection.pathIndex + 1}`;
    if (segment.length < 2) {
      warnings.push(`路径「${name}」没有可导出的轨迹点`);
      continue;
    }
    const legId = meta?.legId ?? null;
    const legName = legId
      ? (layer.legs ?? []).find((leg) => leg.id === legId)?.name ?? '未分配'
      : null;
    items.push({ layer, pathIndex: selection.pathIndex, segment, name, legId, legName });
  }
  return { items, warnings, layerIds };
}

function templateContext(item: SelectedPathItem | null, doc: PlanDocument, date: string) {
  return {
    doc: doc.name,
    layer: item?.layer.name ?? '',
    leg: item?.legName ?? '',
    path: item?.name ?? '',
    date,
  };
}

function renderTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/{(doc|layer|leg|path|date)}/g, (_, key: string) => values[key] ?? '');
}

function pathFileName(
  template: string,
  context: Record<string, string>,
  fallback: string,
  used: Set<string>,
): string {
  const rendered = template.trim() || fallback;
  const base = stripGpxExtension(sanitizeFileName(renderTemplate(rendered, context))) || 'trail';
  return uniqueFileName(`${base}.gpx`, used);
}

function serializeSelection(
  options: ExportOptions,
  name: string,
  items: SelectedPathItem[],
  pois: ExportTrack['pois'],
): ExportFile {
  const tracks: ExportTrack[] = [
    {
      name,
      segments: items.map((item) => item.segment),
      pois,
    },
  ];
  return {
    name,
    content: serializeGpx({
      name: stripGpxExtension(name) || 'trail',
      tracks,
      includeWaypoints: options.includeWaypoints,
      includeElevation: options.includeElevation,
      includeTime: options.includeTime,
      includeRoutes: options.includeRoutes,
    }),
  };
}

function defaultTemplate(mode: PathExportMode, hasMultipleLayers: boolean): string {
  if (mode === 'merged') return '{doc}';
  if (mode === 'single') return '{layer}';
  if (mode === 'by-leg') return '{doc}-{leg}';
  return hasMultipleLayers ? '{layer}-{path}' : '{path}';
}

export function planPathExport(
  doc: PlanDocument,
  selections: PathSelection[],
  options: ExportOptions,
  mode: PathExportMode,
  template = '',
): ExportPlan {
  const collected = collectPathSelections(doc, selections);
  const warnings = [...collected.warnings];
  const files: ExportFile[] = [];
  const usedNames = new Set<string>();
  const date = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const hasMultipleLayers = collected.layerIds.length > 1;
  const chosenTemplate = template.trim() || defaultTemplate(mode, hasMultipleLayers);
  let pointCount = 0;
  const poisPerLayer = new Set<string>();

  const takePois = (layer: TrackLayer): ExportTrack['pois'] => {
    if (!options.includeWaypoints) return [];
    if (poisPerLayer.has(layer.id)) return [];
    poisPerLayer.add(layer.id);
    return layer.pois;
  };

  if (collected.items.length === 0) {
    warnings.push(NO_CONTENT_WARNING);
    return { files: [], warnings, pointCount: 0, byteLength: 0 };
  }

  if (mode === 'merged') {
    const trackName = stripGpxExtension(options.fileName) || doc.name;
    const byLayer = collected.layerIds
      .map((layerId) => collected.items.filter((item) => item.layer.id === layerId))
      .filter((items) => items.length > 0);
    const tracks: ExportTrack[] = byLayer.map((items) => ({
      name: items[0].layer.name,
      segments: items.map((item) => item.segment),
      pois: options.includeWaypoints ? items[0].layer.pois : [],
    }));
    const file = {
      name: pathFileName(chosenTemplate, templateContext(null, doc, date), trackName, usedNames),
      content: serializeGpx({
        name: stripGpxExtension(options.fileName) || doc.name,
        tracks,
        includeWaypoints: options.includeWaypoints,
        includeElevation: options.includeElevation,
        includeTime: options.includeTime,
        includeRoutes: options.includeRoutes,
      }),
    };
    const exported = countExportedPoints(file.content);
    if (exported < collected.items.reduce((total, item) => total + item.segment.length, 0)) {
      warnings.push('合并导出跳过了部分越界或无效点');
    }
    pointCount = exported;
    files.push(file);
  } else if (mode === 'single') {
    for (const layerId of collected.layerIds) {
      const items = collected.items.filter((item) => item.layer.id === layerId);
      if (items.length === 0) continue;
      const layer = items[0].layer;
      const file = serializeSelection(options, layer.name, items, takePois(layer));
      file.name = pathFileName(chosenTemplate, templateContext(null, doc, date), layer.name, usedNames);
      const exported = countExportedPoints(file.content);
      pointCount += exported;
      if (exported < items.reduce((total, item) => total + item.segment.length, 0)) {
        warnings.push(`图层「${layer.name}」跳过了部分越界或无效点`);
      }
      files.push(file);
    }
  } else if (mode === 'by-leg') {
    const groups = new Map<string, { key: string; name: string; items: SelectedPathItem[] }>();
    for (const item of collected.items) {
      const key = `${item.layer.id}:${item.legId ?? 'unassigned'}`;
      const name = item.legName ?? '未分配';
      const group = groups.get(key) ?? { key, name, items: [] };
      group.items.push(item);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      const layer = group.items[0].layer;
      const file = serializeSelection(options, group.name, group.items, takePois(layer));
      file.name = pathFileName(
        chosenTemplate,
        { ...templateContext(group.items[0], doc, date), leg: group.name },
        `${doc.name}-${group.name}`,
        usedNames,
      );
      const exported = countExportedPoints(file.content);
      pointCount += exported;
      if (exported < group.items.reduce((total, item) => total + item.segment.length, 0)) {
        warnings.push(`行程段「${group.name}」跳过了部分越界或无效点`);
      }
      files.push(file);
    }
  } else {
    for (const item of collected.items) {
      const file = serializeSelection(options, item.name, [item], takePois(item.layer));
      file.name = pathFileName(
        chosenTemplate,
        templateContext(item, doc, date),
        `${item.layer.name}-${item.name}`,
        usedNames,
      );
      const exported = countExportedPoints(file.content);
      pointCount += exported;
      if (exported < item.segment.length) {
        warnings.push(`路径「${item.name}」跳过了部分越界或无效点`);
      }
      files.push(file);
    }
  }

  const byteLength = files.reduce((total, file) => total + encodedLength(file.content), 0);
  return { files, warnings, pointCount, byteLength };
}
