"""
Fetch civil defense shelter data from data.go.kr public API.

API: 행정안전부_민방위대피시설 조회서비스 (civil_defense_shelter_info)
Endpoint: https://apis.data.go.kr/1741000/civil_defense_shelter_info/info

Pattern follows water_level_service.py: httpx fetch → parse → Neo4j MERGE → Redis SSE → Poller
"""

import asyncio
import logging
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx

from app.config import settings
from app.core.neo4j_client import Neo4jClient
from app.core.redis_client import RedisClient

logger = logging.getLogger(__name__)

API_BASE = "https://apis.data.go.kr/1741000/civil_defense_shelter_info/info"

# 서울 25개 구 → AffectedArea areaId 매핑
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

_GU_PATTERN = re.compile(r"([\uAC00-\uD7A3]+구)")
_DONG_PATTERN = re.compile(r"([가-힣]+(?:동|가|로)\b)")

# 시설 유형 분류 키워드
_TYPE_KEYWORDS: Dict[str, List[str]] = {
    "지하철역": ["지하철", "역사"],
    "지하주차장": ["지하주차장", "주차장"],
    "지하상가": ["지하상가"],
    "건물지하": ["지하"],
    "학교": ["학교", "초등", "중학", "고등"],
}


def _extract_district(address: str) -> Optional[str]:
    """주소 문자열에서 '~구' 추출."""
    m = _GU_PATTERN.search(address)
    return m.group(1) if m else None


def _extract_dong(address: str) -> Optional[str]:
    """주소 문자열에서 '~동/~가/~로' 추출."""
    m = _DONG_PATTERN.search(address)
    return m.group(1) if m else None


def _classify_shelter_type(name: str) -> str:
    """시설명에서 대피소 유형 추론."""
    for stype, keywords in _TYPE_KEYWORDS.items():
        if any(kw in name for kw in keywords):
            return stype
    return "기타시설"


async def fetch_shelters() -> List[Dict[str, Any]]:
    """민방위 대피시설 조회 (서울)."""
    key = settings.DATA_GO_KR_KEY
    if not key:
        return []

    all_rows: List[Dict[str, Any]] = []

    async with httpx.AsyncClient(timeout=30.0) as client:
        page = 1
        while True:
            params = {
                "serviceKey": key,
                "type": "json",
                "pageNo": str(page),
                "numOfRows": "100",
                "cond[LCTN_WHOL_ADDR::LIKE]": "서울",
            }
            try:
                resp = await client.get(API_BASE, params=params)
                resp.raise_for_status()
                data = resp.json()
            except Exception as e:
                logger.error("Shelter API error (page %d): %s", page, e)
                break

            body = data.get("response", {}).get("body", {})
            items_wrapper = body.get("items", {})
            rows = items_wrapper.get("item", []) if isinstance(items_wrapper, dict) else []

            if not rows:
                break

            all_rows.extend(rows)

            total_count = int(body.get("totalCount", 0) or 0)
            if total_count and page * 100 >= total_count:
                break
            if len(rows) < 100:
                break
            page += 1

    logger.info("Fetched %d shelter records for Seoul", len(all_rows))
    return all_rows


