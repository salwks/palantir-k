"""
Fetch ultra-short-term weather data from KMA (기상청) API.

APIs (VilageFcstInfoService_2.0):
- getUltraSrtNcst — 초단기실황 (현재 기온/강수량/풍속/습도)
- getUltraSrtFcst — 초단기예보 (향후 6시간 시간별 예측)

Updates every 30 minutes. Reuses DATA_GO_KR_KEY from config.
"""

import asyncio
import logging
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import httpx

from app.config import settings
from app.core.neo4j_client import Neo4jClient
from app.core.redis_client import RedisClient

logger = logging.getLogger(__name__)

API_BASE = "http://apis.data.go.kr/1360000/VilageFcstInfoService_2.0"

# Seoul 25 districts → KMA grid coordinates (nx, ny)
AREA_TO_GRID: Dict[str, Tuple[int, int]] = {
    "AREA-GN": (61, 126),   # 강남구
    "AREA-SC": (61, 125),   # 서초구
    "AREA-SP": (62, 126),   # 송파구
    "AREA-GD": (62, 127),   # 강동구
    "AREA-GW": (59, 125),   # 관악구
    "AREA-DJ": (59, 125),   # 동작구
    "AREA-YD": (58, 126),   # 영등포구
    "AREA-MP": (59, 127),   # 마포구
    "AREA-YS": (60, 126),   # 용산구
    "AREA-SD": (61, 127),   # 성동구
    "AREA-GJ": (62, 127),   # 광진구
    "AREA-JG": (60, 127),   # 중구
    "AREA-JN": (60, 127),   # 종로구
    "AREA-DDM": (61, 128),  # 동대문구
    "AREA-JR": (62, 128),   # 중랑구
    "AREA-SB": (61, 128),   # 성북구
    "AREA-GB": (61, 129),   # 강북구
    "AREA-DB": (61, 129),   # 도봉구
    "AREA-NW": (61, 130),   # 노원구
    "AREA-EP": (59, 128),   # 은평구
    "AREA-SDM": (59, 127),  # 서대문구
    "AREA-YC": (58, 126),   # 양천구
    "AREA-GS": (58, 126),   # 강서구
    "AREA-GR": (58, 125),   # 구로구
    "AREA-GC": (59, 124),   # 금천구
}

# Sky condition codes → labels
SKY_LABELS = {1: "맑음", 3: "구름많음", 4: "흐림"}

# Precipitation type codes → labels
PTY_LABELS = {0: "없음", 1: "비", 2: "비/눈", 3: "눈", 4: "소나기"}

# Rain alert threshold (mm/h)
RAIN_ALERT_THRESHOLD = 30.0


def _get_base_datetime() -> Tuple[str, str]:
    """Calculate the latest available base_date/base_time for the API.

    KMA ultra-short-term data is published every hour.
    Data for HH:00 becomes available around HH:40.
    If current minute < 40, use the previous hour.
    """
    kst = timezone(timedelta(hours=9))
    now = datetime.now(kst)

    if now.minute < 40:
        now = now - timedelta(hours=1)

    base_date = now.strftime("%Y%m%d")
    base_time = now.strftime("%H00")
    return base_date, base_time


def _parse_ncst_items(xml_bytes: bytes) -> Dict[str, float]:
    """Parse ultra-short-term nowcast (실황) XML → {category: value}."""
    result: Dict[str, float] = {}
    try:
        root = ET.fromstring(xml_bytes)

        # Check for error response
        err_code = root.findtext(".//resultCode")
        if err_code and err_code != "00":
            err_msg = root.findtext(".//resultMsg", "")
            logger.warning("KMA ncst API error: %s %s", err_code, err_msg)
            return result

        for item in root.findall(".//item"):
            cat = item.findtext("category", "")
            val = item.findtext("obsrValue", "")
            if cat and val:
                try:
                    result[cat] = float(val)
                except ValueError:
                    pass
    except ET.ParseError as e:
        logger.error("Failed to parse ncst XML: %s", e)
    return result


