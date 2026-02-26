from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.core.neo4j_client import Neo4jClient
from app.models.resource import ResourceOverview


def _normalize_point(node: Dict[str, Any], field: str = "location") -> Dict[str, Any]:
    """Neo4j Point 속성을 {lat, lng} 딕셔너리로 변환.

    Neo4j {.*} 맵 프로젝션은 Point를 [x, y] 배열 또는
    {latitude, longitude} 딕셔너리로 반환할 수 있음.
    """
    loc = node.get(field)
    if loc is None:
        return node

    result = dict(node)

    if isinstance(loc, (list, tuple)) and len(loc) >= 2:
        # [lng, lat] 배열 → {lat, lng} 객체
        result[field] = {"lat": float(loc[1]), "lng": float(loc[0])}
    elif isinstance(loc, dict):
        lat = loc.get("latitude") or loc.get("y") or loc.get("lat")
        lng = loc.get("longitude") or loc.get("x") or loc.get("lng")
        if lat is not None and lng is not None:
            result[field] = {"lat": float(lat), "lng": float(lng)}
    elif hasattr(loc, "latitude") and hasattr(loc, "longitude"):
        result[field] = {"lat": float(loc.latitude), "lng": float(loc.longitude)}

    return result


async def get_resource_overview(neo4j: Neo4jClient) -> ResourceOverview:
    """Return aggregated resource counts across the entire system."""
    query = """
    OPTIONAL MATCH (s:Shelter)
    WITH
        count(s) AS total_shelters,
        sum(CASE WHEN s.status = 'OPEN' THEN 1 ELSE 0 END) AS active_shelters
    OPTIONAL MATCH (h:Hospital)
    WITH
        total_shelters, active_shelters,
        count(h) AS total_hospitals,
        sum(coalesce(h.availableBeds, 0)) AS available_beds
    OPTIONAL MATCH (f:FireStation)
    WITH
        total_shelters, active_shelters, total_hospitals, available_beds,
        count(f) AS total_fire_stations
    OPTIONAL MATCH (amb:Ambulance)
    WITH
        total_shelters, active_shelters, total_hospitals, available_beds,
        total_fire_stations,
        count(amb) AS total_ambulances,
        sum(CASE WHEN amb.status = 'AVAILABLE' THEN 1 ELSE 0 END) AS available_ambulances
    OPTIONAL MATCH (cam:CCTVCamera)
    RETURN
        total_shelters,
        active_shelters,
        total_hospitals,
        available_beds,
        total_fire_stations,
        total_ambulances,
        available_ambulances,
        count(cam) AS total_cameras,
        sum(CASE WHEN cam.status = 'ONLINE' THEN 1 ELSE 0 END) AS online_cameras
    """
    rows = await neo4j.execute_read(query)
    if not rows:
        return ResourceOverview()
    row = rows[0]
    return ResourceOverview(
        total_shelters=row.get("total_shelters") or 0,
        active_shelters=row.get("active_shelters") or 0,
        total_hospitals=row.get("total_hospitals") or 0,
        available_beds=row.get("available_beds") or 0,
        total_fire_stations=row.get("total_fire_stations") or 0,
        total_ambulances=row.get("total_ambulances") or 0,
        available_ambulances=row.get("available_ambulances") or 0,
        total_cameras=row.get("total_cameras") or 0,
        online_cameras=row.get("online_cameras") or 0,
    )


async def get_shelters(
    neo4j: Neo4jClient, area_id: Optional[str] = None
) -> List[Dict[str, Any]]:
    """Return shelters, optionally filtered by area."""
    if area_id:
        query = """
        MATCH (s:Shelter)-[:LOCATED_IN]->(a:AffectedArea {areaId: $areaId})
        RETURN s {.*} AS shelter
        ORDER BY s.name
        """
        rows = await neo4j.execute_read(query, {"areaId": area_id})
    else:
        query = """
        MATCH (s:Shelter)
        RETURN s {.*} AS shelter
        ORDER BY s.name
        """
        rows = await neo4j.execute_read(query)
    return [_normalize_point(row["shelter"]) for row in rows]


async def get_hospitals(
    neo4j: Neo4jClient, area_id: Optional[str] = None
) -> List[Dict[str, Any]]:
    """Return hospitals, optionally filtered by area."""
    if area_id:
        query = """
        MATCH (h:Hospital)-[:LOCATED_IN]->(a:AffectedArea {areaId: $areaId})
        RETURN h {.*} AS hospital
        ORDER BY h.name
        """
        rows = await neo4j.execute_read(query, {"areaId": area_id})
    else:
        query = """
        MATCH (h:Hospital)
        RETURN h {.*} AS hospital
        ORDER BY h.name
        """
        rows = await neo4j.execute_read(query)
    return [_normalize_point(row["hospital"]) for row in rows]


async def get_fire_stations(neo4j: Neo4jClient) -> List[Dict[str, Any]]:
    """Return all fire stations."""
    query = """
    MATCH (f:FireStation)
    RETURN f {.*} AS fire_station
    ORDER BY f.name
    """
    rows = await neo4j.execute_read(query)
    return [_normalize_point(row["fire_station"]) for row in rows]


