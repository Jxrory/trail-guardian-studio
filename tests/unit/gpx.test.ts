// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Poi } from '../../src/domain/types';
import { parseTrackFile, serializeGpx } from '../../src/io/gpx';

function poi(overrides: Partial<Poi> & Pick<Poi, 'id' | 'type' | 'lat' | 'lng'>): Poi {
  return {
    name: '',
    desc: '',
    ele: null,
    time: null,
    ...overrides,
  };
}

describe('parseTrackFile / GPX', () => {
  it('keeps every trk and trkseg as tracks and segments, parsing ele and time', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
        <trk>
          <name>第一段</name>
          <trkseg>
            <trkpt lat="30.1" lon="120.1"><ele>100.4</ele><time>2026-01-01T00:00:00Z</time></trkpt>
            <trkpt lat="30.2" lon="120.2"><ele>200.6</ele></trkpt>
          </trkseg>
          <trkseg>
            <trkpt lat="30.3" lon="120.3"><ele>300</ele></trkpt>
          </trkseg>
        </trk>
        <trk>
          <name>第二段</name>
          <trkseg>
            <trkpt lat="30.4" lon="120.4" />
          </trkseg>
        </trk>
      </gpx>`;

    const result = parseTrackFile('multi.gpx', xml);

    expect(result.fileName).toBe('multi.gpx');
    expect(result.warnings).toEqual([]);
    expect(result.skippedPoints).toBe(0);
    expect(result.tracks).toHaveLength(2);
    expect(result.tracks[0].name).toBe('第一段');
    expect(result.tracks[0].segments).toHaveLength(2);
    expect(result.tracks[0].segments[0]).toHaveLength(2);
    expect(result.tracks[0].segments[1]).toHaveLength(1);
    expect(result.tracks[1].name).toBe('第二段');
    expect(result.tracks[1].segments).toHaveLength(1);

    expect(result.tracks[0].segments[0][0]).toEqual({
      lat: 30.1,
      lng: 120.1,
      ele: 100,
      time: Date.parse('2026-01-01T00:00:00Z'),
    });
    expect(result.tracks[0].segments[0][1]).toMatchObject({ ele: 201, time: null });
    expect(result.tracks[1].segments[0][0]).toMatchObject({ ele: null, time: null });
  });

  it('parses wpt name/desc/ele/time and infers POI type from the shared keyword table', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
        <wpt lat="30.5" lon="120.5">
          <name>山中营地</name>
          <cmt>可在营地扎营</cmt>
          <ele>1320.4</ele>
          <time>2026-01-02T03:04:05+08:00</time>
        </wpt>
        <wpt lat="30.6" lon="120.6">
          <sym>Drinking Water</sym>
          <desc>春季有水</desc>
        </wpt>
        <wpt lat="30.7" lon="120.7" />
        <wpt lat="30.8" lon="120.8">
          <name>山脊观景台</name>
          <type>view</type>
        </wpt>
      </gpx>`;

    const result = parseTrackFile('waypoints.gpx', xml);

    expect(result.tracks).toEqual([]);
    expect(result.waypoints).toHaveLength(4);
    expect(result.waypoints[0]).toMatchObject({
      type: 'camp',
      name: '山中营地',
      desc: '可在营地扎营',
      lat: 30.5,
      lng: 120.5,
      ele: 1320,
      time: Date.parse('2026-01-02T03:04:05+08:00'),
    });
    expect(result.waypoints[1]).toMatchObject({
      type: 'water',
      name: '未命名点',
      desc: '春季有水',
      sym: 'Drinking Water',
    });
    expect(result.waypoints[2]).toMatchObject({
      type: 'marker',
      name: '未命名点',
      desc: '',
      ele: null,
      time: null,
    });
    expect(result.waypoints[3]).toMatchObject({ type: 'view', name: '山脊观景台' });
  });

  it('skips out-of-range or non-numeric coordinates and counts them', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
        <trk>
          <trkseg>
            <trkpt lat="95" lon="120" />
            <trkpt lat="30" lon="200" />
            <trkpt lat="abc" lon="120" />
            <trkpt lat="30.25" lon="120.25" />
          </trkseg>
        </trk>
        <wpt lat="91" lon="120" />
      </gpx>`;

    const result = parseTrackFile('bad.gpx', xml);

    expect(result.skippedPoints).toBe(4);
    expect(result.tracks[0].segments[0]).toEqual([
      { lat: 30.25, lng: 120.25, ele: null, time: null },
    ]);
    expect(result.waypoints).toEqual([]);
  });

  it('does not fail when ele or time cannot be parsed', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
        <trk>
          <trkseg>
            <trkpt lat="30.1" lon="120.1"><ele>not-a-number</ele><time>not-a-date</time></trkpt>
          </trkseg>
        </trk>
        <wpt lat="30.2" lon="120.2"><ele>bad</ele><time>bad</time></wpt>
      </gpx>`;

    const result = parseTrackFile('broken-values.gpx', xml);

    expect(result.tracks[0].segments[0][0]).toEqual({
      lat: 30.1,
      lng: 120.1,
      ele: null,
      time: null,
    });
    expect(result.waypoints[0]).toMatchObject({ ele: null, time: null });
  });

  it('imports rte/rtept as route tracks alongside trk', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
        <rte>
          <name>旧路线</name>
          <rtept lat="30.1" lon="120.1" />
        </rte>
        <trk>
          <trkseg><trkpt lat="30.2" lon="120.2" /></trkseg>
        </trk>
      </gpx>`;

    const result = parseTrackFile('route.gpx', xml);

    expect(result.tracks).toHaveLength(2);
    expect(result.tracks.map((track) => track.kind)).toEqual(['trk', 'rte']);
    expect(result.tracks[1].name).toBe('旧路线');
    expect(result.tracks[1].segments[0][0]).toMatchObject({ lat: 30.1, lng: 120.1 });
    expect(result.warnings.join('')).not.toContain('已忽略');
  });
});

describe('parseTrackFile / KML', () => {
  it('parses LineString and Point placemarks, using Placemark names and only the first MultiGeometry LineString', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <kml xmlns="http://www.opengis.net/kml/2.2"><Document>
        <Placemark>
          <name>山脊线</name>
          <LineString><coordinates>
            120.1,30.1,100.6
            120.2,30.2,200
          </coordinates></LineString>
        </Placemark>
        <Placemark>
          <name>山中水源</name>
          <Point><coordinates>120.3,30.3,50.4</coordinates></Point>
        </Placemark>
        <Placemark>
          <name>多段线</name>
          <MultiGeometry>
            <LineString><coordinates>120.4,30.4 120.5,30.5</coordinates></LineString>
            <LineString><coordinates>120.6,30.6 120.7,30.7</coordinates></LineString>
          </MultiGeometry>
        </Placemark>
        <Placemark>
          <name>坏点</name>
          <Point><coordinates>120.8,95</coordinates></Point>
        </Placemark>
      </Document></kml>`;

    const result = parseTrackFile('tracks.kml', xml);

    expect(result.skippedPoints).toBe(1);
    expect(result.tracks).toHaveLength(2);
    expect(result.tracks[0].name).toBe('山脊线');
    expect(result.tracks[0].segments).toHaveLength(1);
    expect(result.tracks[0].segments[0][0]).toEqual({
      lat: 30.1,
      lng: 120.1,
      ele: 101,
      time: null,
    });

    expect(result.tracks[1].name).toBe('多段线');
    expect(result.tracks[1].segments[0]).toHaveLength(2);
    expect(result.tracks[1].segments[0][0]).toMatchObject({ lat: 30.4, lng: 120.4, ele: null });

    expect(result.waypoints).toHaveLength(1);
    expect(result.waypoints[0]).toMatchObject({
      type: 'water',
      name: '山中水源',
      lat: 30.3,
      lng: 120.3,
      ele: 50,
    });
  });
});

