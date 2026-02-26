from typing import Any, Dict, List

from fastapi import APIRouter, HTTPException, Request

from app.models.ai import AIQuery, AIQueryResponse, Recommendation
from app.services import ai_service

router = APIRouter(prefix="/ai", tags=["ai"])


@router.post("/query", response_model=AIQueryResponse)
async def natural_language_query(body: AIQuery, request: Request) -> AIQueryResponse:
    """Translate a natural language question to Cypher, execute it, and return a Korean summary."""
    claude = request.app.state.claude
    neo4j = request.app.state.neo4j
    return await ai_service.nl_to_cypher(claude, neo4j, body.question)


@router.get("/recommendations", response_model=List[Recommendation])
async def generate_recommendations(request: Request) -> List[Recommendation]:
    """Analyse the current situation and generate AI-powered recommendations."""
    claude = request.app.state.claude
    neo4j = request.app.state.neo4j
    redis = request.app.state.redis
    return await ai_service.get_recommendations(claude, neo4j, redis)


@router.post("/recommendations/{rec_id}/approve", response_model=Dict[str, Any])
async def approve_recommendation(rec_id: str, request: Request) -> Dict[str, Any]:
    """Approve a pending recommendation."""
    redis = request.app.state.redis
    neo4j = request.app.state.neo4j
    result = await ai_service.approve_recommendation(redis, neo4j, rec_id)
    if result is None:
        raise HTTPException(
            status_code=404,
            detail=f"Recommendation '{rec_id}' not found or has expired",
        )
    return result


@router.post("/recommendations/{rec_id}/reject", response_model=Dict[str, Any])
async def reject_recommendation(rec_id: str, request: Request) -> Dict[str, Any]:
    """Reject a pending recommendation."""
    redis = request.app.state.redis
    result = await ai_service.reject_recommendation(redis, rec_id)
    if result is None:
        raise HTTPException(
            status_code=404,
            detail=f"Recommendation '{rec_id}' not found or has expired",
        )
    return result
