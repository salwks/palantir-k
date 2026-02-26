from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class RecommendationStatus(str, Enum):
    PENDING = "PENDING"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"


class AIQuery(BaseModel):
    question: str = Field(..., description="Natural language question about the disaster situation")


class AIQueryResponse(BaseModel):
    question: str
    cypher_query: Optional[str] = None
    result: str
    data: Optional[List[Dict[str, Any]]] = None


class RecommendationAction(BaseModel):
    type: str
    targetId: str
    targetName: str
    detail: str


class Recommendation(BaseModel):
    id: str
    type: str
    description: str
    confidence: float = Field(..., ge=0.0, le=1.0)
    actions: List[RecommendationAction] = Field(default_factory=list)
    status: RecommendationStatus = RecommendationStatus.PENDING
