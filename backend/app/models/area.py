from typing import Any, Dict, Optional

from pydantic import BaseModel


class Area(BaseModel):
    areaId: str
    name: str
    waterLevel: float = 0.0
    floodRisk: str = "LOW"
    population: int = 0
    boundary: Optional[str] = None
    location: Optional[Dict[str, Any]] = None


class AreaUpdate(BaseModel):
    waterLevel: Optional[float] = None
    floodRisk: Optional[str] = None
