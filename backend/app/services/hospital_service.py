"""
Fetch real-time emergency hospital data from data.go.kr public API.

APIs:
  - getEgytBassInfoInqire: 응급의료기관 기본정보 (이름, 주소, 좌표, 전화, 분류)
  - getEmrrmRltmUsefulSckbdInfoInqire: 실시간 가용 병상 정보

Pattern follows water_level_service.py: httpx fetch → parse → Neo4j MERGE → Redis SSE → Poller
"""

import asyncio
import logging
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from xml.etree import ElementTree as ET

import httpx

from app.config import settings
from app.core.neo4j_client import Neo4jClient
from app.core.redis_client import RedisClient

logger = logging.getLogger(__name__)

API_BASE = "https://apis.data.go.kr/B552657/ErmctInfoInqireService"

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

# 주소에서 구 이름 추출 패턴
_GU_PATTERN = re.compile(r"([\uAC00-\uD7A3]+구)")


def _xml_text(item: ET.Element, tag: str) -> str:
    """XML 항목에서 텍스트 추출."""
    el = item.find(tag)
    return el.text.strip() if el is not None and el.text else ""


def _xml_float(item: ET.Element, tag: str) -> float:
    """XML 항목에서 float 추출."""
    txt = _xml_text(item, tag)
    try:
        return float(txt) if txt else 0.0
    except ValueError:
        return 0.0


def _xml_int(item: ET.Element, tag: str) -> int:
    """XML 항목에서 int 추출."""
    txt = _xml_text(item, tag)
    try:
        return int(txt) if txt else 0
    except ValueError:
        return 0


def _extract_district(address: str) -> Optional[str]:
    """주소 문자열에서 '~구' 추출."""
    m = _GU_PATTERN.search(address)
    return m.group(1) if m else None


async def fetch_hospital_basic_info_by_hpid(
    client: httpx.AsyncClient, hpid: str
) -> Optional[Dict[str, Any]]:
    """응급의료기관 기본정보 조회 (단일 병원 HPID)."""
    key = settings.DATA_GO_KR_KEY
    if not key:
        return None

    params = {
        "serviceKey": key,
        "HPID": hpid,
        "pageNo": "1",
        "numOfRows": "1",
    }
    try:
        resp = await client.get(
            f"{API_BASE}/getEgytBassInfoInqire", params=params
        )
        resp.raise_for_status()
    except Exception as e:
        logger.error("Hospital basic info API error (hpid=%s): %s", hpid, e)
        return None

    try:
        root = ET.fromstring(resp.content)
    except ET.ParseError as e:
        logger.error("Hospital XML parse error (hpid=%s): %s", hpid, e)
        return None

    result_code = root.findtext(".//resultCode")
    if result_code and result_code != "00":
        return None

    items = root.findall(".//item")
    if not items:
        return None

    item = items[0]
    return {
        "hpid": _xml_text(item, "hpid"),
        "name": _xml_text(item, "dutyName"),
        "address": _xml_text(item, "dutyAddr"),
        "phone": _xml_text(item, "dutyTel1"),
        "erClassification": _xml_text(item, "dutyEmclsName"),
        "lat": _xml_float(item, "wgs84Lat"),
        "lng": _xml_float(item, "wgs84Lon"),
        "hasEmergencyRoom": _xml_text(item, "dutyEryn") in ("1", "Y"),
    }


async def fetch_realtime_bed_availability() -> Dict[str, Dict[str, Any]]:
    """실시간 가용 병상 정보 조회 → {hpid: {...}} dict."""
    key = settings.DATA_GO_KR_KEY
    if not key:
        return {}

    beds: Dict[str, Dict[str, Any]] = {}

    async with httpx.AsyncClient(timeout=30.0) as client:
        page = 1
        while True:
            params = {
                "serviceKey": key,
                "STAGE1": "서울특별시",
                "pageNo": str(page),
                "numOfRows": "100",
            }
            try:
                resp = await client.get(
                    f"{API_BASE}/getEmrrmRltmUsefulSckbdInfoInqire", params=params
                )
                resp.raise_for_status()
            except Exception as e:
                logger.error("Bed availability API error (page %d): %s", page, e)
                break

            try:
                root = ET.fromstring(resp.content)
            except ET.ParseError as e:
                logger.error("Bed availability XML parse error: %s", e)
                break

            result_code = root.findtext(".//resultCode")
            if result_code and result_code != "00":
                msg = root.findtext(".//resultMsg") or "unknown"
                logger.warning("Bed API error: %s (%s)", msg, result_code)
                break

            items = root.findall(".//item")
            if not items:
                break

            for item in items:
                hpid = _xml_text(item, "hpid")
                if not hpid:
                    continue
                hvamyn = _xml_text(item, "hvamyn")
                beds[hpid] = {
                    "availableBeds": _xml_int(item, "hvec"),       # 응급실 가용 병상
                    "totalBeds": _xml_int(item, "hvs01"),          # 일반 입원실
                    "operatingRooms": _xml_int(item, "hvoc"),      # 수술실
                    "hasAmbulance": hvamyn in ("Y", "1") or _xml_int(item, "hvamyn") > 0,
                    "dutyName": _xml_text(item, "dutyName"),       # 병원명 (fallback)
                }

            total_count = int(root.findtext(".//totalCount") or "0")
            if page * 100 >= total_count:
                break
            page += 1

    logger.info("Fetched bed availability for %d hospitals", len(beds))
    return beds


