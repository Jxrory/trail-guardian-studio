import { describe, expect, it } from 'vitest';
import { deleteSelection, simplifyTrack, buildProfile, layerStats } from '../../src/domain/track';
import { createLayer } from '../../src/domain/document';
import type { TrackPoint } from '../../src/domain/types';

function makeLargeTrack(count: number) {
  const points: TrackPoint[] = [];
  for (let index = 0; index < count; index += 1) {
    points.push({
      lat: 30.245 + index * 0.000004,
      lng: 120.125 + Math.sin(index / 100) * 0.00001,
      ele: 1200 + Math.round(Math.sin(index / 50) * 100),
      time: 1763880000000 + index * 1000,
    });
  }
  return { segments: [points] };
}

describe('50k point smoke', () => {
  it('deletes a large range and recomputes stats quickly', () => {
    const track = makeLargeTrack(50_000);
    const start = performance.now();
    const deleted = deleteSelection(
      track,
      Array.from({ length: 10_000 }, (_, offset) => ({ segment: 0, index: 20_000 + offset })),
    );
    const profile = buildProfile(deleted);
    const stats = layerStats(createLayer({ name: 'large', track: deleted, color: '#22C55E' }));
    const elapsed = performance.now() - start;
    expect(profile.length).toBeGreaterThan(0);
    expect(stats.pointCount).toBe(40_000);
    expect(elapsed).toBeLessThan(1000);
  });

  it('simplifies a large track within a reasonable budget', () => {
    const track = makeLargeTrack(50_000);
    const start = performance.now();
    const simplified = simplifyTrack(track, 10);
    const elapsed = performance.now() - start;
    expect(simplified.segments[0].length).toBeLessThan(50_000);
    expect(elapsed).toBeLessThan(1500);
  });
});
