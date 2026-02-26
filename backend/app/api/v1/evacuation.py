from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Query, Request

from app.services import evacuation_service

router = APIRouter(prefix="/evacuation", tags=["evacuation"])


@router.get("/routes", response_model=List[Dict[str, Any]])
async def list_evacuation_routes(
    request: Request,
    area_id: Optional[str] = Query(None, alias="area_id", description="특정 구역 ID로 필터링"),
) -> List[Dict[str, Any]]:
    """
    피난 경로 목록을 반환합니다.

    NEAREST_TO 관계에 정의된 경로를 우선 반환하고,
    관계가 없을 경우 지리적 거리를 기반으로 계산된 경로를 반환합니다.

    - **area_id**: 특정 구역(AffectedArea) ID (예: AREA-GN). 생략하면 전체 반환.
    """
    neo4j = request.app.state.neo4j
    redis = request.app.state.redis
    return await evacuation_service.get_evacuation_routes(neo4j, area_id, redis)