def parse_shelters(rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """API 행 → 구조화된 대피소 데이터 리스트."""
    shelters = []

    for row in rows:
        name = row.get("FCLT_NM", "") or ""
        address = row.get("ROAD_NM_WHOL_ADDR", "") or row.get("LCTN_WHOL_ADDR", "") or ""
        lot_address = row.get("LCTN_WHOL_ADDR", "") or ""
        mng_no = row.get("MNG_NO", "") or ""

        # EPSG4326 좌표 (십진수) 직접 사용
        try:
            lat = float(row.get("LAT_EPSG4326", 0) or 0)
            lng = float(row.get("LOT_EPST4326", 0) or 0)
        except (ValueError, TypeError):
            lat, lng = 0.0, 0.0

        if lat == 0.0 or lng == 0.0:
            continue

        # 서울 좌표 범위 확인
        if not (37.4 <= lat <= 37.7 and 126.7 <= lng <= 127.2):
            continue

        district = _extract_district(address)
        dong = _extract_dong(lot_address or address)
        area_id = DISTRICT_TO_AREA.get(district) if district else None

        capacity = int(row.get("MAX_ACTC_PERNE", 0) or 0)
        area_m2 = float(row.get("FCLT_AREA", 0) or 0)
        is_underground = row.get("FCLTLOC_GRND_UDGD", "") == "지하"

        shelter_type = _classify_shelter_type(name)

        # 관리번호를 ID로 사용 (고유함)
        shelter_id = f"SHT-{mng_no}" if mng_no else f"SHT-{lat:.6f}-{lng:.6f}"

        oper_status = row.get("OPER_STTS", "")
        status = "OPEN" if oper_status == "사용중" else "CLOSED"

        shelters.append({
            "shelterId": shelter_id,
            "name": name,
            "address": address,
            "capacity": capacity,
            "currentOccupancy": 0,
            "status": status,
            "type": shelter_type,
            "areaM2": area_m2,
            "isUnderground": is_underground,
            "lat": lat,
            "lng": lng,
            "district": district,
            "dong": dong,
            "areaId": area_id,
        })

    return shelters


async def sync_shelters_to_neo4j(
    neo4j: Neo4jClient,
    redis: Optional[RedisClient] = None,
) -> List[Dict[str, Any]]:
    """Fetch shelter data and MERGE into Neo4j."""
    rows = await fetch_shelters()
    if not rows:
        logger.info("No shelter data fetched — skipping sync")
        return []

    shelters = parse_shelters(rows)
    now = datetime.now(timezone.utc).isoformat()
    synced = []

    for s in shelters:
        query = """
        MERGE (sh:Shelter {shelterId: $shelterId})
        SET sh.name = $name,
            sh.address = $address,
            sh.capacity = $capacity,
            sh.currentOccupancy = $currentOccupancy,
            sh.status = $status,
            sh.type = $type,
            sh.areaM2 = $areaM2,
            sh.isUnderground = $isUnderground,
            sh.district = $district,
            sh.dong = $dong,
            sh.location = point({latitude: $lat, longitude: $lng}),
            sh.lastSyncedAt = $lastSyncedAt
        RETURN sh.shelterId AS shelterId
        """
        result = await neo4j.execute_write(query, {
            "shelterId": s["shelterId"],
            "name": s["name"],
            "address": s["address"],
            "capacity": s["capacity"],
            "currentOccupancy": s["currentOccupancy"],
            "status": s["status"],
            "type": s["type"],
            "areaM2": s["areaM2"],
            "isUnderground": s["isUnderground"],
            "lat": s["lat"],
            "lng": s["lng"],
            "district": s.get("district"),
            "dong": s.get("dong"),
            "lastSyncedAt": now,
        })

        # LOCATED_IN 관계
        if s.get("areaId"):
            rel_query = """
            MATCH (sh:Shelter {shelterId: $shelterId})
            MATCH (a:AffectedArea {areaId: $areaId})
            MERGE (sh)-[:LOCATED_IN]->(a)
            """
            await neo4j.execute_write(rel_query, {
                "shelterId": s["shelterId"],
                "areaId": s["areaId"],
            })

        if result:
            synced.append(s)

    logger.info("Synced %d shelters to Neo4j", len(synced))

    # SSE 알림
    if redis and synced:
        await redis.publish("disaster-events", {
            "event": "resource_alert",
            "resourceType": "shelter",
            "count": len(synced),
            "source": "data_go_kr",
            "timestamp": now,
        })

    return synced


class ShelterPoller:
    """Background task that polls shelter data every 1 hour."""

    def __init__(self, neo4j: Neo4jClient, redis: RedisClient) -> None:
        self._neo4j = neo4j
        self._redis = redis
        self._running = False
        self._interval = 3600  # 1 hour (static data)

    async def start(self) -> None:
        self._running = True
        logger.info("Shelter poller started (interval=%ds)", self._interval)

        # Initial fetch
        try:
            results = await sync_shelters_to_neo4j(self._neo4j, self._redis)
            logger.info("Initial shelter sync: %d shelters", len(results))
        except Exception as e:
            logger.error("Initial shelter sync failed: %s", e)

        # Polling loop
        try:
            while self._running:
                await asyncio.sleep(self._interval)
                if not self._running:
                    break
                try:
                    await sync_shelters_to_neo4j(self._neo4j, self._redis)
                except Exception as e:
                    logger.error("Shelter poll error: %s", e)
        except asyncio.CancelledError:
            logger.info("Shelter poller cancelled")

    def stop(self) -> None:
        self._running = False
