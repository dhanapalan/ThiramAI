import os
import asyncio
import json
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import redis.asyncio as aioredis

from app.api.parsing_routes import router as parsing_router
from app.services.parser import process_resume_event

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("parsing-service")

REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379")


async def listen_resume_events():
    """Subscribe to resume.uploaded events from the event bus."""
    while True:
        try:
            client = aioredis.from_url(REDIS_URL)
            pubsub = client.pubsub()
            await pubsub.subscribe("resume.uploaded")
            logger.info("Subscribed to resume.uploaded channel")
            async for message in pubsub.listen():
                if message["type"] == "message":
                    try:
                        data = json.loads(message["data"])
                        logger.info(f"Received resume event: {data.get('resumeId')}")
                        await process_resume_event(data)
                    except Exception:
                        logger.exception("Error processing resume event")
        except Exception:
            logger.exception("Redis subscription error, reconnecting in 5s")
            await asyncio.sleep(5)


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = asyncio.create_task(listen_resume_events())
    yield
    task.cancel()


app = FastAPI(
    title="Hiring Platform – Parsing Service",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("ALLOWED_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(parsing_router, prefix="/parse", tags=["parsing"])


@app.get("/health")
async def health():
    return {"status": "ok", "service": "parsing-service"}
