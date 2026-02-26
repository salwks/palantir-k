import asyncio
import json
import logging
import math
from typing import Any, Dict, List, Optional

import httpx

from app.core.neo4j_client import Neo4jClient
from app.core.redis_client import RedisClient

logger = logging.getLogger(__name__)

OSRM_BASE_URL = "https://router.project-osrm.org/route/v1/driving"


def _extract_location(node: Dict[str, Any]) -> Optional[Dict[str, float]]:
    """Neo4j Point 속성을 lat/lng 딕셔너리로 변환."""
    loc = node.get("location")
    if loc is None:
        return None
    # neo4j-driver는 Point를 {latitude, longitude, ...} 딕셔너리로 반환
    if isinstance(loc, dict):
        lat = loc.get("latitude") or loc.get("y")
        lng = loc.get("longitude") or loc.get("x")
        if lat is not None and lng is not None:
            return {"lat": float(lat), "lng": float(lng)}
    # neo4j-driver SpatialPoint 객체인 경우
    if hasattr(loc, "latitude") and hasattr(loc, "longitude"):
        return {"lat": float(loc.latitude), "lng": float(loc.longitude)}
    return None


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """두 좌표 사이의 거리를 km 단위로 계산 (Haversine 공식)."""
    R = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return R * 2 * math.asin(math.sqrt(a))


def _normalize_route_status(raw: str) -> str:
    """NEAREST_TO 관계의 routeStatus 값을 표준 값으로 정규화."""
    mapping = {
        "OPEN": "OPEN",
        "PASSABLE": "OPEN",
        "FLOODED": "FLOODED",
        "BLOCKED": "BLOCKED",
    }
    return mapping.get((raw or "").upper(), "OPEN")


async def _fetch_osrm_geometry(
    src_lng: float, src_lat: float,
    dst_lng: float, dst_lat: float,
) -> Optional[List[List[float]]]:
    """OSRM 공개 API로 두 좌표 사이의 실제 도로 경로 좌표를 가져옵니다."""
    url = f"{OSRM_BASE_URL}/{src_lng},{src_lat};{dst_lng},{dst_lat}"
    params = {"overview": "full", "geometries": "geojson"}
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(url, params=params)
            if resp.status_code == 200:
                data = resp.json()
                if data.get("code") == "Ok" and data.get("routes"):
                    coords = data["routes"][0]["geometry"]["coordinates"]
                    # OSRM 반환: [[lng, lat], ...] → 그대로 사용
                    return coords
    except Exception as e:
        logger.warning("OSRM request failed: %s", e)
    return None


async def _enrich_routes_with_geometry(
    routes: List[Dict[str, Any]],
    redis: Optional[RedisClient] = None,
) -> List[Dict[str, Any]]:
    """경로 목록에 OSRM 도로 geometry를 추가합니다. Redis 캐싱 적용."""

    async def _get_geometry(route: Dict[str, Any]) -> Optional[List[List[float]]]:
        src = route["fromArea"]["location"]
        dst = route["toFacility"]["location"]
        cache_key = f"osrm:{src['lng']:.6f},{src['lat']:.6f}:{dst['lng']:.6f},{dst['lat']:.6f}"

        # Redis 캐시 확인
        if redis:
            cached = await redis.get(cache_key)
            if cached:
                return json.loads(cached)

        geometry = await _fetch_osrm_geometry(
            src["lng"], src["lat"], dst["lng"], dst["lat"]
        )

        # Redis에 캐싱 (24시간)
        if geometry and redis:
            await redis.set(cache_key, json.dumps(geometry), ttl=86400)

        return geometry

    # 병렬로 모든 경로의 geometry를 가져옴 (5개씩 배치)
    batch_size = 5
    for i in range(0, len(routes), batch_size):
        batch = routes[i:i + batch_size]
        geometries = await asyncio.gather(
            *[_get_geometry(r) for r in batch],
            return_exceptions=True,
        )
        for route, geom in zip(batch, geometries):
            if isinstance(geom, list):
                route["geometry"] = geom
            # geometry가 없으면 필드 자체를 추가하지 않음 (프론트에서 직선 폴백)

    return routes


async def get_evacuation_routes(
    neo4j: Neo4jClient,
    area_id: Optional[str] = None,
    redis: Optional[RedisClient] = None,
) -> List[Dict[str, Any]]:
    """
    피난 경로를 반환합니다.

    Neo4j에 NEAREST_TO 관계가 있으면 그 데이터를 사용하고,
    없으면 지리적 거리를 기반으로 기본 경로를 계산합니다.
    OSRM API로 실제 도로 경로 geometry를 추가합니다.
    """
    routes = await _get_graph_routes(neo4j, area_id)

    if not routes:
        routes = await _compute_spatial_routes(neo4j, area_id)

    # OSRM 도로 경로 geometry 추가
    routes = await _enrich_routes_with_geometry(routes, redis)

    return routes


