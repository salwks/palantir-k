"""Timeline service — generates and caches simulated disaster snapshots.

Snapshots represent the Seoul 2024 flood disaster progression over 24 hours
at 30-minute intervals (48 total snapshots). Each snapshot captures area
water levels / flood risk and ambulance statuses at that point in time.

Redis key: timeline:{event_id}:snapshots  (no TTL — persists until deleted)
"""

import json
import logging
import math
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from app.core.redis_client import RedisClient

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Constants — real data from seed_data.cypher
# ---------------------------------------------------------------------------

KST = timezone(timedelta(hours=9))
EVENT_START = datetime(2024, 7, 10, 0, 0, 0, tzinfo=KST)
SNAPSHOT_INTERVAL_MINUTES = 30
NUM_SNAPSHOTS = 48  # 24 hours × 2

# Area configurations: (areaId, name, base_lat, base_lng, peak_water_level, peak_risk_hour)
# peak_risk_hour is the hour (KST) when flooding is worst for that area
AREAS: List[Dict[str, Any]] = [
    {
        "areaId": "AREA-GN",
        "name": "강남구",
        "lat": 37.5172,
        "lng": 127.0473,
        "base_water": 20.0,
        "peak_water": 95.0,
        "peak_hour": 10,
        "peak_risk": "HIGH",
    },
    {
        "areaId": "AREA-SC",
        "name": "서초구",
        "lat": 37.4837,
        "lng": 127.0324,
        "base_water": 15.0,
        "peak_water": 135.0,
        "peak_hour": 9,
        "peak_risk": "CRITICAL",
    },
    {
        "areaId": "AREA-SP",
        "name": "송파구",
        "lat": 37.5145,
        "lng": 127.1059,
        "base_water": 10.0,
        "peak_water": 72.0,
        "peak_hour": 11,
        "peak_risk": "HIGH",
    },
    {
        "areaId": "AREA-GD",
        "name": "강동구",
        "lat": 37.5301,
        "lng": 127.1238,
        "base_water": 8.0,
        "peak_water": 48.0,
        "peak_hour": 12,
        "peak_risk": "MEDIUM",
    },
    {
        "areaId": "AREA-GW",
        "name": "관악구",
        "lat": 37.4784,
        "lng": 126.9516,
        "base_water": 12.0,
        "peak_water": 60.0,
        "peak_hour": 11,
        "peak_risk": "MEDIUM",
    },
    {
        "areaId": "AREA-DJ",
        "name": "동작구",
        "lat": 37.5124,
        "lng": 126.9393,
        "base_water": 18.0,
        "peak_water": 155.0,
        "peak_hour": 8,
        "peak_risk": "CRITICAL",
    },
    {
        "areaId": "AREA-YD",
        "name": "영등포구",
        "lat": 37.5264,
        "lng": 126.8963,
        "base_water": 15.0,
        "peak_water": 125.0,
        "peak_hour": 9,
        "peak_risk": "CRITICAL",
    },
    {
        "areaId": "AREA-MP",
        "name": "마포구",
        "lat": 37.5663,
        "lng": 126.9014,
        "base_water": 5.0,
        "peak_water": 35.0,
        "peak_hour": 13,
        "peak_risk": "LOW",
    },
]