def _parse_rn1_value(val: str) -> Optional[float]:
    """Parse KMA RN1 forecast value which can be text ('강수없음') or numeric."""
    if not val or val == "강수없음":
        return 0.0
    # Handle range strings like "1.0mm 미만"
    val = val.replace("mm 미만", "").replace("mm미만", "").strip()
    try:
        return float(val)
    except ValueError:
        return 0.0


def _parse_fcst_items(xml_bytes: bytes) -> List[Dict[str, Any]]:
    """Parse ultra-short-term forecast (예보) XML → list of hourly forecasts."""
    forecasts: List[Dict[str, Any]] = []
    try:
        root = ET.fromstring(xml_bytes)

        err_code = root.findtext(".//resultCode")
        if err_code and err_code != "00":
            err_msg = root.findtext(".//resultMsg", "")
            logger.warning("KMA fcst API error: %s %s", err_code, err_msg)
            return forecasts

        # Group items by fcstDate+fcstTime
        hourly: Dict[str, Dict[str, Any]] = {}
        for item in root.findall(".//item"):
            fdate = item.findtext("fcstDate", "")
            ftime = item.findtext("fcstTime", "")
            cat = item.findtext("category", "")
            val = item.findtext("fcstValue", "")
            if fdate and ftime and cat and val:
                key = f"{fdate}{ftime}"
                if key not in hourly:
                    hourly[key] = {}
                if cat == "RN1":
                    hourly[key][cat] = _parse_rn1_value(val)
                else:
                    try:
                        hourly[key][cat] = float(val)
                    except ValueError:
                        pass

        # Sort by time and build list
        for key in sorted(hourly.keys()):
            forecasts.append({
                "datetime": key,
                **hourly[key],
            })
    except ET.ParseError as e:
        logger.error("Failed to parse fcst XML: %s", e)
    return forecasts


async def fetch_weather_for_grid(
    client: httpx.AsyncClient,
    nx: int,
    ny: int,
    base_date: str,
    base_time: str,
) -> Dict[str, Any]:
    """Fetch both nowcast + forecast for a single grid point."""
    service_key = settings.DATA_GO_KR_KEY
    common_params = {
        "serviceKey": service_key,
        "numOfRows": "60",
        "pageNo": "1",
        "dataType": "XML",
        "base_date": base_date,
        "base_time": base_time,
        "nx": str(nx),
        "ny": str(ny),
    }

    result: Dict[str, Any] = {
        "nx": nx,
        "ny": ny,
        "baseDate": base_date,
        "baseTime": base_time,
    }

    # 1) Nowcast (실황)
    try:
        resp = await client.get(
            f"{API_BASE}/getUltraSrtNcst", params=common_params
        )
        resp.raise_for_status()
        ncst = _parse_ncst_items(resp.content)
        result["ncst"] = ncst
    except Exception as e:
        logger.error("KMA ncst fetch error (nx=%d, ny=%d): %s", nx, ny, e)
        result["ncst"] = {}

    # 2) Forecast (예보)
    try:
        resp = await client.get(
            f"{API_BASE}/getUltraSrtFcst", params=common_params
        )
        resp.raise_for_status()
        fcst = _parse_fcst_items(resp.content)
        result["fcst"] = fcst
    except Exception as e:
        logger.error("KMA fcst fetch error (nx=%d, ny=%d): %s", nx, ny, e)
        result["fcst"] = []

    return result


def _extract_forecast_precip(
    forecasts: List[Dict[str, Any]], hours_ahead: int, base_date: str, base_time: str
) -> Optional[float]:
    """Extract precipitation forecast for N hours ahead."""
    kst = timezone(timedelta(hours=9))
    try:
        base_dt = datetime.strptime(f"{base_date}{base_time}", "%Y%m%d%H%M")
        base_dt = base_dt.replace(tzinfo=kst)
    except ValueError:
        return None

    target_dt = base_dt + timedelta(hours=hours_ahead)
    target_key = target_dt.strftime("%Y%m%d%H00")

    for f in forecasts:
        if f.get("datetime") == target_key:
            return f.get("RN1")
    return None


