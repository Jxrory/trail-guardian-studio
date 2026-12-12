import { describe, expect, it } from 'vitest';
import {
  addGroup,
  addLayer,
  createDocument,
  createLayer,
  effectiveLayerLocked,
  effectiveLayerOpacity,
  effectiveLayerVisible,
  moveLayerToGroup,
  removeGroup,
  setGroupLocked,
  setGroupName,
  setGroupOpacity,
  setGroupVisible,
  setLayerLocked,
  setLayerOpacity,
} from '../../src/domain/document';
import type { PlanDocument } from '../../src/domain/types';

function groupDoc(): PlanDocument {
  let doc = createDocument('分组测试');
  doc = addLayer(doc, createLayer({ name: '参考', color: '#F97316' }));
  doc = addLayer(doc, createLayer({ name: '计划', color: '#A855F7' }), false);
  doc = addGroup(doc, '参考资料');
  return doc;
}

describe('layer groups', () => {
  it('creates groups with defaults and moves layers into them', () => {
    const doc = groupDoc();
    expect(doc.groups).toHaveLength(1);
    expect(doc.groups?.[0]).toMatchObject({
      name: '参考资料',
      collapsed: false,
      visible: true,
      locked: false,
      opacity: 1,
    });
    const groupId = doc.groups![0].id;
    const moved = moveLayerToGroup(doc, doc.layers[0].id, groupId);
    expect(moved.layers[0].groupId).toBe(groupId);
    expect(moved.layers[1].groupId).toBeUndefined();
  });

  it('computes effective visibility, lock and opacity', () => {
    const doc = groupDoc();
    const groupId = doc.groups![0].id;
    const withMember = moveLayerToGroup(doc, doc.layers[0].id, groupId);
    const layer = withMember.layers[0];

    expect(effectiveLayerVisible(withMember, layer)).toBe(true);
    expect(effectiveLayerLocked(withMember, layer)).toBe(false);
    expect(effectiveLayerOpacity(withMember, layer)).toBe(1);

    const hidden = setGroupVisible(withMember, groupId, false);
    expect(effectiveLayerVisible(hidden, hidden.layers[0])).toBe(false);
    expect(hidden.layers[0].visible).toBe(true);

    const locked = setGroupLocked(withMember, groupId, true);
    expect(effectiveLayerLocked(locked, locked.layers[0])).toBe(true);
    const unlockedLayer = setLayerLocked(locked, locked.layers[0].id, false);
    expect(effectiveLayerLocked(unlockedLayer, unlockedLayer.layers[0])).toBe(true);

    const faded = setGroupOpacity(setLayerOpacity(withMember, layer.id, 0.5), groupId, 0.4);
    expect(effectiveLayerOpacity(faded, faded.layers[0])).toBeCloseTo(0.2);
  });

  it('renames, clamps opacity and toggles collapse', () => {
    const doc = groupDoc();
    const groupId = doc.groups![0].id;
    const renamed = setGroupName(doc, groupId, '  参考  ');
    expect(renamed.groups?.[0].name).toBe('参考');
    const clamped = setGroupOpacity(doc, groupId, 0);
    expect(clamped.groups?.[0].opacity).toBe(0.1);
    const collapsed = setGroupLocked(clamped, groupId, true);
    expect(collapsed.groups?.[0].locked).toBe(true);
  });

  it('deletes a group and keeps members ungrouped by default', () => {
    const doc = groupDoc();
    const groupId = doc.groups![0].id;
    const withMember = moveLayerToGroup(doc, doc.layers[0].id, groupId);
    const removed = removeGroup(withMember, groupId);
    expect(removed.groups).toHaveLength(0);
    expect(removed.layers).toHaveLength(2);
    expect(removed.layers[0].groupId).toBeNull();
  });

  it('can delete group members in one operation', () => {
    const doc = groupDoc();
    const groupId = doc.groups![0].id;
    const withMember = moveLayerToGroup(doc, doc.layers[1].id, groupId);
    const removed = removeGroup(withMember, groupId, true);
    expect(removed.layers).toHaveLength(1);
    expect(removed.layers[0].name).toBe('计划');
    expect(removed.activeLayerId).toBe(removed.layers[0].id);
  });
});
