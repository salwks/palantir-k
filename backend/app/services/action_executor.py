"""Execute recommendation actions against Neo4j and publish SSE events."""

import logging
from datetime import datetime, timezone
from typing import Any, Dict, List

from app.core.neo4j_client import Neo4jClient
from app.core.redis_client import RedisClient
from app.services import resource_service

logger = logging.getLogger(__name__)

_SSE_CHANNEL = "disaster-events"


async def _dispatch_ambulance(
    neo4j: Neo4jClient,
    redis: RedisClient,
    action: Dict[str, Any],
) -> Dict[str, Any]:
    """Dispatch an ambulance to an area."""
    ambulance_id = action.get("targetId", "")
    area_id = action.get("areaId", "")
    detail = action.get("detail", "AI 추천에 의한 파견")

    if not ambulance_id or not area_id:
        return {"action": "dispatch_ambulance", "success": False, "error": "targetId 또는 areaId 누락"}

    result = await resource_service.dispatch_ambulance(neo4j, ambulance_id, area_id, detail)
    if result is None:
        return {"action": "dispatch_ambulance", "success": False, "error": f"구급차 '{ambulance_id}' 또는 구역 '{area_id}' 미발견"}

    await redis.publish(_SSE_CHANNEL, {
        "event": "action_executed",
        "action": "dispatch_ambulance",
        "ambulanceId": ambulance_id,
        "areaId": area_id,
        "message": f"구급차 {result.get('callSign', ambulance_id)} 출동 완료",
    })

    return {"action": "dispatch_ambulance", "success": True, "ambulanceId": ambulance_id, "callSign": result.get("callSign")}


async def _open_shelter(
    neo4j: Neo4jClient,
    redis: RedisClient,
    action: Dict[str, Any],
) -> Dict[str, Any]:
    """Open a shelter (set status to OPEN)."""
    shelter_id = action.get("targetId", "")
    if not shelter_id:
        return {"action": "open_shelter", "success": False, "error": "targetId 누락"}

    query = """
    MATCH (s:Shelter {shelterId: $shelterId})
    SET s.status = 'OPEN'
    RETURN s {.*} AS shelter
    """
    rows = await neo4j.execute_write(query, {"shelterId": shelter_id})
    if not rows:
        return {"action": "open_shelter", "success": False, "error": f"대피소 '{shelter_id}' 미발견"}

    shelter = rows[0]["shelter"]
    await redis.publish(_SSE_CHANNEL, {
        "event": "shelter_update",
        "shelterId": shelter_id,
        "status": "OPEN",
        "name": shelter.get("name", shelter_id),
        "message": f"대피소 '{shelter.get('name', shelter_id)}' 개방됨",
    })

    return {"action": "open_shelter", "success": True, "shelterId": shelter_id, "name": shelter.get("name")}


async def _evacuate_area(
    neo4j: Neo4jClient,
    redis: RedisClient,
    action: Dict[str, Any],
) -> Dict[str, Any]:
    """Issue an evacuation order for an area."""
    area_id = action.get("targetId", "")
    if not area_id:
        return {"action": "evacuate_area", "success": False, "error": "targetId 누락"}

    now = datetime.now(timezone.utc).isoformat()
    query = """
    MATCH (a:AffectedArea {areaId: $areaId})
    SET a.evacuationStatus = 'ORDERED', a.evacuationOrderedAt = $orderedAt
    RETURN a {.*} AS area
    """
    rows = await neo4j.execute_write(query, {"areaId": area_id, "orderedAt": now})
    if not rows:
        return {"action": "evacuate_area", "success": False, "error": f"구역 '{area_id}' 미발견"}

    area = rows[0]["area"]
    await redis.publish(_SSE_CHANNEL, {
        "event": "evacuation_order",
        "areaId": area_id,
        "name": area.get("name", area_id),
        "evacuationStatus": "ORDERED",
        "message": f"'{area.get('name', area_id)}' 대피 명령 발령",
    })

    return {"action": "evacuate_area", "success": True, "areaId": area_id, "name": area.get("name")}


# Action type → handler mapping
_ACTION_HANDLERS = {
    "DISPATCH_AMBULANCE": _dispatch_ambulance,
    "dispatch_ambulance": _dispatch_ambulance,
    "OPEN_SHELTER": _open_shelter,
    "open_shelter": _open_shelter,
    "EVACUATE": _evacuate_area,
    "evacuate": _evacuate_area,
    "EVACUATION": _evacuate_area,
}


async def execute_recommendation(
    neo4j: Neo4jClient,
    redis: RedisClient,
    recommendation_data: Dict[str, Any],
) -> List[Dict[str, Any]]:
    """Execute all actions in a recommendation and return results."""
    actions = recommendation_data.get("actions", [])
    results: List[Dict[str, Any]] = []

    for action in actions:
        action_type = action.get("type", "")
        handler = _ACTION_HANDLERS.get(action_type)

        if handler is None:
            results.append({
                "action": action_type,
                "success": False,
                "error": f"지원하지 않는 액션 유형: {action_type}",
            })
            continue

        try:
            result = await handler(neo4j, redis, action)
            results.append(result)
        except Exception as exc:
            logger.error("Action execution error [%s]: %s", action_type, exc)
            results.append({
                "action": action_type,
                "success": False,
                "error": str(exc),
            })

    return results