# Ambulance configurations: (ambulanceId, callSign, base_lat, base_lng, busy_start_hour, busy_end_hour)
# busy_start/end define when the ambulance is most active (DISPATCHED / ON_SCENE)
AMBULANCES: List[Dict[str, Any]] = [
    {
        "ambulanceId": "AMB-001",
        "callSign": "강남 1호",
        "base_lat": 37.5013,
        "base_lng": 127.0390,
        "busy_start": 6,
        "busy_end": 18,
        "dispatch_area_lat": 37.4980,
        "dispatch_area_lng": 127.0420,
    },
    {
        "ambulanceId": "AMB-002",
        "callSign": "강남 2호",
        "base_lat": 37.5060,
        "base_lng": 127.0450,
        "busy_start": 5,
        "busy_end": 20,
        "dispatch_area_lat": 37.5060,
        "dispatch_area_lng": 127.0450,
    },
    {
        "ambulanceId": "AMB-003",
        "callSign": "서초 1호",
        "base_lat": 37.4822,
        "base_lng": 127.0140,
        "busy_start": 4,
        "busy_end": 22,
        "dispatch_area_lat": 37.4850,
        "dispatch_area_lng": 127.0100,
    },
    {
        "ambulanceId": "AMB-004",
        "callSign": "서초 2호",
        "base_lat": 37.4822,
        "base_lng": 127.0140,
        "busy_start": 7,
        "busy_end": 17,
        "dispatch_area_lat": 37.4900,
        "dispatch_area_lng": 127.0200,
    },
    {
        "ambulanceId": "AMB-005",
        "callSign": "송파 1호",
        "base_lat": 37.5068,
        "base_lng": 127.1123,
        "busy_start": 8,
        "busy_end": 16,
        "dispatch_area_lat": 37.5145,
        "dispatch_area_lng": 127.1059,
    },
    {
        "ambulanceId": "AMB-006",
        "callSign": "송파 2호",
        "base_lat": 37.5068,
        "base_lng": 127.1123,
        "busy_start": 6,
        "busy_end": 19,
        "dispatch_area_lat": 37.5200,
        "dispatch_area_lng": 127.0900,
    },
    {
        "ambulanceId": "AMB-007",
        "callSign": "동작 1호",
        "base_lat": 37.5146,
        "base_lng": 126.9380,
        "busy_start": 3,
        "busy_end": 22,
        "dispatch_area_lat": 37.5124,
        "dispatch_area_lng": 126.9350,
    },
    {
        "ambulanceId": "AMB-008",
        "callSign": "동작 2호",
        "base_lat": 37.5146,
        "base_lng": 126.9380,
        "busy_start": 5,
        "busy_end": 21,
        "dispatch_area_lat": 37.5080,
        "dispatch_area_lng": 126.9450,
    },
    {
        "ambulanceId": "AMB-009",
        "callSign": "영등포 1호",
        "base_lat": 37.5258,
        "base_lng": 126.9064,
        "busy_start": 4,
        "busy_end": 20,
        "dispatch_area_lat": 37.5200,
        "dispatch_area_lng": 126.9000,
    },
    {
        "ambulanceId": "AMB-010",
        "callSign": "영등포 2호",
        "base_lat": 37.5258,
        "base_lng": 126.9064,
        "busy_start": 6,
        "busy_end": 18,
        "dispatch_area_lat": 37.5300,
        "dispatch_area_lng": 126.8850,
    },
    {
        "ambulanceId": "AMB-011",
        "callSign": "마포 1호",
        "base_lat": 37.5552,
        "base_lng": 126.9083,
        "busy_start": 9,
        "busy_end": 15,
        "dispatch_area_lat": 37.5400,
        "dispatch_area_lng": 126.9100,
    },
    {
        "ambulanceId": "AMB-012",
        "callSign": "강동 1호",
        "base_lat": 37.5301,
        "base_lng": 127.1238,
        "busy_start": 10,
        "busy_end": 16,
        "dispatch_area_lat": 37.5280,
        "dispatch_area_lng": 127.1100,
    },
]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _risk_from_water(water: float, peak_risk: str) -> str:
    """Derive flood risk label from water level and the area's maximum risk."""
    # Scale thresholds based on peak risk to keep proportional transitions
    if peak_risk == "CRITICAL":
        if water >= 100:
            return "CRITICAL"
        if water >= 60:
            return "HIGH"
        if water >= 30:
            return "MEDIUM"
        return "LOW"
    elif peak_risk == "HIGH":
        if water >= 70:
            return "HIGH"
        if water >= 40:
            return "MEDIUM"
        return "LOW"
    elif peak_risk == "MEDIUM":
        if water >= 45:
            return "MEDIUM"
        if water >= 20:
            return "MEDIUM"
        return "LOW"
    else:  # LOW peak
        return "LOW"


def _water_level_at_hour(area: Dict[str, Any], hour_fraction: float) -> float:
    """Return simulated water level at a given hour (0–24, fractions OK).

    The curve rises steeply before the peak and recedes more slowly.
    A sine-shaped envelope centres on peak_hour.
    """
    peak_hour: float = float(area["peak_hour"])
    base: float = area["base_water"]
    peak: float = area["peak_water"]

    # Normalise hour_fraction into [-π, π] relative to peak, with rise over
    # ~8 hours before and fall over ~12 hours after.
    if hour_fraction <= peak_hour:
        phase = (hour_fraction - peak_hour) / 8.0 * math.pi  # -π to 0 during rise
    else:
        phase = (hour_fraction - peak_hour) / 12.0 * math.pi  # 0 to π during fall

    # sin curve: -1 at start → 0 at peak → -1 at end; flip to get 0 → 1 → 0
    factor = max(0.0, math.cos(phase))  # 0..1..0

    water = base + (peak - base) * factor
    return round(water, 1)


