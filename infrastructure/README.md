# Infrastructure

## Database Migrations

All SQL migration files live in `api-gateway/db/` and are mounted into the Postgres container via docker-compose volumes. They run automatically on first database initialization in alphabetical order:

| File | Description |
|------|-------------|
| 00-rbac.sql | Core RBAC tables (users, roles, permissions) |
| 01-seed.sql | Seed data (admin user, default roles, permissions) |
| 02-session-security.sql | Sessions and security tables |
| 03-rbac-extensions.sql | Additional RBAC features |
| 04-jobs-applications.sql | Jobs and applications tables |
| 05-job-management.sql | Extended job management (versions, skills, history) |
| 06-candidate-management.sql | Candidate profiles, resumes, skills, experience |
| 07-candidate-pipeline.sql | Pipeline stages, candidate pipeline, history |
| 08-init.sql | Interview service tables |

## Service Ports

| Service | Port | Language |
|---------|------|----------|
| API Gateway | 4000 | TypeScript |
| Company Service | 4001 | JavaScript |
| Job Service | 4002 | JavaScript |
| Candidate Service | 4003 | JavaScript |
| Resume Service | 4004 | JavaScript |
| Parsing Service | 4005 | Python |
| Pipeline Service | 4006 | JavaScript |
| Interview Service | 5000 | TypeScript |
| AI Services | 8000 | Python |
| Proctoring Services | 8001 | Python |

## Event Bus

Redis pub/sub channels:
- `resume.uploaded` — published by resume-service, consumed by parsing-service
- `job.created` — published by job-service

## Architecture

```
Frontend (3000-3002) → API Gateway (4000) → Domain Services (4001-4006)
                                          → AI/Interview/Proctoring
                                          ↕ Redis Event Bus
                                          ↕ Shared PostgreSQL
```
