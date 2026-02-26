import logging
from typing import AsyncGenerator

import anthropic

logger = logging.getLogger(__name__)

DEFAULT_MODEL = "claude-sonnet-4-6"


class ClaudeClient:
    def __init__(self, api_key: str) -> None:
        self._api_key = api_key
        self._client: anthropic.AsyncAnthropic | None = None

    def connect(self) -> None:
        """Initialise the Anthropic async client."""
        self._client = anthropic.AsyncAnthropic(api_key=self._api_key)
        logger.info("Anthropic Claude client initialised (model: %s)", DEFAULT_MODEL)

    async def close(self) -> None:
        """Release the underlying HTTP client resources."""
        if self._client:
            await self._client.close()
            self._client = None
            logger.info("Anthropic Claude client closed")

    def _ensure_connected(self) -> anthropic.AsyncAnthropic:
        if self._client is None:
            raise RuntimeError(
                "ClaudeClient is not initialised. Call connect() first."
            )
        return self._client

    async def query(
        self,
        system_prompt: str,
        user_message: str,
        max_tokens: int = 4096,
    ) -> str:
        """Send a single-turn request and return the full text response."""
        client = self._ensure_connected()
        response = await client.messages.create(
            model=DEFAULT_MODEL,
            max_tokens=max_tokens,
            system=system_prompt,
            messages=[{"role": "user", "content": user_message}],
        )
        text = response.content[0].text if response.content else ""
        return text

    async def stream(
        self,
        system_prompt: str,
        user_message: str,
        max_tokens: int = 4096,
    ) -> AsyncGenerator[str, None]:
        """Stream a response, yielding text chunks as they arrive."""
        client = self._ensure_connected()
        async with client.messages.stream(
            model=DEFAULT_MODEL,
            max_tokens=max_tokens,
            system=system_prompt,
            messages=[{"role": "user", "content": user_message}],
        ) as stream:
            async for text_chunk in stream.text_stream:
                yield text_chunk