describe('serializeGpx', () => {
  it('emits the TrailGuardian GPX 1.1 dialect with 7-decimal coordinates, rounded ele, UTC time, POI sym/type and escapes XML', () => {
    const xml = serializeGpx({
      name: '周末 & <穿越>',
      tracks: [
        {
          name: '主 & 轨迹',
          segments: [
            [
              { lat: 30.2451234, lng: 120.1254321, ele: 152.6, time: Date.parse('2026-12-09T02:00:00Z') },
              { lat: 30.246, lng: 120.126, ele: null, time: null },
            ],
            [{ lat: 30.247, lng: 120.127, ele: 200.4, time: Date.parse('2026-12-09T03:00:00Z') }],
          ],
          pois: [
            poi({
              id: 'p1',
              type: 'water',
              name: 'A & B <水源>',
              desc: '"春"季 & 有水',
              lat: 30.7,
              lng: 120.7,
              ele: 1320.4,
              time: Date.parse('2026-12-09T04:00:00Z'),
            }),
          ],
        },
        {
          name: '第二层',
          segments: [[{ lat: 30.25, lng: 120.25, ele: 100, time: null }]],
          pois: [poi({ id: 'p2', type: 'camp', name: '营地', desc: '', lat: 30.75, lng: 120.75 })],
        },
      ],
      includeWaypoints: true,
      includeElevation: true,
      includeTime: true,
    });

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<gpx version="1.1" creator="TrailGuardian" xmlns="http://www.topografix.com/GPX/1/1">');
    expect(xml).toContain('<metadata><name>周末 &amp; &lt;穿越&gt;</name></metadata>');
    expect(xml).toContain('<name>主 &amp; 轨迹</name>');
    expect(xml).toContain('lat="30.2451234" lon="120.1254321"');
    expect(xml).toContain('<ele>153</ele>');
    expect(xml).toContain('<time>2026-12-09T02:00:00.000Z</time>');
    expect(xml).toContain('<wpt lat="30.7000000" lon="120.7000000">');
    expect(xml).toContain('<name>A &amp; B &lt;水源&gt;</name>');
    expect(xml).toContain('<desc>&quot;春&quot;季 &amp; 有水</desc>');
    expect(xml).toContain('<sym>Drinking Water</sym><type>water</type>');
    expect(xml).toContain('<sym>Campground</sym><type>camp</type>');
    expect(xml.match(/<trk>/g)).toHaveLength(2);
    expect(xml.match(/<trkseg>/g)).toHaveLength(3);
    expect(xml).toContain('</gpx>');
  });

  it('honours includeElevation/includeTime/includeWaypoints flags', () => {
    const xml = serializeGpx({
      name: '无附加数据',
      tracks: [
        {
          name: '无附加数据',
          segments: [[{ lat: 30.1, lng: 120.1, ele: 100, time: Date.parse('2026-12-09T02:00:00Z') }]],
          pois: [poi({ id: 'p1', type: 'marker', name: '点', lat: 30.2, lng: 120.2, ele: 10, time: 1 })],
        },
      ],
      includeWaypoints: false,
      includeElevation: false,
      includeTime: false,
    });

    expect(xml).not.toContain('<ele>');
    expect(xml).not.toContain('<time>');
    expect(xml).not.toContain('<wpt');
    expect(xml).toContain('<trkpt lat="30.1000000" lon="120.1000000"></trkpt>');
  });
});

