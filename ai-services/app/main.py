import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routers import analysis, resume, jd_generator, matching, scoring_config, voice_interview, evaluation


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: load ML models, warm caches, etc.
    yield
    # Shutdown: release resources


app = FastAPI(
    title="Hiring Platform – AI Services",
    version="0.1.0",
    lifespan=lifespan,
)

_allowed_origins = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Serve as JSON body size limit for resume parsing
app.router.redirect_slashes = False

app.include_router(analysis.router,        prefix="/analysis", tags=["analysis"])
app.include_router(resume.router,          prefix="/resume",   tags=["resume"])
app.include_router(jd_generator.router,    prefix="/jd",       tags=["jd-generator"])
app.include_router(matching.router,        prefix="/match",    tags=["matching"])
app.include_router(scoring_config.router,  prefix="/match",    tags=["scoring-config"])
app.include_router(voice_interview.router, prefix="/voice",    tags=["voice-interview"])
app.include_router(evaluation.router,      prefix="/eval",     tags=["evaluation"])


@app.get("/health")
async def health():
    return {"status": "ok", "service": "ai-services"}
