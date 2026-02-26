from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field


class DisasterEvent(BaseModel):
    eventId: str
    type: str
    severity: int = Field(..., ge=1, le=5, description="Severity level 1-5")
    status: str
    title: str
    description: Optional[str] = None
    startedAt: Optional[datetime] = None
    updatedAt: Optional[datetime] = None


class DisasterCreate(BaseModel):
    type: str
    severity: int = Field(..., ge=1, le=5)
    title: str
    description: Optional[str] = None
    status: str = "ACTIVE"


class DisasterUpdate(BaseModel):
    status: Optional[str] = None
    severity: Optional[int] = Field(None, ge=1, le=5)
    description: Optional[str] = None


class AffectedAreaInfo(BaseModel):
    areaId: str
    name: str
    severity: Optional[int] = None
    waterLevel: Optional[float] = None