async def _get_graph_routes(
    neo4j: Neo4jClient,
    area_id: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """NEAREST_TO 관계에서 피난 경로를 쿼리합니다."""

    if area_id:
        # 특정 구역에 연결된 Shelter/Hospital의 NEAREST_TO 관계 조회
        query = """
        MATCH (facility)-[r:NEAREST_TO]->(area:AffectedArea {areaId: $areaId})
        WHERE facility:Shelter OR facility:Hospital
        RETURN
            area {.areaId, .name, .location}  AS fromArea,
            facility {.*}                      AS facility,
            labels(facility)                   AS facilityLabels,
            r.distance                         AS distance,
            r.travelTime                       AS travelTime,
            r.routeStatus                      AS routeStatus
        ORDER BY r.distance
        """
        rows = await neo4j.execute_read(query, {"areaId": area_id})
    else:
        query = """
        MATCH (facility)-[r:NEAREST_TO]->(area:AffectedArea)
        WHERE facility:Shelter OR facility:Hospital
        RETURN
            area {.areaId, .name, .location}  AS fromArea,
            facility {.*}                      AS facility,
            labels(facility)                   AS facilityLabels,
            r.distance                         AS distance,
            r.travelTime                       AS travelTime,
            r.routeStatus                      AS routeStatus
        ORDER BY area.areaId, r.distance
        """
        rows = await neo4j.execute_read(query)

    routes = []
    for row in rows:
        area_node = row.get("fromArea") or {}
        facility_node = row.get("facility") or {}
        labels = row.get("facilityLabels") or []

        area_loc = _extract_location(area_node)
        facility_loc = _extract_location(facility_node)

        if not area_loc or not facility_loc:
            continue

        # 시설 타입 결정
        facility_type: str
        facility_id: str
        if "Hospital" in labels:
            facility_type = "hospital"
            facility_id = facility_node.get("hospitalId", "")
        else:
            facility_type = "shelter"
            facility_id = facility_node.get("shelterId", "")

        raw_status = str(row.get("routeStatus") or "OPEN")
        routes.append({
            "fromArea": {
                "areaId": area_node.get("areaId", ""),
                "name": area_node.get("name", ""),
                "location": area_loc,
            },
            "toFacility": {
                "id": facility_id,
                "name": facility_node.get("name", ""),
                "type": facility_type,
                "location": facility_loc,
            },
            "distance": float(row.get("distance") or 0.0),
            "travelTime": int(row.get("travelTime") or 0),
            "routeStatus": _normalize_route_status(raw_status),
        })

    return routes


async def _compute_spatial_routes(
    neo4j: Neo4jClient,
    area_id: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """
    NEAREST_TO 관계가 없을 때 공간 거리를 기반으로 피난 경로를 계산합니다.
    각 구역에서 반경 10km 이내의 가장 가까운 시설 3개를 반환합니다.
    """
    if area_id:
        areas_query = """
        MATCH (a:AffectedArea {areaId: $areaId})
        RETURN a {.areaId, .name, .location, .floodRisk} AS area
        """
        area_rows = await neo4j.execute_read(areas_query, {"areaId": area_id})
    else:
        areas_query = """
        MATCH (a:AffectedArea)
        RETURN a {.areaId, .name, .location, .floodRisk} AS area
        ORDER BY a.areaId
        """
        area_rows = await neo4j.execute_read(areas_query)

    shelters_query = "MATCH (s:Shelter) RETURN s {.*} AS shelter ORDER BY s.name"
    hospitals_query = "MATCH (h:Hospital) RETURN h {.*} AS hospital ORDER BY h.name"

    shelter_rows = await neo4j.execute_read(shelters_query)
    hospital_rows = await neo4j.execute_read(hospitals_query)

    shelters = [row["shelter"] for row in shelter_rows]
    hospitals = [row["hospital"] for row in hospital_rows]

    routes: List[Dict[str, Any]] = []

    for area_row in area_rows:
        area_node = area_row["area"]
        area_loc = _extract_location(area_node)
        if not area_loc:
            continue

        flood_risk = area_node.get("floodRisk", "LOW")

        candidates = []

        for shelter in shelters:
            s_loc = _extract_location(shelter)
            if not s_loc:
                continue
            dist = _haversine_km(area_loc["lat"], area_loc["lng"], s_loc["lat"], s_loc["lng"])
            if dist <= 10.0:
                candidates.append({
                    "facility": shelter,
                    "facility_type": "shelter",
                    "facility_id": shelter.get("shelterId", ""),
                    "location": s_loc,
                    "distance": dist,
                })

        for hospital in hospitals:
            h_loc = _extract_location(hospital)
            if not h_loc:
                continue
            dist = _haversine_km(area_loc["lat"], area_loc["lng"], h_loc["lat"], h_loc["lng"])
            if dist <= 10.0:
                candidates.append({
                    "facility": hospital,
                    "facility_type": "hospital",
                    "facility_id": hospital.get("hospitalId", ""),
                    "location": h_loc,
                    "distance": dist,
                })

        # 거리 순으로 정렬 후 상위 3개 선택
        candidates.sort(key=lambda c: c["distance"])
        top_candidates = candidates[:3]

        for cand in top_candidates:
            dist_km = round(cand["distance"], 2)
            # 이동시간: 평균 시속 20km/h 기준 (재해 상황)
            travel_min = max(5, int(dist_km / 20.0 * 60))

            # 홍수위험에 따라 경로 상태 추정
            if flood_risk == "CRITICAL":
                route_status = "FLOODED"
            elif flood_risk == "HIGH":
                route_status = "OPEN"
            else:
                route_status = "OPEN"

            routes.append({
                "fromArea": {
                    "areaId": area_node.get("areaId", ""),
                    "name": area_node.get("name", ""),
                    "location": area_loc,
                },
                "toFacility": {
                    "id": cand["facility_id"],
                    "name": cand["facility"].get("name", ""),
                    "type": cand["facility_type"],
                    "location": cand["location"],
                },
                "distance": dist_km,
                "travelTime": travel_min,
                "routeStatus": route_status,
            })

    return routes
