from typing import Any, Dict, List

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from app.models.disaster import DisasterCreate, DisasterEvent, AffectedAreaInfo
from app.services import disaster_service

router = APIRouter(prefix="/disasters", tags=["disasters"])


class StatusUpdate(BaseModel):
    status: str


@router.get("", response_model=List[Dict[str, Any]])
async def list_disasters(request: Request) -> List[Dict[str, Any]]:
    """Return all disaster events ordered by start time descending."""
    neo4j = request.app.state.neo4j
    return await disaster_service.get_all_disasters(neo4j)


@router.get("/{event_id}", response_model=Dict[str, Any])
async def get_disaster(event_id: str, request: Request) -> Dict[str, Any]:
    """Return a single disaster event with its affected areas."""
    neo4j = request.app.state.neo4j

    event = await disaster_service.get_disaster(neo4j, event_id)
    if event is None:
        raise HTTPException(status_code=404, detail=f"Disaster '{event_id}' not found")

    affected_areas = await disaster_service.get_affected_areas(neo4j, event_id)
    return {**event, "affectedAreas": affected_areas}


@router.post("", response_model=Dict[str, Any], status_code=201)
async def create_disaster(body: DisasterCreate, request: Request) -> Dict[str, Any]:
    """Create a new disaster event."""
    neo4j = request.app.state.neo4j
    return await disaster_service.create_disaster(neo4j, body.model_dump())


@router.patch("/{event_id}/status", response_model=Dict[str, Any])
async def update_disaster_status(
    event_id: str, body: StatusUpdate, request: Request
) -> Dict[str, Any]:
    """Update the status of a disaster event."""
    neo4j = request.app.state.neo4j
    updated = await disaster_service.update_disaster_status(neo4j, event_id, body.status)
    if updated is None:
        raise HTTPException(status_code=404, detail=f"Disaster '{event_id}' not found")
    return updated
