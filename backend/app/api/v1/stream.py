import asyncio
import json
import logging
from typing import AsyncGenerator

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/stream", tags=["stream"])

_REDIS_CHANNEL = "disaster-events"


async def _sse_generator(request: Request) -> AsyncGenerator[str, None]:
    """Yield Server-Sent Events from the Redis 'disaster-events' pub/sub channel."""
    redis = request.app.state.redis

    # Send an initial connection-established event
    yield "event: connected\ndata: {\"message\": \"SSE connection established\"}\n\n"

    try:
        async for message in redis.subscribe(_REDIS_CHANNEL):
            if await request.is_disconnected():
                logger.info("SSE client disconnected")
                break

            event_type = message.get("event", "message")
            payload = json.dumps(message, ensure_ascii=False)
            yield f"event: {event_type}\ndata: {payload}\n\n"

    except asyncio.CancelledError:
        logger.info("SSE stream cancelled")
    except Exception as exc:
        logger.error("SSE stream error: %s", exc)
        error_payload = json.dumps({"error": str(exc)})
        yield f"event: error\ndata: {error_payload}\n\n"


@router.get("/events")
async def sse_events(request: Request) -> StreamingResponse:
    """Subscribe to real-time disaster events via Server-Sent Events."""
    return StreamingResponse(
        _sse_generator(request),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )
