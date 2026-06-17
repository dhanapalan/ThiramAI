import os
from contextlib import asynccontextmanager

import psycopg2
import psycopg2.pool
import redis
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routers import proctoring

from app.utils.db import init_db, init_redis, close_connections

@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    init_redis()
    yield
    close_connections()


app = FastAPI(
    title="Hiring Platform – Proctoring Services",
    version="0.2.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("ALLOWED_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(proctoring.router, prefix="/proctoring", tags=["proctoring"])


@app.get("/health")
async def health():
    return {"status": "ok", "service": "proctoring-services"}
