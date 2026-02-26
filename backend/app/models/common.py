from datetime import datetime, timezone
from typing import Any, Dict

from pydantic import BaseModel, Field


class LocationPoint(BaseModel):
    lat: float = Field(..., description="Latitude")
    lng: float = Field(..., description="Longitude")


class SSEEvent(BaseModel):
    event: str = Field(..., description="SSE event type")
    data: Dict[str, Any] = Field(..., description="Event payload")
    timestamp: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat(),
        description="ISO-8601 timestamp",
    )
