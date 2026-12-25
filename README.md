# LexisForge v2.0

**Multi-Tenant English Assessment, Real-Time Live Classroom & AI Learning Platform**

![Next.js 16](https://img.shields.io/badge/Next.js-16.5-black?logo=next.js)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Python FastAPI](https://img.shields.io/badge/FastAPI-Python_3.13-009688?logo=fastapi&logoColor=white)
![PostgreSQL pgvector](https://img.shields.io/badge/PostgreSQL-RLS_%2B_pgvector-4169E1?logo=postgresql&logoColor=white)
![Upstash Redis](https://img.shields.io/badge/Redis-Upstash_REST-DC382D?logo=redis&logoColor=white)
![Playwright](https://img.shields.io/badge/E2E-Playwright-2EAD33?logo=playwright&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-slate)

LexisForge is a production-grade, polyglot EdTech SaaS built with **Next.js 16 (App Router)**, **Supabase (PostgreSQL RLS + Realtime + pgvector)**, **Upstash Redis**, and a **Python FastAPI AI Engine**. Originally created as a single-tutor tool (`v1.0`), it evolved into a full multi-tenant platform (`v2.0`) with live exam proctoring, real-time co-review, IELTS rubric essay grading, semantic duplicate detection, and an FSRS-4.5 spaced-repetition study suite.

> **Architecture Deep Dive:** See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for Mermaid system diagrams, Realtime sequence flows, and ADRs.

---

## Core Engineering Pillars

| Pillar | Capabilities |
| :--- | :--- |
| **Multi-Tenant SaaS** | Isolated teacher/academy workspaces (`organizations` + `org_members`), Workspace Switcher, self-registration, unambiguous **Class Invite Codes** (e.g., `LEXIS-7K2P`), and dual-layer isolation (App DAL + PostgreSQL Row Level Security). |
| **Real-Time Live Classroom** | **Live Co-Review** syncs tutor section switches, focused questions, and reviewed marks to student screens (<150ms via Supabase Realtime Broadcast + polling fallback) without leaking unreviewed keys. **Live Exam Proctor Dashboard** tracks online presence, progress %, tab-exit violations, and dispatches remote **Lock / Unlock / +5m / Force Submit / Notice** commands. |
| **AI Engine (`services/ai-engine`)** | Python 3.13 FastAPI microservice (`uv`, Pydantic v2) handling async document ingestion (`ai_jobs`), **4-criteria IELTS Writing Rubric Grading** with exact inline character-offset comments, **768-dim `pgvector` semantic deduplication**, and **Audio Transcript Timestamp Alignment** — with graceful TypeScript fallbacks when running serverless-only. |
| **FSRS-4.5 & Quizlet Suite** | 6 interactive study modes (`Word List`, `Flashcards`, `Learn`, `Write`, `Match`, `Test`), Web Speech pronunciation, Bulk Import, **FSRS-4.5 forgetting-curve scheduling** (`Again / Hard / Good / Easy`, `Due Today`), and snapshotted session decks preventing card-skipping bugs. |
| **CBT Assessment Engine** | Split-screen IELTS reading/cloze & **2-column Listening Part 1**, error correction, sentence transformation, anti-cheat `ExamGuard` (fullscreen + tab-exit logging + auto-submit), per-category progress trend charts, and printable PDF study sheets. |
| **Parent Portal & Ops** | Signed 30-day read-only **Parent Portal** (`/parent/[token]`) with attendance, skill breakdown, progress charts & optional tuition; **Upstash Redis** distributed rate limiting & caching; structured JSON logging; daily demo auto-reset cron; **Docker Compose**, **Playwright E2E**, and **GitHub Actions CI**. |

---

## AI Engine Golden Eval Benchmarks

Reproducible offline evaluation suite (`cd services/ai-engine && uv run python -m evals.run_evals`):

| Benchmark Metric | Score |
| :--- | :---: |
| Glued MCQ Option Recovery Accuracy | **100.0%** (`1.0000`) |
| Listening Part 1 `split_screen` Layout Compliance | **100.0%** (`1.0000`) |
| Writing Rubric Ordering Accuracy (C1 > B1 + inline error hits) | **100.0%** (`1.0000`) |
| Semantic Dedup Separation Accuracy (`0.6144` dup vs `0.0927` unrelated) | **100.0%** (`1.0000`) |
| Audio Transcript Timestamp Alignment MAE | **0.0s** |

---

## Tech Stack

- **Frontend / Full-Stack:** Next.js 16.5 (App Router, Turbopack), React 19, TypeScript 5, Tailwind CSS 4, Lucide Icons, Zero-FOUC Dark Mode
- **Database & Realtime:** Supabase PostgreSQL (Row Level Security, `pgvector` HNSW cosine search, Realtime Broadcast & Presence, Storage)
- **Distributed Infra:** Upstash Redis REST (sliding-window rate limiting + hot state caching with bounded memory fallback)
- **AI Microservice:** Python 3.13, FastAPI, Pydantic v2, `uv`, Google Gemini API (`gemini-2.5-flash` + `gemini-embedding-001`)
- **Quality & DevOps:** `tsx` unit tests (32 tests), `pytest` (6 tests), Golden LLM Evals, Playwright E2E smoke tests, Docker / Docker Compose, GitHub Actions CI

---

## Repository Structure

```text
.
├── src/
│   ├── app/
│   │   ├── api/                    # Auth, multi-tenant, live co-review, proctor, AI jobs, Question Bank, Parent Portal, health & cron
│   │   ├── tutor/                  # Tutor Studio, Assignments, Live Proctor, Question Bank, Students & Sessions Hub
│   │   ├── student/                # Student Portal, CBT Workspace, Live Review, Mistake Bank, FSRS Vocabulary
│   │   └── parent/[token]/         # Zero-login signed read-only Parent Progress Dashboard
│   ├── components/                 # SplitPane, PassageViewer, ExamGuard, QuizletStudyModes, VocabularyNotebook, ProgressTrendChart
│   ├── lib/                        # tenant, fsrs, realtime, ai-engine-client, writing-grader, embeddings, rate-limit, cache, parent-token, logger
│   └── types/                      # Shared Zod schemas & TypeScript contracts
├── services/ai-engine/             # Python FastAPI AI Engine (app/, evals/, tests/, Dockerfile, pyproject.toml)
├── supabase/
│   ├── schema.sql                  # Base schema (idempotent)
│   └── migrations/                 # 001_v2_multi_tenant, 002_v2_realtime_fsrs, 003_v2_ai_engine_pgvector
├── tests/e2e/                      # Playwright smoke & security header tests
├── docs/ARCHITECTURE.md            # Mermaid architecture diagrams & ADRs
├── Dockerfile                      # Multi-stage Next.js production container
├── docker-compose.yml              # Full stack: web + redis + optional ai-engine profile
└── .github/workflows/ci.yml        # CI: TS unit tests, typecheck, build, Playwright smoke, Python pytest + LLM evals
```

---

## Local Quickstart

### 1. Environment Variables
```bash
cp .env.example .env.local
```
Fill in `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, and `APP_JWT_SECRET`. (Optional: `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `AI_ENGINE_URL`, `DEMO_MODE=true`.)

### 2. Database Setup (Supabase SQL Editor)
Run these files in order:
1. `supabase/schema.sql`
2. `supabase/migrations/001_v2_multi_tenant.sql`
3. `supabase/migrations/002_v2_realtime_fsrs.sql`
4. `supabase/migrations/003_v2_ai_engine_pgvector.sql`

### 3. Run Web App (Next.js)
```bash
npm install
npm run test:unit
npm run dev
```
Open `http://localhost:3000`.

### 4. Run Python FastAPI AI Engine (Optional)
```bash
cd services/ai-engine
uv sync --dev
uv run pytest -v
uv run python -m evals.run_evals
uv run uvicorn app.main:app --reload --port 8000
```

### 5. Run with Docker Compose
```bash
docker compose --profile ai up --build
```

---

## Interactive Portfolio Demo Mode

Set `DEMO_MODE=true` **only** on a dedicated public demo deployment to unlock 1-click **"Try as Tutor"** and **"Try as Student"** buttons with auto-seeded sample sessions, vocabulary, and grading data. A daily Vercel Cron (`/api/cron/reset-demo`) automatically resets demo records.

---

## License

Released under the [MIT License](./LICENSE).
