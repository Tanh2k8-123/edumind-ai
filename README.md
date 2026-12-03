# EduMind AI — Applied-AI Learning Platform (NestJS · Hybrid RAG · Early Warning · RBAC MCP)

An end-to-end production-minded Applied-AI Backend platform engineered for university learning management: **Hybrid RAG Study Assistant** (`pgvector` + PostgreSQL Full-Text Search + Reciprocal Rank Fusion), **Deterministic + Structured-LLM Student Early Warning**, **5-Layer OWASP LLM & API Security Guardrails**, **Prompt Versioning + LLMOps Telemetry**, and an **RBAC-aware MCP Server**.

---

## System Architecture

```mermaid
flowchart TB
    Web["Next.js Web UI (apps/web)"] -->|"REST / SSE + JWT"| API["NestJS Modular Monolith (apps/api)"]
    Agent["Claude Desktop / MCP Client"] -->|"MCP stdio"| MCP["Thin RBAC MCP Server (apps/mcp)"]
    MCP -->|"REST + User JWT"| API

    API -->|"Enqueue ingest & scan"| Redis[("Redis (BullMQ, Cache, Rate Limit)")]
    Redis --> Worker["Background Worker (apps/worker)"]

    API -->|"ACID + RBAC + pgvector + FTS"| PG[("PostgreSQL 16 + pgvector")]
    Worker -->|"Chunks + Embeddings + Alerts"| PG
    API -->|"Chat History + ai_call_logs"| Mongo[("MongoDB 7")]
    API -->|"Generate / Stream / Embed"| LLM["LLMProvider (Gemini / OpenAI / Mock)"]
    API -->|"Traces & Cost"| Langfuse["Langfuse (Optional)"]
```

## Key Engineering Highlights

- **Auth & Resource-Level Authorization (OWASP API1 BOLA Prevention):** Argon2id password hashing, JWT Access Tokens (15m), SHA-256 hashed **Refresh Token Rotation with Token-Family Reuse Detection**, **Google OAuth 2.0 Authorization Code + PKCE (S256)**, and `CourseAccessGuard` enforcing Student enrollment / Lecturer ownership **before** any RAG retrieval.
- **Production-Lite Hybrid RAG Pipeline:** Async BullMQ ingestion (`apps/worker`) parsing PDF, DOCX, PPTX, MD, TXT while preserving page/slide numbers → Heading-aware chunking with overlap → Batch embeddings → RBAC pre-filtered **Hybrid Search** (`pgvector` HNSW cosine + PostgreSQL FTS `ts_rank_cd` with `immutable_unaccent`) fused via **Reciprocal Rank Fusion (`k = 60`)** → SSE streaming answers with inline `[doc:<id>, p.<page>]` citations and out-of-scope refusal.
- **5-Layer OWASP LLM Defense-in-Depth:** (1) Backend RBAC pre-filter, (2) Multilingual EN/VN `InputGuardService` (zero-width stripping, NFKC normalization, injection rules), (3) Per-request randomized XML delimiter isolation against indirect prompt injection, (4) `OutputGuardService` (Vietnamese PII redaction + hallucinated citation removal), (5) Helmet, strict CORS, ValidationPipe, and Redis-ready throttling.
- **Student Early Warning (Explainable Rule Engine + Structured LLM):** Pure deterministic weighted scoring (`35%` attendance, `35%` midterm, `20%` late/missing submissions, `10%` declining grade trend) running via daily BullMQ cron → Structured JSON LLM explanation validated by **Zod + self-repair retry loop** only for `MEDIUM`/`HIGH` risk students → Lecturer review workflow (`ACKNOWLEDGE` / `DISMISSED` / `RESOLVED`).
- **RBAC-Preserving MCP Server (`apps/mcp`):** Thin `@modelcontextprotocol/sdk` gateway exposing `list_my_courses`, `search_course_docs`, `get_student_risk`, `list_assignments`, and `get_course_overview` forwarding the caller's personal JWT to eliminate the Confused Deputy vulnerability.
- **LLMOps, Eval & Red-Teaming (`eval/`):** Immutable `prompt_versions` table in Postgres (activate/rollback), per-call token/latency/cost tracking in MongoDB `ai_call_logs` + optional Langfuse traces, plus automated **Hybrid RAG Retrieval Eval (`Hit@5`, `MRR`, `Refusal Accuracy`)** and **OWASP Red-Team Eval**.

---

## Monorepo Layout

| Package / App | Responsibility |
|---|---|
| `apps/api` | NestJS modular monolith (`auth`, `lms`, `documents`, `rag`, `guardrails`, `early-warning`, `llm`, `prompts`, `telemetry`) |
| `apps/worker` | BullMQ async worker for PDF/DOCX/PPTX ingestion + daily 02:00 early-warning risk scan cron |
| `apps/mcp` | Standalone RBAC-aware MCP server (`stdio`) forwarding caller JWTs to `apps/api` |
| `apps/web` | Next.js App Router Web UI (Login, Course Document Manager, Streaming RAG Chat + Citation Dialog, Early-Warning Dashboard) |
| `packages/shared` | Shared enums, Zod schemas, cost estimator, and deterministic weighted `risk-engine` |
| `packages/db` | Drizzle ORM schema (`pgvector` + `tsvector`), SQL migrations, and deterministic seed script (200 students, 5 courses) |
| `eval` | Automated RAG retrieval evaluation + OWASP LLM Red-Team security benchmark |
| `docs/study` | Phase-by-phase Vietnamese study guides, interview Q&A, and final mock interview pack |

---

## Quick Start

```bash
# 1. Copy environment variables (set GEMINI_API_KEY, or set LLM_PROVIDER=mock for offline demo)
cp .env.example .env

# 2. Install workspace dependencies
pnpm install

# 3. Start PostgreSQL (pgvector), MongoDB, and Redis
pnpm infra:up
# Optional: include Langfuse at http://localhost:3005
pnpm infra:up:full

# 4. Run PostgreSQL migrations & seed 200 students + 5 courses + default prompts
pnpm db:migrate
pnpm db:seed

# 5. Start API (3001), Worker, and Web UI (3000)
pnpm dev:api
pnpm dev:worker
pnpm dev:web
```

- **Web UI:** `http://localhost:3000` (Demo accounts, password `EduMind@2026`: `lecturer.ai@cmc.edu.vn`, `sv001@cmc.edu.vn`, `admin@cmc.edu.vn`)
- **Swagger OpenAPI:** `http://localhost:3001/docs`

---

## Running Tests & Evaluations

```bash
pnpm typecheck      # TypeScript check across all apps & packages
pnpm lint           # ESLint across monorepo
pnpm test           # Unit tests (risk-engine, RBAC guard, RRF, guardrails, LLM gateway, chunker, MCP tools)
pnpm test:e2e       # Supertest NestJS E2E tests (Auth, BOLA 403, Guardrails, RAG citations, SSE stream)
pnpm eval:redteam   # OWASP LLM Red-Team security benchmark -> eval/reports/redteam-report.md
pnpm eval:rag       # Hybrid RAG Retrieval & Refusal benchmark -> eval/reports/rag-eval-report.md
pnpm build          # Full production build of all 6 workspaces
```

See [docs/DEPLOY.md](docs/DEPLOY.md) for the complete local Docker Compose setup, service runbook, and MCP Inspector guide, and [docs/study/](docs/study/) for the study & interview preparation series.
