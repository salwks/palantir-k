"""
Fetch real-time living population data from Seoul Open Data API.

API: 서울시 자치구 단위 생활인구 (SPOP_LOCAL_RESD_JACHI)
Source: https://data.seoul.go.kr
Updates hourly based on KT telecom data for all 25 Seoul districts.
"""

import asyncio
import logging
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional

import httpx

from app.config import settings
from app.core.neo4j_client import Neo4jClient
from app.core.redis_client import RedisClient

logger = logging.getLogger(__name__)

API_BASE = "http://openapi.seoul.go.kr:8088"
SERVICE_NAME = "SPOP_LOCAL_RESD_JACHI"

# 서울시 자치구코드 → AffectedArea areaId (25개 구)
GU_CODE_TO_AREA: Dict[str, str] = {
    "11110": "AREA-JN",   # 종로구
    "11140": "AREA-JG",   # 중구
    "11170": "AREA-YS",   # 용산구
    "11200": "AREA-SD",   # 성동구
    "11215": "AREA-GJ",   # 광진구
    "11230": "AREA-DDM",  # 동대문구
    "11260": "AREA-JR",   # 중랑구
    "11290": "AREA-SB",   # 성북구
    "11305": "AREA-GB",   # 강북구
    "11320": "AREA-DB",   # 도봉구
    "11350": "AREA-NW",   # 노원구
    "11380": "AREA-EP",   # 은평구
    "11410": "AREA-SDM",  # 서대문구
    "11440": "AREA-MP",   # 마포구
    "11470": "AREA-YC",   # 양천구
    "11500": "AREA-GS",   # 강서구
    "11530": "AREA-GR",   # 구로구
    "11545": "AREA-GC",   # 금천구
    "11560": "AREA-YD",   # 영등포구
    "11590": "AREA-DJ",   # 동작구
    "11620": "AREA-GW",   # 관악구
    "11650": "AREA-SC",   # 서초구
    "11680": "AREA-GN",   # 강남구
    "11710": "AREA-SP",   # 송파구
    "11740": "AREA-GD",   # 강동구
}


async def fetch_population() -> List[Dict[str, Any]]:
    """Fetch current living population data from Seoul Open Data API."""
    key = settings.SEOUL_OPENDATA_KEY

    # Use KST (UTC+9) for date/hour since the API uses Korean time
    kst = timezone(timedelta(hours=9))
    now = datetime.now(kst)
    date_str = now.strftime("%Y%m%d")
    # API hour is 0-padded two digits: 00~23
    hour_str = now.strftime("%H")

    url = f"{API_BASE}/{key}/json/{SERVICE_NAME}/1/25/{date_str}/{hour_str}"

    async with httpx.AsyncClient(timeout=10.0) as client:
        try:
            resp = await client.get(url)
            resp.raise_for_status()
            data = resp.json()
        except Exception as e:
            logger.error("Population API error: %s", e)
            return []

    svc = data.get(SERVICE_NAME)
    if not svc:
        logger.warning("Unexpected population API response: %s", list(data.keys()))
        return []

    result = svc.get("RESULT", {})
    if result.get("CODE") != "INFO-000":
        logger.warning("Population API result: %s", result.get("MESSAGE"))
        return []

    rows = svc.get("row", [])
    logger.info("Fetched %d population records from Seoul Open Data", len(rows))
    return rows


def parse_population(rows: List[Dict[str, Any]]) -> List[Dict[str, str | int]]:
    """Parse raw API rows into (areaId, population) pairs."""
    results = []
    for r in rows:
        gu_code = r.get("ADSTRD_CODE_SE", "").strip()
        area_id = GU_CODE_TO_AREA.get(gu_code)
        if not area_id:
            continue

        try:
            population = int(float(r.get("TOT_LVPOP_CO", 0)))
        except (ValueError, TypeError):
            continue

        results.append({
            "areaId": area_id,
            "population": population,
            "date": r.get("STDR_DE_ID", ""),
            "hour": r.get("TMZON_PD_SE", ""),
        })

    return results


async def sync_population_to_neo4j(
    neo4j: Neo4jClient,
    redis: Optional[RedisClient] = None,
) -> List[Dict[str, Any]]:
    """Fetch living population and update AffectedArea nodes in Neo4j."""
    rows = await fetch_population()
    if not rows:
        return []

    parsed = parse_population(rows)
    if not parsed:
        return []

    updated = []
    for item in parsed:
        query = """
        MATCH (a:AffectedArea {areaId: $areaId})
        SET a.population = $population
        RETURN a.areaId AS areaId, a.name AS name
        """
        result = await neo4j.execute_write(query, {
            "areaId": item["areaId"],
            "population": item["population"],
        })

        if result:
            updated.append({
                "areaId": item["areaId"],
                "name": result[0]["name"],
                "population": item["population"],
                "date": item["date"],
                "hour": item["hour"],
            })

    logger.info("Updated %d areas with living population data", len(updated))

    # Publish SSE events
    if redis and updated:
        for u in updated:
            await redis.publish("disaster-events", {
                "event": "area_update",
                "areaId": u["areaId"],
                "population": u["population"],
                "source": "seoul_opendata_population",
                "timestamp": datetime.now(timezone.utc).isoformat(),
            })

    return updated


class PopulationPoller:
    """Background task that polls Seoul living population every 30 minutes."""

    def __init__(self, neo4j: Neo4jClient, redis: RedisClient) -> None:
        self._neo4j = neo4j
        self._redis = redis
        self._running = False
        self._interval = 1800  # 30 minutes

    async def start(self) -> None:
        self._running = True
        logger.info("Population poller started (interval=%ds)", self._interval)

        # Initial fetch
        try:
            results = await sync_population_to_neo4j(self._neo4j, self._redis)
            logger.info("Initial population sync: %d areas updated", len(results))
        except Exception as e:
            logger.error("Initial population sync failed: %s", e)

        # Polling loop
        try:
            while self._running:
                await asyncio.sleep(self._interval)
                if not self._running:
                    break
                try:
                    await sync_population_to_neo4j(self._neo4j, self._redis)
                except Exception as e:
                    logger.error("Population poll error: %s", e)
        except asyncio.CancelledError:
            logger.info("Population poller cancelled")

    def stop(self) -> None:
        self._running = False