def parse_hospitals(
    basic: List[Dict[str, Any]],
    beds: Dict[str, Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """기본정보 + 병상정보 병합, 구 추출 → 최종 병원 데이터 리스트."""
    hospitals = []
    for h in basic:
        hpid = h.get("hpid", "")
        if not hpid:
            continue

        lat = h.get("lat", 0.0)
        lng = h.get("lng", 0.0)
        if lat == 0.0 or lng == 0.0:
            continue

        district = _extract_district(h.get("address", ""))
        area_id = DISTRICT_TO_AREA.get(district) if district else None

        bed_info = beds.get(hpid, {})
        available = bed_info.get("availableBeds", 0)

        status = "OVERLOADED" if available <= 0 else "OPERATING"

        hospitals.append({
            "hospitalId": f"HSP-{hpid}",
            "hpid": hpid,
            "name": h.get("name", ""),
            "address": h.get("address", ""),
            "phone": h.get("phone", ""),
            "erClassification": h.get("erClassification", ""),
            "lat": lat,
            "lng": lng,
            "hasEmergencyRoom": h.get("hasEmergencyRoom", False),
            "availableBeds": available,
            "totalBeds": bed_info.get("totalBeds", 0),
            "hasAmbulance": bed_info.get("hasAmbulance", False),
            "status": status,
            "district": district,
            "areaId": area_id,
        })

    return hospitals


async def sync_hospitals_to_neo4j(
    neo4j: Neo4jClient,
    redis: Optional[RedisClient] = None,
) -> List[Dict[str, Any]]:
    """Fetch hospital data and MERGE into Neo4j.

    Strategy: bed availability API first (~50 real ER hospitals),
    then fetch basic info per HPID for coordinates/address.
    """
    beds = await fetch_realtime_bed_availability()
    if not beds:
        logger.info("No bed availability data — skipping hospital sync")
        return []

    # Fetch basic info for each hospital by HPID
    basic: List[Dict[str, Any]] = []
    async with httpx.AsyncClient(timeout=30.0) as client:
        for hpid in beds:
            info = await fetch_hospital_basic_info_by_hpid(client, hpid)
            if info:
                basic.append(info)

    logger.info("Fetched basic info for %d / %d ER hospitals", len(basic), len(beds))

    if not basic:
        logger.info("No hospital basic info fetched — skipping sync")
        return []

    hospitals = parse_hospitals(basic, beds)

    now = datetime.now(timezone.utc).isoformat()
    synced = []

    for h in hospitals:
        query = """
        MERGE (hosp:Hospital {hospitalId: $hospitalId})
        SET hosp.name = $name,
            hosp.address = $address,
            hosp.phone = $phone,
            hosp.erClassification = $erClassification,
            hosp.hasEmergencyRoom = $hasEmergencyRoom,
            hosp.availableBeds = $availableBeds,
            hosp.totalBeds = $totalBeds,
            hosp.hasAmbulance = $hasAmbulance,
            hosp.hpid = $hpid,
            hosp.status = $status,
            hosp.location = point({latitude: $lat, longitude: $lng}),
            hosp.lastSyncedAt = $lastSyncedAt
        RETURN hosp.hospitalId AS hospitalId
        """
        result = await neo4j.execute_write(query, {
            "hospitalId": h["hospitalId"],
            "name": h["name"],
            "address": h["address"],
            "phone": h["phone"],
            "erClassification": h["erClassification"],
            "hasEmergencyRoom": h["hasEmergencyRoom"],
            "availableBeds": h["availableBeds"],
            "totalBeds": h["totalBeds"],
            "hasAmbulance": h["hasAmbulance"],
            "hpid": h["hpid"],
            "status": h["status"],
            "lat": h["lat"],
            "lng": h["lng"],
            "lastSyncedAt": now,
        })

        # LOCATED_IN 관계
        if h.get("areaId"):
            rel_query = """
            MATCH (hosp:Hospital {hospitalId: $hospitalId})
            MATCH (a:AffectedArea {areaId: $areaId})
            MERGE (hosp)-[:LOCATED_IN]->(a)
            """
            await neo4j.execute_write(rel_query, {
                "hospitalId": h["hospitalId"],
                "areaId": h["areaId"],
            })

        if result:
            synced.append(h)

    logger.info("Synced %d hospitals to Neo4j", len(synced))

    # SSE 알림
    if redis and synced:
        await redis.publish("disaster-events", {
            "event": "resource_alert",
            "resourceType": "hospital",
            "count": len(synced),
            "source": "data_go_kr",
            "timestamp": now,
        })

    return synced


class HospitalPoller:
    """Background task that polls hospital data every 10 minutes."""

    def __init__(self, neo4j: Neo4jClient, redis: RedisClient) -> None:
        self._neo4j = neo4j
        self._redis = redis
        self._running = False
        self._interval = 600  # 10 minutes

    async def start(self) -> None:
        self._running = True
        logger.info("Hospital poller started (interval=%ds)", self._interval)

        # Initial fetch
        try:
            results = await sync_hospitals_to_neo4j(self._neo4j, self._redis)
            logger.info("Initial hospital sync: %d hospitals", len(results))
        except Exception as e:
            logger.error("Initial hospital sync failed: %s", e)

        # Polling loop
        try:
            while self._running:
                await asyncio.sleep(self._interval)
                if not self._running:
                    break
                try:
                    await sync_hospitals_to_neo4j(self._neo4j, self._redis)
                except Exception as e:
                    logger.error("Hospital poll error: %s", e)
        except asyncio.CancelledError:
            logger.info("Hospital poller cancelled")

    def stop(self) -> None:
        self._running = False