async def get_ambulances(
    neo4j: Neo4jClient, status: Optional[str] = None
) -> List[Dict[str, Any]]:
    """Return ambulances, optionally filtered by status."""
    if status:
        query = """
        MATCH (amb:Ambulance {status: $status})
        RETURN amb {.*} AS ambulance
        ORDER BY amb.callSign
        """
        rows = await neo4j.execute_read(query, {"status": status})
    else:
        query = """
        MATCH (amb:Ambulance)
        RETURN amb {.*} AS ambulance
        ORDER BY amb.callSign
        """
        rows = await neo4j.execute_read(query)
    return [_normalize_point(row["ambulance"], field="currentLocation") for row in rows]


async def get_cameras(
    neo4j: Neo4jClient, area_id: Optional[str] = None
) -> List[Dict[str, Any]]:
    """Return CCTV cameras, optionally filtered by area."""
    if area_id:
        query = """
        MATCH (c:CCTVCamera)-[:LOCATED_IN]->(a:AffectedArea {areaId: $areaId})
        RETURN c {.*} AS camera
        ORDER BY c.name
        """
        rows = await neo4j.execute_read(query, {"areaId": area_id})
    else:
        query = """
        MATCH (c:CCTVCamera)
        RETURN c {.*} AS camera
        ORDER BY c.name
        """
        rows = await neo4j.execute_read(query)
    return [_normalize_point(row["camera"]) for row in rows]


async def update_ambulance_status(
    neo4j: Neo4jClient,
    ambulance_id: str,
    status: str,
    location: Optional[Dict[str, Any]] = None,
) -> Optional[Dict[str, Any]]:
    """Update an ambulance's status and optionally its current location."""
    params: Dict[str, Any] = {
        "ambulanceId": ambulance_id,
        "status": status,
    }

    if location is not None:
        query = """
        MATCH (amb:Ambulance {ambulanceId: $ambulanceId})
        SET amb.status = $status, amb.currentLocation = $location
        RETURN amb {.*} AS ambulance
        """
        params["location"] = location
    else:
        query = """
        MATCH (amb:Ambulance {ambulanceId: $ambulanceId})
        SET amb.status = $status
        RETURN amb {.*} AS ambulance
        """

    rows = await neo4j.execute_write(query, params)
    if not rows:
        return None
    return _normalize_point(rows[0]["ambulance"], field="currentLocation")


async def dispatch_ambulance(
    neo4j: Neo4jClient,
    ambulance_id: str,
    area_id: str,
    mission: str,
) -> Optional[Dict[str, Any]]:
    """Mark an ambulance as DISPATCHED and create a RESPONDING_TO relationship."""
    now = datetime.now(timezone.utc).isoformat()
    query = """
    MATCH (amb:Ambulance {ambulanceId: $ambulanceId})
    MATCH (a:AffectedArea {areaId: $areaId})
    SET amb.status = 'DISPATCHED'
    MERGE (amb)-[r:DISPATCHED_TO]->(a)
    SET r.mission = $mission, r.dispatchedAt = $dispatchedAt
    RETURN amb {.*} AS ambulance
    """
    rows = await neo4j.execute_write(
        query,
        {
            "ambulanceId": ambulance_id,
            "areaId": area_id,
            "mission": mission,
            "dispatchedAt": now,
        },
    )
    if not rows:
        return None
    return _normalize_point(rows[0]["ambulance"], field="currentLocation")


async def update_shelter_status(
    neo4j: Neo4jClient,
    shelter_id: str,
    status: str,
) -> Optional[Dict[str, Any]]:
    """Update a shelter's operational status (OPEN/CLOSED/FULL)."""
    query = """
    MATCH (s:Shelter {shelterId: $shelterId})
    SET s.status = $status
    RETURN s {.*} AS shelter
    """
    rows = await neo4j.execute_write(query, {"shelterId": shelter_id, "status": status})
    if not rows:
        return None
    return _normalize_point(rows[0]["shelter"])


async def dispatch_multiple_ambulances(
    neo4j: Neo4jClient,
    area_id: str,
    count: int,
    mission: str,
) -> List[Dict[str, Any]]:
    """Dispatch up to *count* available ambulances to the given area."""
    now = datetime.now(timezone.utc).isoformat()
    query = """
    MATCH (amb:Ambulance {status: 'AVAILABLE'})
    WITH amb LIMIT $count
    MATCH (a:AffectedArea {areaId: $areaId})
    SET amb.status = 'DISPATCHED'
    MERGE (amb)-[r:DISPATCHED_TO]->(a)
    SET r.mission = $mission, r.dispatchedAt = $dispatchedAt
    RETURN amb {.*} AS ambulance
    """
    rows = await neo4j.execute_write(
        query,
        {
            "areaId": area_id,
            "count": count,
            "mission": mission,
            "dispatchedAt": now,
        },
    )
    return [_normalize_point(row["ambulance"], field="currentLocation") for row in rows]
