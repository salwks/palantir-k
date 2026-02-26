import type {
  DisasterEvent,
  Area,
  AreaResources,
  ResourceOverview,
  Shelter,
  Hospital,
  FireStation,
  Ambulance,
  CCTVCamera,
  AIQueryResponse,
  Recommendation,
  EvacuationRoute,
  TimelineSnapshot,
} from './types';

const BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000';

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    throw new Error(`API error ${res.status}: ${res.statusText} — ${path}`);
  }
  return res.json() as Promise<T>;
}

// Disasters
export function fetchDisasters(): Promise<DisasterEvent[]> {
  return apiFetch<DisasterEvent[]>('/api/v1/disasters');
}

// Areas
export function fetchAreas(): Promise<Area[]> {
  return apiFetch<Area[]>('/api/v1/areas');
}

export function fetchAreaResources(areaId: string): Promise<AreaResources> {
  return apiFetch<AreaResources>(`/api/v1/areas/${areaId}/resources`);
}

export function updateAreaWaterLevel(
  areaId: string,
  waterLevel: number,
  floodRisk: string,
) {
  return apiFetch(`/api/v1/areas/${areaId}`, {
    method: 'PATCH',
    body: JSON.stringify({ waterLevel, floodRisk }),
  });
}

// Resource overview
export function fetchResourceOverview(): Promise<ResourceOverview> {
  return apiFetch<ResourceOverview>('/api/v1/resources/overview');
}

// Shelters
export function fetchShelters(areaId?: string): Promise<Shelter[]> {
  const qs = areaId ? `?areaId=${encodeURIComponent(areaId)}` : '';
  return apiFetch<Shelter[]>(`/api/v1/resources/shelters${qs}`);
}

// Hospitals
export function fetchHospitals(): Promise<Hospital[]> {
  return apiFetch<Hospital[]>('/api/v1/resources/hospitals');
}

// Fire stations
export function fetchFireStations(): Promise<FireStation[]> {
  return apiFetch<FireStation[]>('/api/v1/resources/fire-stations');
}

// CCTV Cameras
export function fetchCameras(areaId?: string): Promise<CCTVCamera[]> {
  const qs = areaId ? `?areaId=${encodeURIComponent(areaId)}` : '';
  return apiFetch<CCTVCamera[]>(`/api/v1/resources/cameras${qs}`);
}

// Ambulances
export function fetchAmbulances(status?: string): Promise<Ambulance[]> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  return apiFetch<Ambulance[]>(`/api/v1/resources/ambulances${qs}`);
}

export function dispatchAmbulance(
  ambulanceId: string,
  areaId: string,
  mission: string,
) {
  return apiFetch(`/api/v1/resources/ambulances/${ambulanceId}/dispatch`, {
    method: 'POST',
    body: JSON.stringify({ areaId, mission }),
  });
}

export function issueEvacuationOrder(areaId: string) {
  return apiFetch(`/api/v1/areas/${areaId}/evacuate`, {
    method: 'POST',
  });
}

export function updateShelterStatus(shelterId: string, status: string) {
  return apiFetch(`/api/v1/resources/shelters/${shelterId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export function dispatchMultipleAmbulances(
  areaId: string,
  count: number,
  mission: string,
) {
  return apiFetch(`/api/v1/resources/ambulances/dispatch-multi`, {
    method: 'POST',
    body: JSON.stringify({ areaId, count, mission }),
  });
}

// 피난 경로
export function fetchEvacuationRoutes(areaId?: string): Promise<EvacuationRoute[]> {
  const qs = areaId ? `?area_id=${encodeURIComponent(areaId)}` : '';
  return apiFetch<EvacuationRoute[]>(`/api/v1/evacuation/routes${qs}`);
}

// AI
export function queryAI(question: string): Promise<AIQueryResponse> {
  return apiFetch<AIQueryResponse>('/api/v1/ai/query', {
    method: 'POST',
    body: JSON.stringify({ question }),
  });
}

export function fetchRecommendations(): Promise<Recommendation[]> {
  return apiFetch<Recommendation[]>('/api/v1/ai/recommendations');
}

export function approveRecommendation(id: string) {
  return apiFetch(`/api/v1/ai/recommendations/${id}/approve`, {
    method: 'POST',
  });
}

export function rejectRecommendation(id: string) {
  return apiFetch(`/api/v1/ai/recommendations/${id}/reject`, {
    method: 'POST',
  });
}

// Timeline
export function fetchTimelineSnapshots(eventId: string): Promise<TimelineSnapshot[]> {
  return apiFetch<TimelineSnapshot[]>(`/api/v1/timeline/${encodeURIComponent(eventId)}/snapshots`);
}

export function generateTimelineSnapshots(eventId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/timeline/${encodeURIComponent(eventId)}/generate`, {
    method: 'POST',
  });
}

export const API_BASE_URL = BASE_URL;
