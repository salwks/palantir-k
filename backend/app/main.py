import asyncio
import logging
from contextlib import asynccontextmanager
from typing import AsyncGenerator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.core.claude_client import ClaudeClient
from app.core.neo4j_client import Neo4jClient
from app.core.redis_client import RedisClient
from app.api.v1 import disasters, areas, resources, ai, stream, evacuation, timeline
from app.services.simulation_service import DisasterSimulator
from app.services.water_level_service import WaterLevelPoller
from app.services.hospital_service import HospitalPoller
from app.services.shelter_service import ShelterPoller
from app.services.weather_forecast_service import WeatherForecastPoller
from app.services.population_service import PopulationPoller

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Manage the lifecycle of all external service clients."""

    # --- Startup ---
    logger.info("Starting Palantir-K backend...")

    neo4j_client = Neo4jClient(
        uri=settings.NEO4J_URI,
        user=settings.NEO4J_USER,
        password=settings.NEO4J_PASSWORD,
    )
    await neo4j_client.connect()
    app.state.neo4j = neo4j_client

    redis_client = RedisClient(url=settings.REDIS_URL)
    await redis_client.connect()
    app.state.redis = redis_client

    claude_client = ClaudeClient(api_key=settings.ANTHROPIC_API_KEY)
    claude_client.connect()
    app.state.claude = claude_client

    logger.info("All service clients initialised. Application is ready.")

    # --- Start background tasks ---
    simulator = DisasterSimulator(neo4j_client, redis_client)
    sim_task = asyncio.create_task(simulator.start())
    app.state.simulator = simulator

    # Real-time water level polling from Seoul Open Data API
    wl_poller = WaterLevelPoller(neo4j_client, redis_client)
    wl_task = asyncio.create_task(wl_poller.start())
    app.state.water_level_poller = wl_poller

    # Emergency hospital data from data.go.kr
    hosp_poller = HospitalPoller(neo4j_client, redis_client)
    hosp_task = asyncio.create_task(hosp_poller.start())
    app.state.hospital_poller = hosp_poller

    # Civil defense shelter data from data.go.kr
    shlt_poller = ShelterPoller(neo4j_client, redis_client)
    shlt_task = asyncio.create_task(shlt_poller.start())
    app.state.shelter_poller = shlt_poller

    # KMA ultra-short-term weather forecast data
    wx_poller = WeatherForecastPoller(neo4j_client, redis_client)
    wx_task = asyncio.create_task(wx_poller.start())
    app.state.weather_poller = wx_poller

    # Seoul living population data (자치구 단위 생활인구)
    pop_poller = PopulationPoller(neo4j_client, redis_client)
    pop_task = asyncio.create_task(pop_poller.start())
    app.state.population_poller = pop_poller

    yield  # Application is running here

    # --- Shutdown ---
    logger.info("Shutting down Palantir-K backend...")
    simulator.stop()
    sim_task.cancel()
    wl_poller.stop()
    wl_task.cancel()
    hosp_poller.stop()
    hosp_task.cancel()
    shlt_poller.stop()
    shlt_task.cancel()
    wx_poller.stop()
    wx_task.cancel()
    pop_poller.stop()
    pop_task.cancel()
    for t in [sim_task, wl_task, hosp_task, shlt_task, wx_task, pop_task]:
        try:
            await t
        except asyncio.CancelledError:
            pass

    await neo4j_client.close()
    await redis_client.close()
    await claude_client.close()

    logger.info("All service clients closed. Shutdown complete.")


def create_app() -> FastAPI:
    """Factory function that creates and configures the FastAPI application."""
    app = FastAPI(
        title="Palantir-K",
        description="AI-powered disaster management system backend",
        version="0.1.0",
        lifespan=lifespan,
    )

    # CORS middleware
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Register API routers under /api/v1
    prefix = "/api/v1"
    app.include_router(disasters.router, prefix=prefix)
    app.include_router(areas.router, prefix=prefix)
    app.include_router(resources.router, prefix=prefix)
    app.include_router(ai.router, prefix=prefix)
    app.include_router(stream.router, prefix=prefix)
    app.include_router(evacuation.router, prefix=prefix)
    app.include_router(timeline.router, prefix=prefix)

    @app.get("/", tags=["health"])
    async def root() -> dict:
        return {"service": "palantir-k", "version": "0.1.0"}

    @app.get("/health", tags=["health"])
    async def health() -> dict:
        return {"status": "ok"}

    return app


app = create_app()
