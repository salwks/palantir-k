from typing import Any, Dict, List

from fastapi import APIRouter, HTTPException, Request

from app.models.area import AreaUpdate
from app.services import area_service
from app.services.water_level_service import fetch_water_levels, parse_station_data

router = APIRouter(prefix="/areas", tags=["areas"])


@router.get("", response_model=List[Dict[str, Any]])
async def list_areas(request: Request) -> List[Dict[str, Any]]:
    """Return all areas ordered by flood risk severity."""
    neo4j = request.app.state.neo4j
    return await area_service.get_all_areas(neo4j)


@router.get("/{area_id}", response_model=Dict[str, Any])
async def get_area(area_id: str, request: Request) -> Dict[str, Any]:
    """Return a single area by its ID."""
    neo4j = request.app.state.neo4j
    area = await area_service.get_area(neo4j, area_id)
    if area is None:
        raise HTTPException(status_code=404, detail=f"Area '{area_id}' not found")
    return area


@router.get("/{area_id}/resources", response_model=Dict[str, Any])
async def get_area_resources(area_id: str, request: Request) -> Dict[str, Any]:
    """Return all resources located in or responding to an area."""
    neo4j = request.app.state.neo4j
    # Verify the area exists first
    area = await area_service.get_area(neo4j, area_id)
    if area is None:
        raise HTTPException(status_code=404, detail=f"Area '{area_id}' not found")
    return await area_service.get_area_resources(neo4j, area_id)


@router.patch("/{area_id}", response_model=Dict[str, Any])
async def update_area(
    area_id: str, body: AreaUpdate, request: Request
) -> Dict[str, Any]:
    """Partially update an area's water level and/or flood risk."""
    neo4j = request.app.state.neo4j
    updated = await area_service.update_area(neo4j, area_id, body.model_dump(exclude_none=True))
    if updated is None:
        raise HTTPException(status_code=404, detail=f"Area '{area_id}' not found")
    return updated


@router.get("/water-levels/realtime", response_model=List[Dict[str, Any]])
async def get_realtime_water_levels() -> List[Dict[str, Any]]:
    """Return real-time water level data from Seoul Open Data API."""
    rows = await fetch_water_levels()
    return parse_station_data(rows)


@router.post("/{area_id}/evacuate", response_model=Dict[str, Any])
async def evacuate_area(area_id: str, request: Request) -> Dict[str, Any]:
    """Issue an evacuation order for an area."""
    neo4j = request.app.state.neo4j
    redis = request.app.state.redis

    result = await area_service.evacuate_area(neo4j, area_id)
    if result is None:
        raise HTTPException(status_code=404, detail=f"Area '{area_id}' not found")

    await redis.publish("disaster-events", {
        "event": "evacuation_order",
        "areaId": area_id,
        "name": result.get("name", area_id),
        "evacuationStatus": "ORDERED",
        "message": f"'{result.get('name', area_id)}' 대피 명령 발령",
    })

    return result
