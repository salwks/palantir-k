from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel

from app.models.resource import ResourceOverview
from app.services import resource_service

router = APIRouter(prefix="/resources", tags=["resources"])


class AmbulanceStatusUpdate(BaseModel):
    status: str
    currentLocation: Optional[Dict[str, Any]] = None


class AmbulanceDispatch(BaseModel):
    areaId: str
    mission: str


class ShelterStatusUpdate(BaseModel):
    status: str  # OPEN / CLOSED / FULL


class MultiAmbulanceDispatch(BaseModel):
    areaId: str
    count: int = 1
    mission: str


@router.get("/overview", response_model=ResourceOverview)
async def get_resource_overview(request: Request) -> ResourceOverview:
    """Return aggregated resource counts."""
    neo4j = request.app.state.neo4j
    return await resource_service.get_resource_overview(neo4j)


@router.get("/shelters", response_model=List[Dict[str, Any]])
async def list_shelters(
    request: Request,
    area_id: Optional[str] = Query(None, alias="areaId"),
) -> List[Dict[str, Any]]:
    """Return all shelters, optionally filtered by area."""
    neo4j = request.app.state.neo4j
    return await resource_service.get_shelters(neo4j, area_id)


@router.get("/hospitals", response_model=List[Dict[str, Any]])
async def list_hospitals(
    request: Request,
    area_id: Optional[str] = Query(None, alias="areaId"),
) -> List[Dict[str, Any]]:
    """Return all hospitals, optionally filtered by area."""
    neo4j = request.app.state.neo4j
    return await resource_service.get_hospitals(neo4j, area_id)


@router.get("/fire-stations", response_model=List[Dict[str, Any]])
async def list_fire_stations(request: Request) -> List[Dict[str, Any]]:
    """Return all fire stations."""
    neo4j = request.app.state.neo4j
    return await resource_service.get_fire_stations(neo4j)


@router.get("/cameras", response_model=List[Dict[str, Any]])
async def list_cameras(
    request: Request,
    area_id: Optional[str] = Query(None, alias="areaId"),
) -> List[Dict[str, Any]]:
    """Return all CCTV cameras, optionally filtered by area."""
    neo4j = request.app.state.neo4j
    return await resource_service.get_cameras(neo4j, area_id)


@router.get("/ambulances", response_model=List[Dict[str, Any]])
async def list_ambulances(
    request: Request,
    status: Optional[str] = Query(None),
) -> List[Dict[str, Any]]:
    """Return all ambulances, optionally filtered by status."""
    neo4j = request.app.state.neo4j
    return await resource_service.get_ambulances(neo4j, status)


@router.patch("/ambulances/{ambulance_id}/status", response_model=Dict[str, Any])
async def update_ambulance_status(
    ambulance_id: str, body: AmbulanceStatusUpdate, request: Request
) -> Dict[str, Any]:
    """Update an ambulance's status and optionally its location."""
    neo4j = request.app.state.neo4j
    updated = await resource_service.update_ambulance_status(
        neo4j, ambulance_id, body.status, body.currentLocation
    )
    if updated is None:
        raise HTTPException(
            status_code=404, detail=f"Ambulance '{ambulance_id}' not found"
        )
    return updated


@router.post("/ambulances/{ambulance_id}/dispatch", response_model=Dict[str, Any])
async def dispatch_ambulance(
    ambulance_id: str, body: AmbulanceDispatch, request: Request
) -> Dict[str, Any]:
    """Dispatch an ambulance to an area."""
    neo4j = request.app.state.neo4j
    result = await resource_service.dispatch_ambulance(
        neo4j, ambulance_id, body.areaId, body.mission
    )
    if result is None:
        raise HTTPException(
            status_code=404,
            detail=f"Ambulance '{ambulance_id}' or Area '{body.areaId}' not found",
        )
    return result


@router.patch("/shelters/{shelter_id}/status", response_model=Dict[str, Any])
async def update_shelter_status(
    shelter_id: str, body: ShelterStatusUpdate, request: Request
) -> Dict[str, Any]:
    """Update a shelter's operational status (OPEN/CLOSED/FULL)."""
    neo4j = request.app.state.neo4j
    redis = request.app.state.redis

    updated = await resource_service.update_shelter_status(neo4j, shelter_id, body.status)
    if updated is None:
        raise HTTPException(
            status_code=404, detail=f"Shelter '{shelter_id}' not found"
        )

    await redis.publish("disaster-events", {
        "event": "shelter_update",
        "shelterId": shelter_id,
        "status": body.status,
        "name": updated.get("name", shelter_id),
        "message": f"대피소 '{updated.get('name', shelter_id)}' 상태 변경: {body.status}",
    })

    return updated


@router.post("/ambulances/dispatch-multi", response_model=List[Dict[str, Any]])
async def dispatch_multiple_ambulances(
    body: MultiAmbulanceDispatch, request: Request
) -> List[Dict[str, Any]]:
    """Dispatch multiple available ambulances to an area."""
    neo4j = request.app.state.neo4j
    redis = request.app.state.redis

    results = await resource_service.dispatch_multiple_ambulances(
        neo4j, body.areaId, body.count, body.mission
    )

    for amb in results:
        await redis.publish("disaster-events", {
            "event": "ambulance_update",
            "ambulanceId": amb.get("ambulanceId"),
            "status": "DISPATCHED",
            "callSign": amb.get("callSign"),
            "areaId": body.areaId,
            "message": f"구급차 {amb.get('callSign', '')} 출동",
        })

    return results
