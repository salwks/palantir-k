import { create } from 'zustand';
import type { Shelter, Hospital, FireStation, Ambulance, CCTVCamera, ResourceOverview, EvacuationRoute } from '@/lib/types';
import {
  fetchShelters,
  fetchHospitals,
  fetchFireStations,
  fetchAmbulances,
  fetchCameras,
  fetchResourceOverview,
  fetchEvacuationRoutes,
} from '@/lib/api';

interface ResourceStore {
  shelters: Shelter[];
  hospitals: Hospital[];
  fireStations: FireStation[];
  ambulances: Ambulance[];
  cameras: CCTVCamera[];
  overview: ResourceOverview | null;
  evacuationRoutes: EvacuationRoute[];
  loading: boolean;
  error: string | null;

  // Actions
  setShelters: (shelters: Shelter[]) => void;
  setHospitals: (hospitals: Hospital[]) => void;
  setFireStations: (fireStations: FireStation[]) => void;
  setAmbulances: (ambulances: Ambulance[]) => void;
  setCameras: (cameras: CCTVCamera[]) => void;
  setOverview: (overview: ResourceOverview) => void;
  fetchAllResources: () => Promise<void>;
  fetchEvacuationRoutes: (areaId?: string) => Promise<void>;
  updateAmbulance: (id: string, data: Partial<Ambulance>) => void;
  batchUpdateAmbulances: (updates: Array<{ ambulanceId: string; status: string; currentLocation: { lat: number; lng: number } }>) => void;
  updateAmbulanceStatus: (id: string, status: Ambulance['status']) => void;
  updateShelter: (id: string, data: Partial<Shelter>) => void;
}

export const useResourceStore = create<ResourceStore>((set) => ({
  shelters: [],
  hospitals: [],
  fireStations: [],
  ambulances: [],
  cameras: [],
  overview: null,
  evacuationRoutes: [],
  loading: false,
  error: null,

  setShelters: (shelters) => set({ shelters }),
  setHospitals: (hospitals) => set({ hospitals }),
  setFireStations: (fireStations) => set({ fireStations }),
  setAmbulances: (ambulances) => set({ ambulances }),
  setCameras: (cameras) => set({ cameras }),
  setOverview: (overview) => set({ overview }),

  fetchAllResources: async () => {
    set({ loading: true, error: null });
    try {
      const [shelters, hospitals, fireStations, ambulances, cameras, overview] =
        await Promise.all([
          fetchShelters(),
          fetchHospitals(),
          fetchFireStations(),
          fetchAmbulances(),
          fetchCameras(),
          fetchResourceOverview(),
        ]);
      set({ shelters, hospitals, fireStations, ambulances, cameras, overview });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      set({ error: message });
      console.error('[resourceStore] fetchAllResources error:', message);
    } finally {
      set({ loading: false });
    }
  },

  // 피난 경로 데이터 fetch
  fetchEvacuationRoutes: async (areaId?: string) => {
    try {
      const routes = await fetchEvacuationRoutes(areaId);
      set({ evacuationRoutes: routes });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[resourceStore] fetchEvacuationRoutes error:', message);
    }
  },

  updateAmbulance: (id, data) =>
    set((state) => ({
      ambulances: state.ambulances.map((a) =>
        a.ambulanceId === id ? { ...a, ...data } : a,
      ),
    })),

  batchUpdateAmbulances: (updates) =>
    set((state) => {
      const patchMap = new Map(updates.map((u) => [u.ambulanceId, u]));
      return {
        ambulances: state.ambulances.map((a) => {
          const patch = patchMap.get(a.ambulanceId);
          if (!patch) return a;
          return { ...a, status: patch.status as Ambulance['status'], currentLocation: patch.currentLocation };
        }),
      };
    }),

  updateAmbulanceStatus: (id, status) =>
    set((state) => ({
      ambulances: state.ambulances.map((a) =>
        a.ambulanceId === id ? { ...a, status } : a,
      ),
    })),

  updateShelter: (id, data) =>
    set((state) => ({
      shelters: state.shelters.map((s) =>
        s.shelterId === id ? { ...s, ...data } : s,
      ),
    })),
}));
