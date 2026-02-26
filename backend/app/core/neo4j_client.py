from typing import Any, Dict, List, Optional
import logging

from neo4j import AsyncGraphDatabase, AsyncDriver

logger = logging.getLogger(__name__)


class Neo4jClient:
    def __init__(self, uri: str, user: str, password: str) -> None:
        self._uri = uri
        self._user = user
        self._password = password
        self._driver: Optional[AsyncDriver] = None

    async def connect(self) -> None:
        """Initialize the async Neo4j driver and verify connectivity."""
        self._driver = AsyncGraphDatabase.driver(
            self._uri,
            auth=(self._user, self._password),
        )
        await self._driver.verify_connectivity()
        logger.info("Neo4j connection established at %s", self._uri)

    async def close(self) -> None:
        """Close the Neo4j driver and release resources."""
        if self._driver:
            await self._driver.close()
            self._driver = None
            logger.info("Neo4j connection closed")

    def _record_to_dict(self, record: Any) -> Dict[str, Any]:
        """Convert a Neo4j Record to a plain Python dict."""
        return dict(record)

    async def execute_read(
        self, query: str, params: Optional[Dict[str, Any]] = None
    ) -> List[Dict[str, Any]]:
        """Execute a read-only Cypher query and return results as list of dicts."""
        if self._driver is None:
            raise RuntimeError("Neo4j driver is not connected. Call connect() first.")

        params = params or {}

        async def _run(tx: Any) -> List[Dict[str, Any]]:
            result = await tx.run(query, **params)
            records = await result.data()
            return records

        async with self._driver.session() as session:
            return await session.execute_read(_run)

    async def execute_write(
        self, query: str, params: Optional[Dict[str, Any]] = None
    ) -> List[Dict[str, Any]]:
        """Execute a write Cypher query and return results as list of dicts."""
        if self._driver is None:
            raise RuntimeError("Neo4j driver is not connected. Call connect() first.")

        params = params or {}

        async def _run(tx: Any) -> List[Dict[str, Any]]:
            result = await tx.run(query, **params)
            records = await result.data()
            return records

        async with self._driver.session() as session:
            return await session.execute_write(_run)