describe('GPX round trip', () => {
  it('preserves points, ele, time and POI type through serialize then parse', () => {
    const startTime = Date.parse('2026-12-09T02:00:00Z');
    const xml = serializeGpx({
      name: '往返',
      tracks: [
        {
          name: '往返',
          segments: [
            [
              { lat: 30.1234567, lng: 120.7654321, ele: 152, time: startTime },
              { lat: 30.2, lng: 120.8, ele: null, time: null },
            ],
          ],
          pois: [
            poi({
              id: 'p1',
              type: 'view',
              name: '观景点',
              desc: '视野开阔',
              lat: 30.3,
              lng: 120.9,
              ele: 1400,
              time: startTime + 60_000,
            }),
          ],
        },
      ],
      includeWaypoints: true,
      includeElevation: true,
      includeTime: true,
    });

    const parsed = parseTrackFile('roundtrip.gpx', xml);

    expect(parsed.skippedPoints).toBe(0);
    expect(parsed.tracks[0].name).toBe('往返');
    expect(parsed.tracks[0].segments[0]).toEqual([
      { lat: 30.1234567, lng: 120.7654321, ele: 152, time: startTime },
      { lat: 30.2, lng: 120.8, ele: null, time: null },
    ]);
    expect(parsed.waypoints[0]).toMatchObject({
      type: 'view',
      name: '观景点',
      desc: '视野开阔',
      lat: 30.3,
      lng: 120.9,
      ele: 1400,
      time: startTime + 60_000,
    });
  });
});
