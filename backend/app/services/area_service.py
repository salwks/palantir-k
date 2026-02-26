from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.core.neo4j_client import Neo4jClient
from app.services.resource_service import _normalize_point


async def get_all_areas(neo4j: Neo4jClient) -> List[Dict[str, Any]]:
    """Return all areas ordered by flood risk severity descending."""
    query = """
    MATCH (a:AffectedArea)
    RETURN a {.*} AS area
    ORDER BY
        CASE a.floodRisk
            WHEN 'CRITICAL' THEN 4
            WHEN 'HIGH'     THEN 3
            WHEN 'MEDIUM'   THEN 2
            WHEN 'LOW'      THEN 1
            ELSE 0
        END DESC,
        a.waterLevel DESC
    """
    rows = await neo4j.execute_read(query)
    return [_normalize_point(row["area"]) for row in rows]


async def get_area(
    neo4j: Neo4jClient, area_id: str
) -> Optional[Dict[str, Any]]:
    """Return a single area by its ID, or None if not found."""
    query = """
    MATCH (a:AffectedArea {areaId: $areaId})
    RETURN a {.*} AS area
    """
    rows = await neo4j.execute_read(query, {"areaId": area_id})
    if not rows:
        return None
    return _normalize_point(rows[0]["area"])


async def update_area(
    neo4j: Neo4jClient, area_id: str, data: Dict[str, Any]
) -> Optional[Dict[str, Any]]:
    """Partially update an area node. Only non-None fields are updated."""
    set_clauses = []
    params: Dict[str, Any] = {"areaId": area_id}

    if data.get("waterLevel") is not None:
        set_clauses.append("a.waterLevel = $waterLevel")
        params["waterLevel"] = data["waterLevel"]

    if data.get("floodRisk") is not None:
        set_clauses.append("a.floodRisk = $floodRisk")
        params["floodRisk"] = data["floodRisk"]

    if not set_clauses:
        return await get_area(neo4j, area_id)

    query = f"""
    MATCH (a:AffectedArea {{areaId: $areaId}})
    SET {', '.join(set_clauses)}
    RETURN a {{.*}} AS area
    """
    rows = await neo4j.execute_write(query, params)
    if not rows:
        return None
    return _normalize_point(rows[0]["area"])


async def get_area_resources(
    neo4j: Neo4jClient, area_id: str
) -> Dict[str, List[Dict[str, Any]]]:
    """Return all resources located in or responding to an area."""
    shelters_query = """
    MATCH (s:Shelter)-[:LOCATED_IN]->(a:AffectedArea {areaId: $areaId})
    RETURN s {.*} AS shelter
    """
    hospitals_query = """
    MATCH (h:Hospital)-[:LOCATED_IN]->(a:AffectedArea {areaId: $areaId})
    RETURN h {.*} AS hospital
    """
    fire_stations_query = """
    MATCH (f:FireStation)-[:LOCATED_IN]->(a:AffectedArea {areaId: $areaId})
    RETURN f {.*} AS fire_station
    """
    ambulances_query = """
    MATCH (amb:Ambulance)-[:DISPATCHED_TO]->(a:AffectedArea {areaId: $areaId})
    RETURN amb {.*} AS ambulance
    """
    cameras_query = """
    MATCH (c:CCTVCamera)-[:LOCATED_IN]->(a:AffectedArea {areaId: $areaId})
    RETURN c {.*} AS camera
    """

    params = {"areaId": area_id}

    shelters_rows = await neo4j.execute_read(shelters_query, params)
    hospitals_rows = await neo4j.execute_read(hospitals_query, params)
    fire_stations_rows = await neo4j.execute_read(fire_stations_query, params)
    ambulances_rows = await neo4j.execute_read(ambulances_query, params)
    cameras_rows = await neo4j.execute_read(cameras_query, params)

    return {
        "shelters": [_normalize_point(row["shelter"]) for row in shelters_rows],
        "hospitals": [_normalize_point(row["hospital"]) for row in hospitals_rows],
        "fire_stations": [_normalize_point(row["fire_station"]) for row in fire_stations_rows],
        "ambulances": [_normalize_point(row["ambulance"], field="currentLocation") for row in ambulances_rows],
        "cameras": [_normalize_point(row["camera"]) for row in cameras_rows],
    }


async def evacuate_area(
    neo4j: Neo4jClient, area_id: str
) -> Optional[Dict[str, Any]]:
    """Issue an evacuation order for the given area."""
    now = datetime.now(timezone.utc).isoformat()
    query = """
    MATCH (a:AffectedArea {areaId: $areaId})
    SET a.evacuationStatus = 'ORDERED', a.evacuationOrderedAt = $orderedAt
    RETURN a {.*} AS area
    """
    rows = await neo4j.execute_write(query, {"areaId": area_id, "orderedAt": now})
    if not rows:
        return None
    return _normalize_point(rows[0]["area"])
