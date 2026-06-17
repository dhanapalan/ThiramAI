# Hiring Platform

A microservices-based hiring & interview platform.

## Architecture

| Service | Tech | Port | Description |
|---|---|---|---|
| **frontend-candidate** | Next.js 14 | 3000 | Candidate-facing portal |
| **frontend-recruiter** | Next.js 14 | 3001 | Recruiter dashboard |
| **api-gateway** | Node.js / Express | 4000 | Central entry point, rate limiting, proxy routing |
| **interview-service** | Node.js / Express + Socket.IO | 5000 | Interview CRUD + WebRTC signaling |
| **ai-services** | Python / FastAPI | 8000 | AI analysis (sentiment, summarisation) |
| **proctoring-services** | Python / FastAPI | 8001 | Real-time proctoring & anomaly detection |
| **PostgreSQL** | PostgreSQL 16 | 5432 | Primary data store |
| **Redis** | Redis 7 | 6379 | Cache, pub/sub, queues |

## Quick Start

```bash
# 1. Clone the repo
git clone <repo-url> && cd hiring-platform

# 2. Copy env file
cp .env.example .env   # then edit with real secrets

# 3. Start everything
docker compose up --build -d

# 4. Verify
curl http://localhost:4000/health
curl http://localhost:5000/health
curl http://localhost:8000/health
curl http://localhost:8001/health
```

## Development (individual service)

```bash
# Frontend
cd frontend-candidate && npm install && npm run dev

# API Gateway
cd api-gateway && npm install && npm run dev

# Interview Service
cd interview-service && npm install && npm run dev

# AI Services
cd ai-services && pip install -r requirements.txt && uvicorn app.main:app --reload

# Proctoring Services
cd proctoring-services && pip install -r requirements.txt && uvicorn app.main:app --reload --port 8001
```

## Project Structure

```
hiring-platform/
├── frontend-candidate/    # Next.js – candidate UI
├── frontend-recruiter/    # Next.js – recruiter UI
├── api-gateway/           # Express – routing & rate limiting
├── interview-service/     # Express + Socket.IO – interviews & WebRTC
├── ai-services/           # FastAPI – ML / AI analysis
├── proctoring-services/   # FastAPI – proctoring events & trust scoring
├── docker-compose.yml     # Full-stack orchestration
├── .env.example           # Environment template
└── README.md
```
