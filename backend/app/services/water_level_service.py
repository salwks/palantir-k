"""
Fetch real-time river water level data from Seoul Open Data API.

API: 서울시 하천 수위 현황 (ListRiverStageService)
Source: https://data.seoul.go.kr/dataList/OA-1167/S/1/datasetView.do
Updates every 10 minutes from 21 observation stations across Seoul.
"""

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx

from app.config import settings
from app.core.neo4j_client import Neo4jClient
from app.core.redis_client import RedisClient

logger = logging.getLogger(__name__)

API_BASE = "http://openapi.seoul.go.kr:8088"
SERVICE_NAME = "ListRiverStageService"

# Map observation station district (구청명) → AffectedArea areaId
# One station can represent the water level condition for its district
DISTRICT_TO_AREA: Dict[str, str] = {
    "강남구": "AREA-GN",
    "서초구": "AREA-SC",
    "송파구": "AREA-SP",
    "강동구": "AREA-GD",
    "관악구": "AREA-GW",
    "동작구": "AREA-DJ",
    "영등포구": "AREA-YD",
    "마포구": "AREA-MP",
    "용산구": "AREA-YS",
    "성동구": "AREA-SD",
    "광진구": "AREA-GJ",
    "중구": "AREA-JG",
    "종로구": "AREA-JN",
    "동대문구": "AREA-DDM",
    "중랑구": "AREA-JR",
    "성북구": "AREA-SB",
    "강북구": "AREA-GB",
    "도봉구": "AREA-DB",
    "노원구": "AREA-NW",
    "은평구": "AREA-EP",
    "서대문구": "AREA-SDM",
    "양천구": "AREA-YC",
    "강서구": "AREA-GS",
    "구로구": "AREA-GR",
    "금천구": "AREA-GC",
}


def _compute_flood_risk(
    water_level: float, riverbed: float, embankment: float, control_level: float
) -> str:
    """Compute flood risk based on water level relative to thresholds."""
    if embankment <= riverbed:
        return "LOW"

    # Percentage of water between riverbed and embankment
    depth_ratio = (water_level - riverbed) / (embankment - riverbed)

    # If control level is set, use it as the critical threshold
    if control_level > 0 and water_level >= control_level:
        return "CRITICAL"

    if depth_ratio >= 0.7:
        return "CRITICAL"
    elif depth_ratio >= 0.45:
        return "HIGH"
    elif depth_ratio >= 0.2:
        return "MEDIUM"
    return "LOW"


async def fetch_water_levels() -> List[Dict[str, Any]]:
    """Fetch current water level data from Seoul Open Data API."""
    key = settings.SEOUL_OPENDATA_KEY
    is_sample = key == "sample"
    # sample key: max 5 records total; real key: up to 1000
    page_size = 5 if is_sample else 100

    all_rows: List[Dict[str, Any]] = []

    async with httpx.AsyncClient(timeout=10.0) as client:
        start = 1
        while True:
            end = start + page_size - 1
            url = f"{API_BASE}/{key}/json/{SERVICE_NAME}/{start}/{end}/"
            try:
                resp = await client.get(url)
                resp.raise_for_status()
                data = resp.json()
            except Exception as e:
                logger.error("Seoul Open Data API error: %s", e)
                break

            svc = data.get(SERVICE_NAME)
            if not svc:
                logger.warning("Unexpected API response: %s", list(data.keys()))
                break

            result = svc.get("RESULT", {})
            if result.get("CODE") != "INFO-000":
                logger.warning("API result: %s", result.get("MESSAGE"))
                break

            rows = svc.get("row", [])
            all_rows.extend(rows)

            total = svc.get("list_total_count", 0)
            if is_sample or end >= total or len(rows) < page_size:
                break
            start = end + 1

    logger.info("Fetched %d water level records from Seoul Open Data", len(all_rows))
    return all_rows


