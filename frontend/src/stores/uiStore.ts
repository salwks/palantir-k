import { create } from 'zustand';
import type { SSEEvent, CCTVCamera } from '@/lib/types';
import { MAX_ALERTS } from '@/lib/constants';

interface LayerVisibility {
  floodHeatmap: boolean;
  affectedAreas: boolean;
  shelters: boolean;
  hospitals: boolean;
  fireStations: boolean;
  ambulances: boolean;
  cameras: boolean;
  evacuationPaths: boolean;
}

interface UIStore {
  layers: LayerVisibility;
  sidebarOpen: boolean;
  aiPanelOpen: boolean;
  alerts: SSEEvent[];
  prefillQuery: string;
  selectedCamera: CCTVCamera | null;

  // Actions
  toggleLayer: (layer: keyof LayerVisibility) => void;
  toggleSidebar: () => void;
  toggleAIPanel: () => void;
  openAIPanelWithQuery: (query: string) => void;
  clearPrefillQuery: () => void;
  addAlert: (alert: SSEEvent) => void;
  clearAlerts: () => void;
  selectCamera: (camera: CCTVCamera | null) => void;
}

export const useUIStore = create<UIStore>((set) => ({
  layers: {
    floodHeatmap: true,
    affectedAreas: true,
    shelters: true,
    hospitals: true,
    fireStations: true,
    ambulances: true,
    cameras: true,
    evacuationPaths: false,
  },
  sidebarOpen: true,
  aiPanelOpen: false,
  alerts: [],
  prefillQuery: '',
  selectedCamera: null,

  toggleLayer: (layer) =>
    set((state) => ({
      layers: { ...state.layers, [layer]: !state.layers[layer] },
    })),

  toggleSidebar: () =>
    set((state) => ({ sidebarOpen: !state.sidebarOpen })),

  toggleAIPanel: () =>
    set((state) => ({ aiPanelOpen: !state.aiPanelOpen })),

  openAIPanelWithQuery: (query: string) =>
    set({ aiPanelOpen: true, prefillQuery: query }),

  clearPrefillQuery: () => set({ prefillQuery: '' }),

  addAlert: (alert) =>
    set((state) => ({
      alerts: [alert, ...state.alerts].slice(0, MAX_ALERTS),
    })),

  clearAlerts: () => set({ alerts: [] }),

  selectCamera: (camera) => set({ selectedCamera: camera }),
}));
