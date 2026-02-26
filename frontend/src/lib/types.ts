// Location
export interface LocationPoint {
  lat: number;
  lng: number;
}

// Disaster
export interface DisasterEvent {
  eventId: string;
  type: string;
  severity: number;
  status: string;
  title: string;
  description: string;
  startedAt: string;
  updatedAt: string;
}

// Area
export interface Area {
  areaId: string;
  name: string;
  waterLevel: number;
  floodRisk: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  population: number;
  boundary?: string;
  location?: LocationPoint;
  evacuationStatus?: 'NONE' | 'ORDERED' | 'IN_PROGRESS' | 'COMPLETED';
  evacuationOrderedAt?: string;
  // Real water level data (from Seoul Open Data API)
  realWaterLevel?: number;
  embankmentHeight?: number;
  riverbedHeight?: number;
  dangerPercent?: number;
  waterLevelStation?: string;
  waterLevelRiver?: string;
  waterLevelMeasuredAt?: string;
  // Weather (KMA ultra-short-term forecast)
  precipitation?: number;
  temperature?: number;
  windSpeed?: number;
  humidity?: number;
  skyCondition?: string;
  precipitationType?: string;
  precipitationForecast1h?: number;
  precipitationForecast3h?: number;
  weatherMeasuredAt?: string;
}

// Resources
export interface Shelter {
  shelterId: string;
  name: string;
  address: string;
  capacity: number;
  currentOccupancy: number;
  status: 'OPEN' | 'CLOSED' | 'FULL';
  type: string;
  location: LocationPoint;
  areaM2?: number;
  isUnderground?: boolean;
  district?: string;
  dong?: string;
  lastSyncedAt?: string;
}

export interface Hospital {
  hospitalId: string;
  name: string;
  address: string;
  availableBeds: number;
  totalBeds: number;
  hasEmergencyRoom: boolean;
  status: string;
  location: LocationPoint;
  phone?: string;
  erClassification?: string;
  hasAmbulance?: boolean;
  hpid?: string;
  lastSyncedAt?: string;
}

export interface FireStation {
  stationId: string;
  name: string;
  address: string;
  personnelCount: number;
  availablePersonnel: number;
  hasRescueBoat: boolean;
  location: LocationPoint;
}

export interface Ambulance {
  ambulanceId: string;
  callSign: string;
  status: 'AVAILABLE' | 'DISPATCHED' | 'EN_ROUTE' | 'ON_SCENE' | 'RETURNING';
  hasALS: boolean;
  currentLocation: LocationPoint;
}

export interface CCTVCamera {
  cameraId: string;
  name: string;
  status: 'ONLINE' | 'OFFLINE' | 'MAINTENANCE';
  streamUrl?: string;
  type?: 'FLOOD_MONITORING' | 'TRAFFIC' | 'INTERSECTION';
  resolution?: 'FHD' | '4K';
  hasNightVision: boolean;
  location: LocationPoint;
}

export interface ResourceOverview {
  total_shelters: number;
  active_shelters: number;
  total_hospitals: number;
  available_beds: number;
  total_fire_stations: number;
  total_ambulances: number;
  available_ambulances: number;
  total_cameras: number;
  online_cameras: number;
}

export interface AreaResources {
  shelters: Shelter[];
  hospitals: Hospital[];
  fire_stations: FireStation[];
  ambulances: Ambulance[];
  cameras: CCTVCamera[];
}

// AI
export interface AIQueryResponse {
  question: string;
  cypher_query?: string;
  result: string;
  data?: any[];
}

export interface RecommendationAction {
  type: string;
  targetId: string;
  targetName: string;
  detail: string;
}

export interface ActionExecutionResult {
  action: string;
  success: boolean;
  error?: string;
  ambulanceId?: string;
  callSign?: string;
  shelterId?: string;
  areaId?: string;
  name?: string;
}

export interface Recommendation {
  id: string;
  type: string;
  description: string;
  confidence: number;
  actions: RecommendationAction[];
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  executionResults?: ActionExecutionResult[];
}

// 피난 경로
export interface EvacuationRoute {
  fromArea: {
    areaId: string;
    name: string;
    location: { lat: number; lng: number };
  };
  toFacility: {
    id: string;
    name: string;
    type: 'shelter' | 'hospital';
    location: { lat: number; lng: number };
  };
  distance: number;
  travelTime: number;
  routeStatus: 'OPEN' | 'FLOODED' | 'BLOCKED';
  geometry?: [number, number][]; // OSRM 도로 경로 좌표 [[lng, lat], ...]
}

// SSE
export interface SSEEvent {
  event: string;
  data: any;
  timestamp: string;
}

// Timeline
export interface TimelineAreaSnapshot {
  areaId: string;
  waterLevel: number;
  floodRisk: string;
}

export interface TimelineAmbulanceSnapshot {
  ambulanceId: string;
  status: string;
  currentLocation: { lat: number; lng: number };
}

export interface TimelineSnapshot {
  timestamp: string;
  areas: TimelineAreaSnapshot[];
  ambulances: TimelineAmbulanceSnapshot[];
}