def parse_station_data(rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Parse raw API rows into structured station data."""
    stations = []
    for r in rows:
        wl = float(r.get("RLTM_RVR_WATL_CNT", 0))
        ebm = float(r.get("EBM_HGT", 0))
        rbh = float(r.get("RBH", 0))
        ctrl = float(r.get("CNTRL_WATL", 0))

        depth = round(max(0, wl - rbh), 2)  # water depth above riverbed
        danger_pct = round(
            ((wl - rbh) / (ebm - rbh) * 100) if ebm > rbh else 0, 1
        )
        risk = _compute_flood_risk(wl, rbh, ebm, ctrl)

        district = r.get("GU_OFC_NM", "").strip()
        area_id = DISTRICT_TO_AREA.get(district)

        stations.append({
            "stationCode": r.get("WATG_CD", ""),
            "stationName": r.get("WATG_NM", "").strip(),
            "riverName": r.get("RVR_NM", "").strip(),
            "district": district,
            "areaId": area_id,
            "waterLevel": wl,        # EL.m (elevation)
            "embankmentHeight": ebm,  # 제방고 EL.m
            "riverbedHeight": rbh,    # 하상고 EL.m
            "controlLevel": ctrl,     # 통제수위 EL.m
            "waterDepth": depth,      # 실 수심 (m)
            "dangerPercent": danger_pct,
            "floodRisk": risk,
            "measuredAt": r.get("DTRSM_DATA_CLCT_TM", ""),
        })

    return stations


async def sync_water_levels_to_neo4j(
    neo4j: Neo4jClient,
    redis: Optional[RedisClient] = None,
) -> List[Dict[str, Any]]:
    """Fetch real water levels and update matching AffectedArea nodes in Neo4j."""
    rows = await fetch_water_levels()
    if not rows:
        return []

    stations = parse_station_data(rows)

    # Group by area_id — if multiple stations per district, pick highest danger
    area_data: Dict[str, Dict[str, Any]] = {}
    for st in stations:
        aid = st.get("areaId")
        if not aid:
            continue
        existing = area_data.get(aid)
        if not existing or st["dangerPercent"] > existing["dangerPercent"]:
            area_data[aid] = st

    # Update Neo4j
    updated = []
    for area_id, st in area_data.items():
        query = """
        MATCH (a:AffectedArea {areaId: $areaId})
        SET a.waterLevel = $waterDepth,
            a.floodRisk = $floodRisk,
            a.realWaterLevel = $waterLevel,
            a.embankmentHeight = $embankmentHeight,
            a.riverbedHeight = $riverbedHeight,
            a.dangerPercent = $dangerPercent,
            a.waterLevelStation = $stationName,
            a.waterLevelRiver = $riverName,
            a.waterLevelMeasuredAt = $measuredAt
        RETURN a.areaId AS areaId, a.name AS name
        """
        result = await neo4j.execute_write(query, {
            "areaId": area_id,
            "waterDepth": st["waterDepth"],
            "floodRisk": st["floodRisk"],
            "waterLevel": st["waterLevel"],
            "embankmentHeight": st["embankmentHeight"],
            "riverbedHeight": st["riverbedHeight"],
            "dangerPercent": st["dangerPercent"],
            "stationName": st["stationName"],
            "riverName": st["riverName"],
            "measuredAt": st["measuredAt"],
        })

        if result:
            updated.append({
                "areaId": area_id,
                "name": result[0]["name"],
                **st,
            })

    logger.info("Updated %d areas with real water level data", len(updated))

    # Publish SSE events
    if redis and updated:
        for u in updated:
            await redis.publish("disaster-events", {
                "event": "area_update",
                "areaId": u["areaId"],
                "waterLevel": u["waterDepth"],
                "floodRisk": u["floodRisk"],
                "realWaterLevel": u["waterLevel"],
                "dangerPercent": u["dangerPercent"],
                "stationName": u["stationName"],
                "riverName": u["riverName"],
                "measuredAt": u["measuredAt"],
                "source": "seoul_opendata",
                "timestamp": datetime.now(timezone.utc).isoformat(),
            })

    return updated


class WaterLevelPoller:
    """Background task that polls Seoul Open Data every 10 minutes."""

    def __init__(self, neo4j: Neo4jClient, redis: RedisClient) -> None:
        self._neo4j = neo4j
        self._redis = redis
        self._running = False
        self._interval = 600  # 10 minutes (API updates every 10 min)

    async def start(self) -> None:
        self._running = True
        logger.info("Water level poller started (interval=%ds)", self._interval)

        # Initial fetch
        try:
            results = await sync_water_levels_to_neo4j(self._neo4j, self._redis)
            logger.info("Initial water level sync: %d areas updated", len(results))
        except Exception as e:
            logger.error("Initial water level sync failed: %s", e)

        # Polling loop
        try:
            while self._running:
                await asyncio.sleep(self._interval)
                if not self._running:
                    break
                try:
                    await sync_water_levels_to_neo4j(self._neo4j, self._redis)
                except Exception as e:
                    logger.error("Water level poll error: %s", e)
        except asyncio.CancelledError:
            logger.info("Water level poller cancelled")

    def stop(self) -> None:
        self._running = False
