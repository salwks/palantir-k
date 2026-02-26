import json
import logging
import re
import uuid
from typing import Any, Dict, List, Optional

from app.core.claude_client import ClaudeClient
from app.core.neo4j_client import Neo4jClient
from app.core.redis_client import RedisClient
from app.models.ai import AIQueryResponse, Recommendation, RecommendationAction, RecommendationStatus
from app.prompts.nl2cypher import SUMMARIZE_PROMPT, SYSTEM_PROMPT as NL2CYPHER_SYSTEM
from app.prompts.recommendation import SYSTEM_PROMPT as RECOMMENDATION_SYSTEM

logger = logging.getLogger(__name__)

# Redis key prefix for recommendations
_REC_PREFIX = "recommendation:"
_REC_TTL = 3600  # 1 hour

# Write-operation keywords that must not appear in Claude-generated Cypher
_WRITE_KEYWORDS = re.compile(
    r"\b(CREATE|DELETE|SET|MERGE|REMOVE|DETACH|DROP|CALL|LOAD)\b",
    re.IGNORECASE,
)


def _extract_cypher(text: str) -> Optional[str]:
    """Extract the first Cypher code block from *text*."""
    match = re.search(r"```(?:cypher)?\s*(.*?)```", text, re.DOTALL | re.IGNORECASE)
    if match:
        return match.group(1).strip()
    # Fallback: look for lines that start with common Cypher read keywords
    lines = [
        line.strip()
        for line in text.splitlines()
        if re.match(r"^(MATCH|WITH|RETURN|OPTIONAL|CALL\s+db\.)", line.strip(), re.IGNORECASE)
    ]
    return "\n".join(lines) if lines else None


def _is_read_only(cypher: str) -> bool:
    """Return True only if the query contains no write operations."""
    return not bool(_WRITE_KEYWORDS.search(cypher))


async def nl_to_cypher(
    claude: ClaudeClient,
    neo4j: Neo4jClient,
    question: str,
) -> AIQueryResponse:
    """Translate a natural language question to Cypher, execute it, and summarise."""

    # Step 1: Ask Claude to generate a Cypher query
    raw_response = await claude.query(
        system_prompt=NL2CYPHER_SYSTEM,
        user_message=question,
    )

    cypher = _extract_cypher(raw_response)

    if not cypher:
        return AIQueryResponse(
            question=question,
            cypher_query=None,
            result="Cypher 쿼리를 생성할 수 없습니다. 질문을 다시 작성해 주세요.",
            data=None,
        )

    # Step 2: Validate that the query is read-only
    if not _is_read_only(cypher):
        logger.warning("Claude generated a write query; rejecting. Query: %s", cypher)
        return AIQueryResponse(
            question=question,
            cypher_query=cypher,
            result="보안상의 이유로 데이터를 변경하는 쿼리는 실행할 수 없습니다.",
            data=None,
        )

    # Step 3: Execute the Cypher query against Neo4j
    try:
        data = await neo4j.execute_read(cypher)
    except Exception as exc:
        logger.error("Cypher execution error: %s", exc)
        return AIQueryResponse(
            question=question,
            cypher_query=cypher,
            result=f"쿼리 실행 중 오류가 발생했습니다: {exc}",
            data=None,
        )

    # Step 4: Ask Claude to summarise the results in Korean
    summary_user_message = (
        f"질문: {question}\n\n"
        f"Cypher 쿼리: {cypher}\n\n"
        f"쿼리 결과 (JSON):\n{json.dumps(data, ensure_ascii=False, indent=2)}"
    )
    summary = await claude.query(
        system_prompt=SUMMARIZE_PROMPT,
        user_message=summary_user_message,
    )

    return AIQueryResponse(
        question=question,
        cypher_query=cypher,
        result=summary,
        data=data,
    )


