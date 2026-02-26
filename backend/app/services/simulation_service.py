"""
Background disaster simulation service.

Runs as an asyncio task during the FastAPI lifespan. Periodically:
- Moves ambulances along realistic paths
- Transitions ambulance statuses
- Fluctuates water levels in affected areas
- Publishes all changes via Redis pub/sub → SSE
"""

import asyncio
import logging
import math
import random
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.core.neo4j_client import Neo4jClient
from app.core.redis_client import RedisClient

logger = logging.getLogger(__name__)

CHANNEL = "disaster-events"

# Simulation tick interval (seconds)
AMBULANCE_TICK = 3       # move ambulances every 3s
WATER_LEVEL_TICK = 15    # update water levels every 15s

# Seoul 25 district center coordinates for dispatch targets
AREA_CENTERS: Dict[str, Dict[str, float]] = {
    "AREA-GN":  {"lat": 37.4979, "lng": 127.0276},
    "AREA-SC":  {"lat": 37.4837, "lng": 127.0324},
    "AREA-SP":  {"lat": 37.5048, "lng": 127.1120},
    "AREA-GD":  {"lat": 37.5492, "lng": 127.1464},
    "AREA-GW":  {"lat": 37.4784, "lng": 126.9516},
    "AREA-DJ":  {"lat": 37.5124, "lng": 126.9393},
    "AREA-YD":  {"lat": 37.5264, "lng": 126.8963},
    "AREA-MP":  {"lat": 37.5572, "lng": 126.9236},
    "AREA-YS":  {"lat": 37.5326, "lng": 126.9800},
    "AREA-SD":  {"lat": 37.5510, "lng": 127.0400},
    "AREA-GJ":  {"lat": 37.5460, "lng": 127.0900},
    "AREA-JG":  {"lat": 37.5570, "lng": 126.9970},
    "AREA-JN":  {"lat": 37.5940, "lng": 126.9790},
    "AREA-DDM": {"lat": 37.5830, "lng": 127.0540},
    "AREA-JR":  {"lat": 37.5970, "lng": 127.0930},
    "AREA-SB":  {"lat": 37.6100, "lng": 127.0170},
    "AREA-GB":  {"lat": 37.6440, "lng": 127.0110},
    "AREA-DB":  {"lat": 37.6690, "lng": 127.0350},
    "AREA-NW":  {"lat": 37.6540, "lng": 127.0780},
    "AREA-EP":  {"lat": 37.6170, "lng": 126.9290},
    "AREA-SDM": {"lat": 37.5790, "lng": 126.9370},
    "AREA-YC":  {"lat": 37.5170, "lng": 126.8560},
    "AREA-GS":  {"lat": 37.5610, "lng": 126.8490},
    "AREA-GR":  {"lat": 37.4950, "lng": 126.8560},
    "AREA-GC":  {"lat": 37.4600, "lng": 126.8960},
}

# Status transitions and durations (in ticks)
STATUS_FLOW = ["AVAILABLE", "DISPATCHED", "EN_ROUTE", "ON_SCENE", "RETURNING", "AVAILABLE"]


