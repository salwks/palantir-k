import { create } from 'zustand';
import type { DisasterEvent, Area, TimelineSnapshot } from '@/lib/types';
import { fetchDisasters, fetchAreas, fetchTimelineSnapshots } from '@/lib/api';

interface DisasterStore {
  disasters: DisasterEvent[];
  areas: Area[];
  selectedDisaster: DisasterEvent | null;
  selectedArea: Area | null;
  loading: boolean;
  error: string | null;

  // Timeline state
  snapshots: TimelineSnapshot[];
  currentSnapshotIndex: number;
  isPlaying: boolean;
  isPlaybackMode: boolean;
  /** Original areas before snapshot override; null when not in playback mode. */
  _liveAreas: Area[] | null;

  // Actions
  setDisasters: (disasters: DisasterEvent[]) => void;
  setAreas: (areas: Area[]) => void;
  selectDisaster: (disaster: DisasterEvent | null) => void;
  selectArea: (area: Area | null) => void;
  updateArea: (areaId: string, patch: Partial<Area>) => void;
  fetchInitialData: () => Promise<void>;

  // Timeline actions
  fetchSnapshots: (eventId: string) => Promise<void>;
  setSnapshotIndex: (index: number) => void;
  togglePlay: () => void;
  returnToLive: () => void;
}

/** Apply a snapshot to the areas array, preserving fields not in the snapshot. */
function applySnapshotToAreas(
  areas: Area[],
  snapshot: TimelineSnapshot,
): Area[] {
  const patchMap = new Map(
    snapshot.areas.map((s) => [s.areaId, s]),
  );
  return areas.map((area) => {
    const patch = patchMap.get(area.areaId);
    if (!patch) return area;
    return {
      ...area,
      waterLevel: patch.waterLevel,
      floodRisk: patch.floodRisk as Area['floodRisk'],
    };
  });
}

export const useDisasterStore = create<DisasterStore>((set, get) => ({
  disasters: [],
  areas: [],
  selectedDisaster: null,
  selectedArea: null,
  loading: false,
  error: null,

  // Timeline
  snapshots: [],
  currentSnapshotIndex: 0,
  isPlaying: false,
  isPlaybackMode: false,
  _liveAreas: null,

  setDisasters: (disasters) => set({ disasters }),

  setAreas: (areas) => set({ areas }),

  selectDisaster: (disaster) => set({ selectedDisaster: disaster }),

  selectArea: (area) => set({ selectedArea: area }),

  updateArea: (areaId, patch) =>
    set((state) => ({
      areas: state.areas.map((a) =>
        a.areaId === areaId ? { ...a, ...patch } : a,
      ),
      selectedArea:
        state.selectedArea?.areaId === areaId
          ? { ...state.selectedArea, ...patch }
          : state.selectedArea,
    })),

  fetchInitialData: async () => {
    set({ loading: true, error: null });
    try {
      const [disasters, areas] = await Promise.all([
        fetchDisasters(),
        fetchAreas(),
      ]);
      set({ disasters, areas });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      set({ error: message });
      console.error('[disasterStore] fetchInitialData error:', message);
    } finally {
      set({ loading: false });
    }
  },

  // -------------------------------------------------------------------------
  // Timeline actions
  // -------------------------------------------------------------------------

  fetchSnapshots: async (eventId) => {
    try {
      const snapshots = await fetchTimelineSnapshots(eventId);
      set({ snapshots, currentSnapshotIndex: snapshots.length - 1 });
    } catch (err) {
      console.error('[disasterStore] fetchSnapshots error:', err);
    }
  },

  setSnapshotIndex: (index) => {
    const state = get();
    const { snapshots, areas } = state;
    if (!snapshots.length) return;

    const clampedIndex = Math.max(0, Math.min(index, snapshots.length - 1));
    const snapshot = snapshots[clampedIndex];

    // Save live areas the first time we enter playback mode
    const liveAreas = state._liveAreas ?? areas;
    const updatedAreas = applySnapshotToAreas(liveAreas, snapshot);

    // Also patch selectedArea if it is in the snapshot
    const selectedAreaPatch = snapshot.areas.find(
      (s) => s.areaId === state.selectedArea?.areaId,
    );
    const updatedSelectedArea = selectedAreaPatch && state.selectedArea
      ? {
          ...state.selectedArea,
          waterLevel: selectedAreaPatch.waterLevel,
          floodRisk: selectedAreaPatch.floodRisk as Area['floodRisk'],
        }
      : state.selectedArea;

    set({
      currentSnapshotIndex: clampedIndex,
      areas: updatedAreas,
      selectedArea: updatedSelectedArea,
      isPlaybackMode: true,
      _liveAreas: liveAreas,
    });
  },

  togglePlay: () => {
    set((state) => ({ isPlaying: !state.isPlaying }));
  },

  returnToLive: () => {
    const { _liveAreas } = get();
    set((state) => ({
      isPlaying: false,
      isPlaybackMode: false,
      currentSnapshotIndex: state.snapshots.length - 1,
      areas: _liveAreas ?? state.areas,
      _liveAreas: null,
    }));
  },
}));
