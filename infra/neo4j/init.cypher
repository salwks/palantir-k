// =============================================================================
// Palantir-K Neo4j Ontology Schema
// Flood disaster response knowledge graph
// =============================================================================

// -----------------------------------------------------------------------------
// CONSTRAINTS: Unique IDs for every node type
// -----------------------------------------------------------------------------

CREATE CONSTRAINT constraint_disaster_event_id IF NOT EXISTS
  FOR (e:DisasterEvent) REQUIRE e.eventId IS UNIQUE;

CREATE CONSTRAINT constraint_affected_area_id IF NOT EXISTS
  FOR (a:AffectedArea) REQUIRE a.areaId IS UNIQUE;

CREATE CONSTRAINT constraint_shelter_id IF NOT EXISTS
  FOR (s:Shelter) REQUIRE s.shelterId IS UNIQUE;

CREATE CONSTRAINT constraint_hospital_id IF NOT EXISTS
  FOR (h:Hospital) REQUIRE h.hospitalId IS UNIQUE;

CREATE CONSTRAINT constraint_fire_station_id IF NOT EXISTS
  FOR (f:FireStation) REQUIRE f.stationId IS UNIQUE;

CREATE CONSTRAINT constraint_ambulance_id IF NOT EXISTS
  FOR (amb:Ambulance) REQUIRE amb.ambulanceId IS UNIQUE;

CREATE CONSTRAINT constraint_citizen_id IF NOT EXISTS
  FOR (c:Citizen) REQUIRE c.citizenId IS UNIQUE;

CREATE CONSTRAINT constraint_cctv_camera_id IF NOT EXISTS
  FOR (c:CCTVCamera) REQUIRE c.cameraId IS UNIQUE;

// -----------------------------------------------------------------------------
// INDEXES: Spatial (POINT) indexes for location-aware queries
// -----------------------------------------------------------------------------

CREATE POINT INDEX index_affected_area_location IF NOT EXISTS
  FOR (a:AffectedArea) ON (a.location);

CREATE POINT INDEX index_shelter_location IF NOT EXISTS
  FOR (s:Shelter) ON (s.location);

CREATE POINT INDEX index_hospital_location IF NOT EXISTS
  FOR (h:Hospital) ON (h.location);

CREATE POINT INDEX index_fire_station_location IF NOT EXISTS
  FOR (f:FireStation) ON (f.location);

CREATE POINT INDEX index_ambulance_location IF NOT EXISTS
  FOR (amb:Ambulance) ON (amb.currentLocation);

CREATE POINT INDEX index_citizen_location IF NOT EXISTS
  FOR (c:Citizen) ON (c.lastKnownLocation);

CREATE POINT INDEX index_cctv_camera_location IF NOT EXISTS
  FOR (c:CCTVCamera) ON (c.location);

// -----------------------------------------------------------------------------
// NODE TYPE DOCUMENTATION (property schemas)
// -----------------------------------------------------------------------------

// DisasterEvent
// -------------
// eventId       : String  - Unique identifier (e.g. "EVT-001")
// type          : String  - "FLOOD" | "TYPHOON" | "EARTHQUAKE" | …
// severity      : Integer - 1 (minor) … 5 (catastrophic)
// status        : String  - "ACTIVE" | "MONITORING" | "RESOLVED"
// title         : String  - Human-readable headline
// description   : String  - Full situation report
// startedAt     : String  - ISO-8601 datetime string
// updatedAt     : String  - ISO-8601 datetime string

// AffectedArea
// ------------
// areaId        : String  - Unique identifier (e.g. "AREA-001")
// name          : String  - District name
// waterLevel    : Float   - Current water level in cm
// floodRisk     : String  - "LOW" | "MEDIUM" | "HIGH" | "CRITICAL"
// population    : Integer - Resident population
// boundary      : String  - GeoJSON polygon string (approximate)
// location      : Point   - Centroid coordinate {latitude, longitude}