class DisasterSimulator:
    def __init__(self, neo4j: Neo4jClient, redis: RedisClient) -> None:
        self._neo4j = neo4j
        self._redis = redis
        self._running = False
        self._ambulance_state: Dict[str, Dict[str, Any]] = {}
        self._area_baselines: Dict[str, float] = {}
        self._tick_count = 0

    async def start(self) -> None:
        """Initialize state from Neo4j and start the simulation loop."""
        self._running = True
        await self._load_initial_state()
        await self._reset_water_levels()
        logger.info("Disaster simulator started (%d ambulances)", len(self._ambulance_state))

        try:
            while self._running:
                self._tick_count += 1
                await self._tick_ambulances()
                if self._tick_count % (WATER_LEVEL_TICK // AMBULANCE_TICK) == 0:
                    await self._tick_water_levels()
                await asyncio.sleep(AMBULANCE_TICK)
        except asyncio.CancelledError:
            logger.info("Disaster simulator cancelled")
        except Exception as e:
            logger.error("Disaster simulator error: %s", e, exc_info=True)

    def stop(self) -> None:
        self._running = False

    async def _load_initial_state(self) -> None:
        """Load current ambulance data from Neo4j."""
        query = """
        MATCH (amb:Ambulance)
        OPTIONAL MATCH (amb)-[:DISPATCHED_TO]->(area:AffectedArea)
        RETURN amb {.*} AS ambulance, area.areaId AS targetAreaId
        """
        rows = await self._neo4j.execute_read(query)
        for row in rows:
            amb = row["ambulance"]
            amb_id = amb["ambulanceId"]
            loc = amb.get("currentLocation")
            lat, lng = self._extract_coords(loc)

            target_area = row.get("targetAreaId")
            # Pick a random target area for dispatched ambulances without one
            if amb.get("status") in ("DISPATCHED", "EN_ROUTE") and not target_area:
                target_area = random.choice(list(AREA_CENTERS.keys()))

            self._ambulance_state[amb_id] = {
                "ambulanceId": amb_id,
                "callSign": amb.get("callSign", amb_id),
                "status": amb.get("status", "AVAILABLE"),
                "lat": lat,
                "lng": lng,
                "baseLat": lat,
                "baseLng": lng,
                "targetArea": target_area,
                "ticksInStatus": 0,
                "statusDuration": random.randint(5, 15),  # ticks before transition
            }

    async def _reset_water_levels(self) -> None:
        """Reset unmonitored areas to 0 water level on startup.

        Areas with real API data (waterLevelStation set) are left untouched.
        """
        query = """
        MATCH (a:AffectedArea)
        WHERE a.waterLevelStation IS NULL AND a.waterLevel > 0
        SET a.waterLevel = 0, a.floodRisk = 'LOW'
        RETURN count(a) AS fixed
        """
        rows = await self._neo4j.execute_write(query)
        fixed = rows[0]["fixed"] if rows else 0
        if fixed > 0:
            logger.info("Reset %d unmonitored areas to waterLevel=0", fixed)

    def _extract_coords(self, loc: Any) -> tuple[float, float]:
        if isinstance(loc, (list, tuple)) and len(loc) >= 2:
            return float(loc[1]), float(loc[0])
        if isinstance(loc, dict):
            lat = loc.get("latitude") or loc.get("y") or loc.get("lat")
            lng = loc.get("longitude") or loc.get("x") or loc.get("lng")
            if lat is not None and lng is not None:
                return float(lat), float(lng)
        if hasattr(loc, "latitude"):
            return float(loc.latitude), float(loc.longitude)
        return 37.5, 127.0

    async def _tick_ambulances(self) -> None:
        """Move ambulances and transition statuses.

        Publishes a single batch event with all ambulance positions to avoid
        flooding SSE with 28 individual events every tick.
        Status changes are published individually for AlertFeed display.
        """
        batch: List[Dict[str, Any]] = []
        status_changes: List[Dict[str, Any]] = []

        for amb_id, state in self._ambulance_state.items():
            state["ticksInStatus"] += 1
            old_status = state["status"]
            status = old_status

            if status == "DISPATCHED" or status == "EN_ROUTE":
                target = AREA_CENTERS.get(state.get("targetArea", ""), None)
                if target:
                    self._move_toward(state, target["lat"], target["lng"], speed=0.0008)
                    dist = self._distance(state["lat"], state["lng"], target["lat"], target["lng"])
                    if dist < 0.001:
                        state["status"] = "ON_SCENE"
                        state["ticksInStatus"] = 0
                        state["statusDuration"] = random.randint(8, 20)

                if status == "DISPATCHED" and state["ticksInStatus"] >= 3:
                    state["status"] = "EN_ROUTE"

            elif status == "ON_SCENE":
                state["lat"] += random.gauss(0, 0.0001)
                state["lng"] += random.gauss(0, 0.0001)
                if state["ticksInStatus"] >= state["statusDuration"]:
                    state["status"] = "RETURNING"
                    state["ticksInStatus"] = 0
                    state["statusDuration"] = random.randint(5, 12)

            elif status == "RETURNING":
                self._move_toward(state, state["baseLat"], state["baseLng"], speed=0.0010)
                dist = self._distance(state["lat"], state["lng"], state["baseLat"], state["baseLng"])
                if dist < 0.001:
                    state["status"] = "AVAILABLE"
                    state["ticksInStatus"] = 0
                    state["statusDuration"] = random.randint(10, 25)
                    state["lat"] = state["baseLat"]
                    state["lng"] = state["baseLng"]

            elif status == "AVAILABLE":
                state["lat"] = state["baseLat"] + random.gauss(0, 0.0002)
                state["lng"] = state["baseLng"] + random.gauss(0, 0.0002)
                if state["ticksInStatus"] >= state["statusDuration"]:
                    state["status"] = "DISPATCHED"
                    state["targetArea"] = random.choice(list(AREA_CENTERS.keys()))
                    state["ticksInStatus"] = 0
                    state["statusDuration"] = random.randint(3, 6)

            # Collect for batch position event
            batch.append({
                "ambulanceId": state["ambulanceId"],
                "callSign": state["callSign"],
                "status": state["status"],
                "currentLocation": {"lat": state["lat"], "lng": state["lng"]},
            })

            # Track status changes for individual alerts
            if state["status"] != old_status:
                status_changes.append({
                    "ambulanceId": state["ambulanceId"],
                    "callSign": state["callSign"],
                    "status": state["status"],
                    "previousStatus": old_status,
                })

        # Publish ONE batch event for all positions (instead of 28 individual events)
        now = datetime.now(timezone.utc).isoformat()
        await self._redis.publish(CHANNEL, {
            "event": "ambulance_batch",
            "ambulances": batch,
            "timestamp": now,
        })

        # Publish individual events only for status changes (for AlertFeed)
        for sc in status_changes:
            await self._redis.publish(CHANNEL, {
                "event": "ambulance_update",
                "ambulanceId": sc["ambulanceId"],
                "callSign": sc["callSign"],
                "status": sc["status"],
                "timestamp": now,
            })

    def _move_toward(self, state: Dict, target_lat: float, target_lng: float, speed: float) -> bool:
        """Move state lat/lng toward target by speed degrees. Returns True if moved."""
        dx = target_lng - state["lng"]
        dy = target_lat - state["lat"]
        dist = math.sqrt(dx * dx + dy * dy)
        if dist < 0.0001:
            return False
        # Add slight randomness to path
        jitter_x = random.gauss(0, speed * 0.3)
        jitter_y = random.gauss(0, speed * 0.3)
        state["lng"] += (dx / dist) * speed + jitter_x
        state["lat"] += (dy / dist) * speed + jitter_y
        return True

    @staticmethod
    def _distance(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
        return math.sqrt((lat2 - lat1) ** 2 + (lng2 - lng1) ** 2)

    async def _publish_ambulance_update(self, state: Dict) -> None:
        """Publish ambulance position/status via Redis."""
        await self._redis.publish(CHANNEL, {
            "event": "ambulance_update",
            "ambulanceId": state["ambulanceId"],
            "callSign": state["callSign"],
            "status": state["status"],
            "currentLocation": {"lat": state["lat"], "lng": state["lng"]},
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })

    async def _tick_water_levels(self) -> None:
        """No-op: water levels are now managed by WaterLevelPoller (real API data).

        Areas without monitoring stations keep waterLevel=0, floodRisk='LOW'.
        """
        pass
