export const SEOUL_CENTER = { latitude: 37.5665, longitude: 126.9780 };

export const INITIAL_VIEW_STATE = {
  latitude: 37.5172,
  longitude: 127.0,
  zoom: 11.5,
  pitch: 45,
  bearing: 0,
};

export const FLOOD_RISK_COLORS: Record<string, [number, number, number, number]> = {
  LOW: [255, 255, 0, 80],
  MEDIUM: [255, 165, 0, 120],
  HIGH: [255, 69, 0, 160],
  CRITICAL: [255, 0, 0, 200],
};

export const RESOURCE_ICONS = {
  shelter: '/icons/shelter.svg',
  hospital: '/icons/hospital.svg',
  fireStation: '/icons/fire-station.svg',
  ambulance: '/icons/ambulance.svg',
};

export const FLOOD_RISK_LABELS: Record<string, string> = {
  LOW: '낮음',
  MEDIUM: '보통',
  HIGH: '높음',
  CRITICAL: '위험',
};

export const MAX_ALERTS = 50;

export const SSE_RECONNECT_BASE_DELAY = 1000;
export const SSE_RECONNECT_MAX_DELAY = 30000;
