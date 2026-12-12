import { describe, expect, it } from 'vitest';
import {
  addLayer,
  addLeg,
  assignPathToLeg,
  createDocument,
  createLayer as makeLayer,
  moveLeg,
  removeLeg,
  setLegName,
} from '../../src/domain/document';
import { ensurePathData, pathMetaAt, setPathLeg } from '../../src/domain/track';
import type { PlanDocument, Track } from '../../src/domain/types';

const point = (lat: number) => ({ lat, lng: 120, ele: null, time: null });

function legDoc(): PlanDocument {
  const track: Track = ensurePathData({
    segments: [
      [point(30), point(30.001)],
      [point(31), point(31.001)],
    ],
    pathColors: ['#F97316', '#A855F7'],
  });
  const layer = makeLayer({ name: '计划', track, color: '#F97316' });
  return addLayer(createDocument('行程段测试'), layer);
}

describe('itinerary legs', () => {
  it('creates, renames, reorders and deletes legs without deleting paths', () => {
    const doc = legDoc();
    const layerId = doc.layers[0].id;
    const withLeg = addLeg(doc, layerId, '第 1 天');
    expect(withLeg.layers[0].legs).toHaveLength(1);
    expect(withLeg.layers[0].legs?.[0]).toMatchObject({ name: '第 1 天' });

    const renamed = setLegName(withLeg, layerId, withLeg.layers[0].legs![0].id, '第一天');
    expect(renamed.layers[0].legs?.[0].name).toBe('第一天');

    const second = addLeg(renamed, layerId);
    const moved = moveLeg(second, layerId, second.layers[0].legs![1].id, 0);
    expect(moved.layers[0].legs?.[0].name).toBe('行程段 2');

    const legId = moved.layers[0].legs![0].id;
    const assigned = assignPathToLeg(moved, layerId, 0, legId);
    expect(pathMetaAt(assigned.layers[0].track, 0)?.legId).toBe(legId);

    const removed = removeLeg(assigned, layerId, legId);
    expect(removed.layers[0].legs).toHaveLength(1);
    expect(removed.layers[0].track.segments).toHaveLength(2);
    expect(pathMetaAt(removed.layers[0].track, 0)?.legId).toBeNull();
  });

  it('keeps one leg per path and rejects unknown legs', () => {
    const doc = legDoc();
    const layerId = doc.layers[0].id;
    const withLeg = addLeg(doc, layerId);
    const legId = withLeg.layers[0].legs![0].id;
    const assigned = assignPathToLeg(withLeg, layerId, 0, legId);
    const reassigned = assignPathToLeg(assigned, layerId, 0, null);
    expect(pathMetaAt(reassigned.layers[0].track, 0)?.legId).toBeNull();

    expect(assignPathToLeg(withLeg, layerId, 1, 'missing')).toBe(withLeg);
    expect(setPathLeg(withLeg.layers[0].track, 0, legId)).not.toBe(withLeg.layers[0].track);
  });
});
