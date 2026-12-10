import { strToU8, zipSync } from 'fflate';
import { buildExportTracks, sanitizeFileName } from '../domain/document';
import type { ExportOptions, PlanDocument } from '../domain/types';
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
