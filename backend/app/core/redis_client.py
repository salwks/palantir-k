import asyncio
import json
import logging
from typing import Any, AsyncGenerator, Dict, Optional

import redis.asyncio as aioredis
from redis.asyncio.client import PubSub

logger = logging.getLogger(__name__)


class RedisClient:
    def __init__(self, url: str) -> None:
        self._url = url
        self._client: Optional[aioredis.Redis] = None

    async def connect(self) -> None:
        """Initialize the async Redis client and verify connectivity."""
        self._client = aioredis.from_url(
            self._url,
            encoding="utf-8",
            decode_responses=True,
        )
        await self._client.ping()
        logger.info("Redis connection established at %s", self._url)

    async def close(self) -> None:
        """Close the Redis connection."""
        if self._client:
            await self._client.aclose()
            self._client = None
            logger.info("Redis connection closed")

    def _ensure_connected(self) -> aioredis.Redis:
        if self._client is None:
            raise RuntimeError("Redis client is not connected. Call connect() first.")
        return self._client

    async def publish(self, channel: str, data: Dict[str, Any]) -> int:
        """Publish a JSON-serialised message to a Redis pub/sub channel.

        Returns the number of subscribers that received the message.
        """
        client = self._ensure_connected()
        payload = json.dumps(data, ensure_ascii=False)
        result: int = await client.publish(channel, payload)
        return result

    async def subscribe(self, channel: str) -> AsyncGenerator[Dict[str, Any], None]:
        """Subscribe to a Redis channel and yield parsed messages indefinitely.

        Yields decoded JSON dicts as they arrive. The generator exits when the
        underlying connection is closed or an error occurs.
        """
        client = self._ensure_connected()
        pubsub: PubSub = client.pubsub()
        await pubsub.subscribe(channel)
        logger.info("Subscribed to Redis channel: %s", channel)

        try:
            while True:
                message = await pubsub.get_message(
                    ignore_subscribe_messages=True, timeout=1.0
                )
                if message is not None:
                    raw = message.get("data", "")
                    if isinstance(raw, str):
                        try:
                            yield json.loads(raw)
                        except json.JSONDecodeError:
                            logger.warning(
                                "Non-JSON message on channel %s: %s", channel, raw
                            )
                else:
                    # Yield control so other coroutines can run while waiting.
                    await asyncio.sleep(0.1)
        finally:
            await pubsub.unsubscribe(channel)
            await pubsub.aclose()

    async def get(self, key: str) -> Optional[str]:
        """Return the string value stored at *key*, or None if absent."""
        client = self._ensure_connected()
        return await client.get(key)

    async def set(
        self, key: str, value: Any, ttl: Optional[int] = None
    ) -> None:
        """Store *value* (serialised to JSON if not a plain string) at *key*.

        Parameters
        ----------
        key:
            Redis key.
        value:
            Value to store. Non-string values are JSON-serialised automatically.
        ttl:
            Optional expiry time in seconds.
        """
        client = self._ensure_connected()
        if not isinstance(value, str):
            value = json.dumps(value, ensure_ascii=False)
        if ttl is not None:
            await client.set(key, value, ex=ttl)
        else:
            await client.set(key, value)

    async def delete(self, key: str) -> int:
        """Delete *key* from Redis. Returns the number of keys removed."""
        client = self._ensure_connected()
        return await client.delete(key)