async def sync_weather_to_neo4j(
    neo4j: Neo4jClient,
    redis: Optional[RedisClient] = None,
) -> List[Dict[str, Any]]:
    """Fetch weather for all 25 districts and update AffectedArea nodes."""
    key = settings.DATA_GO_KR_KEY
    if not key:
        logger.info("DATA_GO_KR_KEY not set — skipping weather sync")
        return []

    base_date, base_time = _get_base_datetime()
    logger.info("Weather sync: base=%s %s", base_date, base_time)

    # De-duplicate grid coordinates to minimize API calls
    grid_to_areas: Dict[Tuple[int, int], List[str]] = {}
    for area_id, (nx, ny) in AREA_TO_GRID.items():
        grid_to_areas.setdefault((nx, ny), []).append(area_id)

    # Fetch weather for each unique grid point
    grid_data: Dict[Tuple[int, int], Dict[str, Any]] = {}
    async with httpx.AsyncClient(timeout=15.0) as client:
        for (nx, ny) in grid_to_areas:
            try:
                data = await fetch_weather_for_grid(
                    client, nx, ny, base_date, base_time
                )
                grid_data[(nx, ny)] = data
            except Exception as e:
                logger.error("Weather fetch failed for grid (%d,%d): %s", nx, ny, e)

    if not grid_data:
        logger.warning("No weather data fetched")
        return []

    logger.info(
        "Fetched weather for %d unique grid points (covering %d areas)",
        len(grid_data),
        len(AREA_TO_GRID),
    )

    # Update Neo4j for each area
    updated: List[Dict[str, Any]] = []
    alerts: List[Dict[str, Any]] = []

    for (nx, ny), area_ids in grid_to_areas.items():
        weather = grid_data.get((nx, ny))
        if not weather:
            continue

        ncst = weather.get("ncst", {})
        fcst = weather.get("fcst", [])

        precipitation = ncst.get("RN1", 0.0)
        temperature = ncst.get("T1H")
        wind_speed = ncst.get("WSD")
        humidity = ncst.get("REH")
        pty_code = ncst.get("PTY")

        # SKY is only in forecast (not nowcast) — use nearest forecast entry
        sky_code = fcst[0].get("SKY") if fcst else None
        sky_condition = SKY_LABELS.get(int(sky_code)) if sky_code is not None else None
        precip_type = PTY_LABELS.get(int(pty_code)) if pty_code is not None else None

        precip_1h = _extract_forecast_precip(fcst, 1, base_date, base_time)
        precip_3h = _extract_forecast_precip(fcst, 3, base_date, base_time)

        measured_at = f"{base_date} {base_time}"

        for area_id in area_ids:
            params: Dict[str, Any] = {
                "areaId": area_id,
                "precipitation": precipitation,
                "weatherMeasuredAt": measured_at,
            }
            set_clauses = [
                "a.precipitation = $precipitation",
                "a.weatherMeasuredAt = $weatherMeasuredAt",
            ]

            if temperature is not None:
                params["temperature"] = temperature
                set_clauses.append("a.temperature = $temperature")
            if wind_speed is not None:
                params["windSpeed"] = wind_speed
                set_clauses.append("a.windSpeed = $windSpeed")
            if humidity is not None:
                params["humidity"] = humidity
                set_clauses.append("a.humidity = $humidity")
            if sky_condition is not None:
                params["skyCondition"] = sky_condition
                set_clauses.append("a.skyCondition = $skyCondition")
            if precip_type is not None:
                params["precipitationType"] = precip_type
                set_clauses.append("a.precipitationType = $precipitationType")
            if precip_1h is not None:
                params["precipitationForecast1h"] = precip_1h
                set_clauses.append(
                    "a.precipitationForecast1h = $precipitationForecast1h"
                )
            if precip_3h is not None:
                params["precipitationForecast3h"] = precip_3h
                set_clauses.append(
                    "a.precipitationForecast3h = $precipitationForecast3h"
                )

            query = f"""
            MATCH (a:AffectedArea {{areaId: $areaId}})
            SET {', '.join(set_clauses)}
            RETURN a.areaId AS areaId, a.name AS name
            """

            try:
                result = await neo4j.execute_write(query, params)
                if result:
                    area_name = result[0]["name"]
                    area_update = {
                        "areaId": area_id,
                        "name": area_name,
                        "precipitation": precipitation,
                        "temperature": temperature,
                        "windSpeed": wind_speed,
                        "humidity": humidity,
                        "skyCondition": sky_condition,
                        "precipitationType": precip_type,
                        "precipitationForecast1h": precip_1h,
                        "precipitationForecast3h": precip_3h,
                        "weatherMeasuredAt": measured_at,
                    }
                    updated.append(area_update)

                    # Check for heavy rain alert
                    max_forecast = max(
                        filter(None, [precip_1h, precip_3h, precipitation]),
                        default=0,
                    )
                    if max_forecast >= RAIN_ALERT_THRESHOLD:
                        alerts.append({
                            "areaId": area_id,
                            "name": area_name,
                            "precipitation": precipitation,
                            "precipitationForecast1h": precip_1h,
                            "precipitationForecast3h": precip_3h,
                        })
            except Exception as e:
                logger.error("Neo4j weather update error for %s: %s", area_id, e)

    logger.info("Updated %d areas with weather data", len(updated))

    # Publish SSE events
    if redis and updated:
        now_iso = datetime.now(timezone.utc).isoformat()

        for u in updated:
            await redis.publish("disaster-events", {
                "event": "weather_update",
                "areaId": u["areaId"],
                "name": u["name"],
                "precipitation": u["precipitation"],
                "temperature": u["temperature"],
                "skyCondition": u["skyCondition"],
                "precipitationType": u["precipitationType"],
                "weatherMeasuredAt": u["weatherMeasuredAt"],
                "source": "kma",
                "timestamp": now_iso,
            })

        for a in alerts:
            await redis.publish("disaster-events", {
                "event": "weather_alert",
                "areaId": a["areaId"],
                "name": a["name"],
                "precipitation": a["precipitation"],
                "precipitationForecast1h": a["precipitationForecast1h"],
                "precipitationForecast3h": a["precipitationForecast3h"],
                "message": (
                    f"{a['name']} 강수 경보: "
                    f"현재 {a['precipitation']}mm/h, "
                    f"1h후 {a.get('precipitationForecast1h', '?')}mm"
                ),
                "source": "kma",
                "timestamp": now_iso,
            })

    return updated


class WeatherForecastPoller:
    """Background task that polls KMA weather data every 30 minutes."""

    def __init__(self, neo4j: Neo4jClient, redis: RedisClient) -> None:
        self._neo4j = neo4j
        self._redis = redis
        self._running = False
        self._interval = 1800  # 30 minutes

    async def start(self) -> None:
        self._running = True
        logger.info("Weather poller started (interval=%ds)", self._interval)

        # Initial fetch
        try:
            results = await sync_weather_to_neo4j(self._neo4j, self._redis)
            logger.info("Initial weather sync: %d areas updated", len(results))
        except Exception as e:
            logger.error("Initial weather sync failed: %s", e)

        # Polling loop
        try:
            while self._running:
                await asyncio.sleep(self._interval)
                if not self._running:
                    break
                try:
                    await sync_weather_to_neo4j(self._neo4j, self._redis)
                except Exception as e:
                    logger.error("Weather poll error: %s", e)
        except asyncio.CancelledError:
            logger.info("Weather poller cancelled")

    def stop(self) -> None:
        self._running = False
