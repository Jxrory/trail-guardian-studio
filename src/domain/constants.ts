import type { PoiType } from './types';

export const POI_TYPES: PoiType[] = ['camp', 'water', 'danger', 'view', 'marker'];

export const POI_META: Record<PoiType, { label: string; color: string; icon: string; sym: string }> = {
  camp: { label: '营地', color: '#10B981', icon: '⛺', sym: 'Campground' },
  water: { label: '水源', color: '#3B82F6', icon: '💧', sym: 'Drinking Water' },
  danger: { label: '危险', color: '#EF4444', icon: '⚠', sym: 'Danger Area' },
  view: { label: '观景', color: '#F59E0B', icon: '⛰', sym: 'Scenic Area' },
  marker: { label: '标注', color: '#8B5CF6', icon: '📍', sym: 'Waypoint' },
};

export const LAYER_COLORS = [
  '#F97316',
  '#A855F7',
  '#06B6D4',
  '#EAB308',
  '#EC4899',
  '#22C55E',
  '#3B82F6',
  '#EF4444',
  '#14B8A6',
  '#F43F5E',
];

export const DEFAULT_VIEW = { lat: 30.245, lng: 120.125, zoom: 13 };

export const DEFAULT_DOCUMENT_NAME = '未命名文档';

export const APP_VERSION = '2.0.0';

export const DARK_MAP_BACKGROUND = '#0F172A';

export const MAX_UNDO_DEPTH = 50;

export const MAX_DOCUMENT_POINTS = 200_000;