// Shelter
// -------
// shelterId         : String  - Unique identifier (e.g. "SHT-001")
// name              : String  - Shelter facility name
// address           : String  - Street address
// capacity          : Integer - Maximum occupancy
// currentOccupancy  : Integer - Current head count
// status            : String  - "OPEN" | "CLOSED" | "FULL"
// type              : String  - "SCHOOL" | "COMMUNITY_CENTER" | "GYM" | …
// location          : Point   - {latitude, longitude}

// Hospital
// --------
// hospitalId        : String  - Unique identifier (e.g. "HSP-001")
// name              : String  - Hospital name
// address           : String  - Street address
// availableBeds     : Integer - Currently free beds
// totalBeds         : Integer - Total bed capacity
// hasEmergencyRoom  : Boolean - ER capability flag
// status            : String  - "OPERATING" | "OVERLOADED" | "CLOSED"
// location          : Point   - {latitude, longitude}

// FireStation
// -----------
// stationId             : String  - Unique identifier (e.g. "FST-001")
// name                  : String  - Station name
// address               : String  - Street address
// personnelCount        : Integer - Total personnel assigned
// availablePersonnel    : Integer - Currently available personnel
// hasRescueBoat         : Boolean - Water rescue capability
// location              : Point   - {latitude, longitude}

// Ambulance
// ---------
// ambulanceId       : String  - Unique identifier (e.g. "AMB-001")
// callSign          : String  - Radio call sign
// status            : String  - "AVAILABLE" | "DISPATCHED" | "EN_ROUTE" | "ON_SCENE" | "RETURNING"
// hasALS            : Boolean - Advanced Life Support capability
// currentLocation   : Point   - Real-time GPS coordinate {latitude, longitude}

// Citizen
// -------
// citizenId             : String  - Unique identifier (e.g. "CIT-001")
// name                  : String  - Full name
// category              : String  - "ELDERLY" | "CHILD" | "DISABLED" | "GENERAL"
// status                : String  - "SAFE" | "EVACUATING" | "SHELTERED" | "MISSING" | "RESCUED"
// needsAssistance       : Boolean - Requires active rescue/support
// lastKnownLocation     : Point   - Last confirmed GPS coordinate {latitude, longitude}

// CCTVCamera
// ----------
// cameraId        : String  - Unique identifier (e.g. "CAM-001")
// name            : String  - Camera location name
// status          : String  - "ONLINE" | "OFFLINE" | "MAINTENANCE"
// streamUrl       : String  - HLS/RTSP stream URL
// type            : String  - "FLOOD_MONITORING" | "TRAFFIC" | "INTERSECTION"
// resolution      : String  - "FHD" | "4K"
// hasNightVision  : Boolean - Night vision capability
// location        : Point   - {latitude, longitude}

// -----------------------------------------------------------------------------
// RELATIONSHIP TYPE DOCUMENTATION
// -----------------------------------------------------------------------------

// (DisasterEvent)-[:AFFECTS]->(AffectedArea)
//   severity    : Integer  - Local severity override (1-5)
//   waterLevel  : Float    - Reported water level at time of assessment (cm)

// (Shelter|Hospital|FireStation)-[:LOCATED_IN]->(AffectedArea)
//   (no additional properties)

// (Ambulance)-[:DISPATCHED_TO]->(AffectedArea)
//   eta         : Integer  - Estimated time of arrival in minutes
//   mission     : String   - Mission description

// (Ambulance)-[:ASSIGNED_TO]->(FireStation)
//   (no additional properties)

// (Citizen)-[:EVACUATED_TO]->(Shelter)
//   evacuatedAt : String   - ISO-8601 datetime string

// (Shelter|Hospital)-[:NEAREST_TO]->(AffectedArea)
//   distance    : Float    - Road distance in km
//   travelTime  : Integer  - Estimated travel time in minutes
//   routeStatus : String   - "PASSABLE" | "FLOODED" | "BLOCKED"

// (AffectedArea)-[:BORDERS]->(AffectedArea)
//   (no additional properties; used for flood propagation path analysis)

// (FireStation)-[:RESPONDS_TO]->(DisasterEvent)
//   responseTime        : Integer  - Time from alert to deployment in minutes
//   personnelDeployed   : Integer  - Number of personnel sent
