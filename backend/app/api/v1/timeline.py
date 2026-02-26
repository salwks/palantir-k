"""Timeline API — snapshot retrieval and generation endpoints."""

from typing import Any, Dict, List

from fastapi import APIRouter, HTTPException, Request

from app.services import timeline_service

router = APIRouter(prefix="/timeline", tags=["timeline"])


@router.get("/{event_id}/snapshots", response_model=List[Dict[str, Any]])
async def get_snapshots(event_id: str, request: Request) -> List[Dict[str, Any]]:
    """Return all cached timeline snapshots for an event.

    Returns 404 if snapshots have not been generated yet.
    Call POST /generate first to create them.
    """
    redis = request.app.state.redis
    snapshots = await timeline_service.get_snapshots(redis, event_id)
    if snapshots is None:
        # Auto-generate on first access so the frontend always gets data
        snapshots = await timeline_service.generate_simulation_snapshots(redis, event_id)
    return snapshots


@router.post("/{event_id}/generate", response_model=Dict[str, Any])
async def generate_snapshots(event_id: str, request: Request) -> Dict[str, Any]:
    """Trigger snapshot generation for an event.

    Idempotent — returns cached data if already generated.
    """
    redis = request.app.state.redis
    snapshots = await timeline_service.generate_simulation_snapshots(redis, event_id)
    return {
        "event_id": event_id,
        "snapshot_count": len(snapshots),
        "message": f"Successfully generated {len(snapshots)} snapshots for event '{event_id}'.",
    }
