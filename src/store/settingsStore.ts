import { create } from 'zustand';
import type { PaceSettings } from '../domain/types';
import { getDb } from '../persistence/db';

export interface MapSettings {
  satelliteEnabled: boolean;
  labelsEnabled: boolean;
  contoursEnabled: boolean;
  contourOpacity: number;
  view: { lat: number; lng: number; zoom: number };
  pace: PaceSettings;
}

const DEFAULT_SETTINGS: MapSettings = {
  satelliteEnabled: true,
  labelsEnabled: true,
  contoursEnabled: true,
  contourOpacity: 0.72,
  view: { lat: 30.245, lng: 120.125, zoom: 13 },
  pace: { speedKmh: 4, ascentMetersPerHour: 400, breakMinutes: 0 },
};

interface SettingsState extends MapSettings {
  hydrated: boolean;
  hydrate: () => Promise<void>;
  update: (patch: Partial<MapSettings>) => void;
}

async function persist(settings: MapSettings) {
  try {
    const db = await getDb();
    await db.put('settings', settings, 'map');
  } catch (error) {
    console.warn('保存地图设置失败', error);
  }
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  ...DEFAULT_SETTINGS,
  hydrated: false,
  hydrate: async () => {
    try {
      const db = await getDb();
      const saved = (await db.get('settings', 'map')) as Partial<MapSettings> | undefined;
      set({
        ...DEFAULT_SETTINGS,
        ...saved,
        pace: { ...DEFAULT_SETTINGS.pace, ...saved?.pace },
        hydrated: true,
      });
    } catch {
      set({ hydrated: true });
    }
  },
  update: (patch) => {
    set(patch);
    const state = get();
    void persist({
      satelliteEnabled: state.satelliteEnabled,
      labelsEnabled: state.labelsEnabled,
      contoursEnabled: state.contoursEnabled,
      contourOpacity: state.contourOpacity,
      view: state.view,
      pace: state.pace,
    });
  },
}));