def _ambulance_status_at_hour(
    amb: Dict[str, Any], hour_fraction: float
) -> Dict[str, Any]:
    """Return ambulance status and location at a given hour."""
    busy_start: float = float(amb["busy_start"])
    busy_end: float = float(amb["busy_end"])

    if hour_fraction < busy_start:
        # Pre-incident: available at base
        return {
            "ambulanceId": amb["ambulanceId"],
            "status": "AVAILABLE",
            "currentLocation": {"lat": amb["base_lat"], "lng": amb["base_lng"]},
        }

    if hour_fraction >= busy_end:
        # Post-incident: back at base
        return {
            "ambulanceId": amb["ambulanceId"],
            "status": "AVAILABLE",
            "currentLocation": {"lat": amb["base_lat"], "lng": amb["base_lng"]},
        }

    # Within busy window: cycle through DISPATCHED → ON_SCENE → RETURNING → DISPATCHED
    busy_duration = busy_end - busy_start
    progress = (hour_fraction - busy_start) / busy_duration  # 0..1

    # Each cycle is ~3 hours (DISPATCHED: 1h, ON_SCENE: 1.5h, RETURNING: 0.5h)
    cycle_length_fraction = 3.0 / busy_duration
    cycle_pos = (progress % cycle_length_fraction) / cycle_length_fraction  # 0..1 within cycle

    if cycle_pos < 0.33:
        status = "DISPATCHED"
        # Interpolate from base toward dispatch area
        t = cycle_pos / 0.33
        lat = amb["base_lat"] + (amb["dispatch_area_lat"] - amb["base_lat"]) * t
        lng = amb["base_lng"] + (amb["dispatch_area_lng"] - amb["base_lng"]) * t
    elif cycle_pos < 0.83:
        status = "ON_SCENE"
        lat = amb["dispatch_area_lat"]
        lng = amb["dispatch_area_lng"]
    else:
        status = "RETURNING"
        # Interpolate back toward base
        t = (cycle_pos - 0.83) / 0.17
        lat = amb["dispatch_area_lat"] + (amb["base_lat"] - amb["dispatch_area_lat"]) * t
        lng = amb["dispatch_area_lng"] + (amb["base_lng"] - amb["dispatch_area_lng"]) * t

    return {
        "ambulanceId": amb["ambulanceId"],
        "status": status,
        "currentLocation": {
            "lat": round(lat, 6),
            "lng": round(lng, 6),
        },
    }


def _generate_snapshots(event_id: str) -> List[Dict[str, Any]]:
    """Build the full list of 48 snapshots for the given event."""
    snapshots: List[Dict[str, Any]] = []

    for i in range(NUM_SNAPSHOTS):
        ts = EVENT_START + timedelta(minutes=SNAPSHOT_INTERVAL_MINUTES * i)
        hour_fraction = i * (SNAPSHOT_INTERVAL_MINUTES / 60.0)

        areas = []
        for area in AREAS:
            water = _water_level_at_hour(area, hour_fraction)
            risk = _risk_from_water(water, area["peak_risk"])
            areas.append(
                {
                    "areaId": area["areaId"],
                    "waterLevel": water,
                    "floodRisk": risk,
                }
            )

        ambulances = []
        for amb in AMBULANCES:
            ambulances.append(_ambulance_status_at_hour(amb, hour_fraction))

        snapshots.append(
            {
                "timestamp": ts.isoformat(),
                "areas": areas,
                "ambulances": ambulances,
            }
        )

    logger.info(
        "Generated %d timeline snapshots for event %s", len(snapshots), event_id
    )
    return snapshots


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

REDIS_KEY_TEMPLATE = "timeline:{event_id}:snapshots"


async def get_snapshots(
    redis: RedisClient, event_id: str
) -> Optional[List[Dict[str, Any]]]:
    """Return cached snapshots from Redis, or None if not yet generated."""
    key = REDIS_KEY_TEMPLATE.format(event_id=event_id)
    raw = await redis.get(key)
    if raw is None:
        return None
    return json.loads(raw)


async def generate_simulation_snapshots(
    redis: RedisClient, event_id: str
) -> List[Dict[str, Any]]:
    """Generate snapshots (if not already cached) and store them in Redis.

    Returns the list of snapshots.
    """
    key = REDIS_KEY_TEMPLATE.format(event_id=event_id)

    # Return cached data when available
    raw = await redis.get(key)
    if raw is not None:
        logger.info("Returning cached timeline snapshots for event %s", event_id)
        return json.loads(raw)

    snapshots = _generate_snapshots(event_id)
    await redis.set(key, json.dumps(snapshots, ensure_ascii=False))
    return snapshots