async def _gather_situation_context(neo4j: Neo4jClient) -> Dict[str, Any]:
    """Collect a snapshot of the current disaster situation from Neo4j."""

    # Active disasters
    disasters_query = """
    MATCH (e:DisasterEvent {status: 'ACTIVE'})
    RETURN e {.*} AS event
    ORDER BY e.severity DESC
    """

    # High-risk areas
    areas_query = """
    MATCH (a:AffectedArea)
    WHERE a.floodRisk IN ['HIGH', 'CRITICAL']
    OPTIONAL MATCH (e:DisasterEvent)-[r:AFFECTS]->(a)
    RETURN a {.*, affectedBy: collect(e.title)} AS area
    ORDER BY a.waterLevel DESC
    LIMIT 10
    """

    # Shelter availability
    shelters_query = """
    MATCH (s:Shelter)
    RETURN s {.*} AS shelter
    ORDER BY (s.capacity - s.currentOccupancy) ASC
    LIMIT 10
    """

    # Hospital capacity
    hospitals_query = """
    MATCH (h:Hospital)
    RETURN h {.*} AS hospital
    ORDER BY h.availableBeds ASC
    LIMIT 10
    """

    # Available ambulances
    ambulances_query = """
    MATCH (amb:Ambulance {status: 'AVAILABLE'})
    RETURN amb {.*} AS ambulance
    """

    disasters = await neo4j.execute_read(disasters_query)
    areas = await neo4j.execute_read(areas_query)
    shelters = await neo4j.execute_read(shelters_query)
    hospitals = await neo4j.execute_read(hospitals_query)
    ambulances = await neo4j.execute_read(ambulances_query)

    return {
        "active_disasters": [r["event"] for r in disasters],
        "high_risk_areas": [r["area"] for r in areas],
        "shelters": [r["shelter"] for r in shelters],
        "hospitals": [r["hospital"] for r in hospitals],
        "available_ambulances": [r["ambulance"] for r in ambulances],
    }


def _parse_recommendations(raw_json: str) -> List[Dict[str, Any]]:
    """Extract the JSON array from Claude's response."""
    # Try to find a code block first
    match = re.search(r"```(?:json)?\s*(.*?)```", raw_json, re.DOTALL)
    if match:
        raw_json = match.group(1).strip()

    try:
        data = json.loads(raw_json)
        if isinstance(data, list):
            return data
    except json.JSONDecodeError:
        logger.error("Failed to parse recommendation JSON: %s", raw_json[:500])

    return []


async def get_recommendations(
    claude: ClaudeClient,
    neo4j: Neo4jClient,
    redis: RedisClient,
) -> List[Recommendation]:
    """Generate AI-powered recommendations for the current disaster situation."""

    context = await _gather_situation_context(neo4j)
    context_json = json.dumps(context, ensure_ascii=False, indent=2)

    user_message = (
        "현재 재난 상황 데이터를 분석하여 즉각적인 대응 조치를 추천해 주세요.\n\n"
        f"현재 상황:\n{context_json}"
    )

    raw_response = await claude.query(
        system_prompt=RECOMMENDATION_SYSTEM,
        user_message=user_message,
        max_tokens=4096,
    )

    raw_list = _parse_recommendations(raw_response)
    recommendations: List[Recommendation] = []

    for item in raw_list:
        rec_id = str(uuid.uuid4())
        actions = [
            RecommendationAction(
                type=a.get("type", ""),
                targetId=a.get("targetId", ""),
                targetName=a.get("targetName", ""),
                detail=a.get("detail", ""),
            )
            for a in item.get("actions", [])
        ]
        rec = Recommendation(
            id=rec_id,
            type=item.get("type", "UNKNOWN"),
            description=item.get("description", ""),
            confidence=float(item.get("confidence", 0.5)),
            actions=actions,
            status=RecommendationStatus.PENDING,
        )
        # Store in Redis with 1-hour TTL
        await redis.set(
            f"{_REC_PREFIX}{rec_id}",
            rec.model_dump(mode="json"),
            ttl=_REC_TTL,
        )
        recommendations.append(rec)

    return recommendations


async def approve_recommendation(
    redis: RedisClient,
    neo4j: Neo4jClient,
    rec_id: str,
) -> Optional[Dict[str, Any]]:
    """Mark a recommendation as APPROVED, execute its actions, and return the updated record."""
    from app.services.action_executor import execute_recommendation

    raw = await redis.get(f"{_REC_PREFIX}{rec_id}")
    if raw is None:
        return None

    data = json.loads(raw)
    data["status"] = RecommendationStatus.APPROVED.value

    # Execute actions
    execution_results = await execute_recommendation(neo4j, redis, data)
    data["executionResults"] = execution_results

    await redis.set(f"{_REC_PREFIX}{rec_id}", data, ttl=_REC_TTL)
    return data


async def reject_recommendation(
    redis: RedisClient,
    rec_id: str,
) -> Optional[Dict[str, Any]]:
    """Mark a recommendation as REJECTED and return the updated record."""
    raw = await redis.get(f"{_REC_PREFIX}{rec_id}")
    if raw is None:
        return None

    data = json.loads(raw)
    data["status"] = RecommendationStatus.REJECTED.value

    await redis.set(f"{_REC_PREFIX}{rec_id}", data, ttl=_REC_TTL)
    return data
