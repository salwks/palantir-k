import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.core.neo4j_client import Neo4jClient


async def get_all_disasters(neo4j: Neo4jClient) -> List[Dict[str, Any]]:
    """Return all disaster events ordered by start time descending."""
    query = """
    MATCH (e:DisasterEvent)
    RETURN e {.*} AS event
    ORDER BY e.startedAt DESC
    """
    rows = await neo4j.execute_read(query)
    return [row["event"] for row in rows]


async def get_disaster(neo4j: Neo4jClient, event_id: str) -> Optional[Dict[str, Any]]:
    """Return a single disaster event by its ID, or None if not found."""
    query = """
    MATCH (e:DisasterEvent {eventId: $eventId})
    RETURN e {.*} AS event
    """
    rows = await neo4j.execute_read(query, {"eventId": event_id})
    if not rows:
        return None
    return rows[0]["event"]


async def create_disaster(neo4j: Neo4jClient, data: Dict[str, Any]) -> Dict[str, Any]:
    """Create a new DisasterEvent node and return it."""
    now = datetime.now(timezone.utc).isoformat()
    event_id = data.get("eventId") or str(uuid.uuid4())

    query = """
    CREATE (e:DisasterEvent {
        eventId: $eventId,
        type: $type,
        severity: $severity,
        status: $status,
        title: $title,
        description: $description,
        startedAt: $startedAt,
        updatedAt: $updatedAt
    })
    RETURN e {.*} AS event
    """
    params = {
        "eventId": event_id,
        "type": data["type"],
        "severity": data["severity"],
        "status": data.get("status", "ACTIVE"),
        "title": data["title"],
        "description": data.get("description", ""),
        "startedAt": now,
        "updatedAt": now,
    }
    rows = await neo4j.execute_write(query, params)
    return rows[0]["event"]


async def update_disaster_status(
    neo4j: Neo4jClient, event_id: str, status: str
) -> Optional[Dict[str, Any]]:
    """Update the status of a disaster event and return the updated node."""
    now = datetime.now(timezone.utc).isoformat()
    query = """
    MATCH (e:DisasterEvent {eventId: $eventId})
    SET e.status = $status, e.updatedAt = $updatedAt
    RETURN e {.*} AS event
    """
    rows = await neo4j.execute_write(
        query,
        {"eventId": event_id, "status": status, "updatedAt": now},
    )
    if not rows:
        return None
    return rows[0]["event"]


async def get_affected_areas(
    neo4j: Neo4jClient, event_id: str
) -> List[Dict[str, Any]]:
    """Return all areas affected by a given disaster event."""
    query = """
    MATCH (e:DisasterEvent {eventId: $eventId})-[r:AFFECTS]->(a:AffectedArea)
    RETURN a {
        .*,
        severity: r.severity
    } AS area
    ORDER BY r.severity DESC
    """
    rows = await neo4j.execute_read(query, {"eventId": event_id})
    return [row["area"] for row in rows]
