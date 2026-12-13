// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { layersFromImportedFile } from '../../src/domain/document';
import { parseTrackFile, serializeGpx } from '../../src/io/gpx';
import type { ImportOptions, Poi, TrackPoint } from '../../src/domain/types';

const point = (lat: number, ele: number | null = null): TrackPoint => ({
  lat,
  lng: 120,
  ele,
  time: null,
});

const options: ImportOptions = {
  identity: 'mine',
  splitPerTrk: false,
  includeWaypoints: true,
  correction: 'none',
};

describe('rte import', () => {
  it('imports every rte as a route track and does not warn that routes were ignored', () => {
    const result = parseTrackFile('routes.gpx', `<?xml version="1.0"?>
      <gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
        <rte><name>甲</name><rtept lat="30.1" lon="120.1"><ele>100</ele></rtept><rtept lat="30.11" lon="120.11"><ele>120</ele></rtept></rte>
        <rte><name>乙</name><rtept lat="30.2" lon="120.2"/><rtept lat="30.21" lon="120.21"/></rte>
      </gpx>`);
    expect(result.tracks).toHaveLength(2);
    expect(result.tracks.map((track) => track.kind)).toEqual(['rte', 'rte']);
    expect(result.tracks[0].segments[0]).toHaveLength(2);
    expect(result.tracks[0].segments[0][0]).toMatchObject({ lat: 30.1, ele: 100 });
    expect(result.warnings.join('')).not.toContain('已忽略');
  });

  it('keeps trk and rte together and groups routes into one split layer', () => {
    const result = parseTrackFile('both.gpx', `<?xml version="1.0"?>
      <gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
        <wpt lat="30" lon="120"><name>水源</name><type>water</type></wpt>
        <trk><name>实走</name><trkseg><trkpt lat="30.1" lon="120.1"/><trkpt lat="30.11" lon="120.11"/></trkseg></trk>
        <rte><name>计划</name><rtept lat="30.2" lon="120.2"/><rtept lat="30.21" lon="120.21"/></rte>
      </gpx>`);
    const split = layersFromImportedFile(result, { ...options, splitPerTrk: true }, 0);
    expect(split.layers).toHaveLength(2);
    expect(split.layers[0].track.segments).toHaveLength(1);
    expect(split.layers[1].name).toBe('计划');
    expect(split.layers[1].track.segments).toHaveLength(1);
    expect(split.warnings.join('')).toContain('标注点已归入第一个拆分图层');

    const merged = layersFromImportedFile(result, { ...options, splitPerTrk: false }, 0);
    expect(merged.layers).toHaveLength(1);
    expect(merged.layers[0].track.segments).toHaveLength(2);
  });
});

describe('rte export', () => {
  const poi: Poi = {
    id: 'poi',
    type: 'water',
    name: '水源',
    desc: '',
    lat: 30,
    lng: 120,
    ele: 100,
    time: null,
  };

  it('writes rte/rtept only when requested, alongside trk', () => {
    const input = {
      name: '导出',
      tracks: [{ name: '路径 1', segments: [[point(30, 100), point(30.001, 110)]], pois: [poi] }],
      includeWaypoints: true,
      includeElevation: true,
      includeTime: true,
    };
    const normal = serializeGpx(input);
    expect(normal).toContain('<trk>');
    expect(normal).not.toContain('<rte>');

    const withRoutes = serializeGpx({ ...input, includeRoutes: true });
    expect(withRoutes).toContain('<trk>');
    expect(withRoutes).toContain('<rte>');
    expect((withRoutes.match(/<rtept/g) ?? []).length).toBe(2);
    expect(withRoutes).toContain('<name>路径 1</name>');
  });
});
