# LexisForge v2.0 — System Architecture

LexisForge is a **polyglot, multi-tenant English assessment, live classroom, and AI learning platform** designed for independent tutors, language academies, and students preparing for IELTS / academic English exams.

---

## 1. High-Level System Architecture

```mermaid
flowchart TD
    Browser["Web Client (Next.js 16 + React 19 + Tailwind)"]
    Parent["Parent Browser (Read-Only Signed JWT)"]

    subgraph Edge["Next.js App Router (Vercel hnd1)"]
        Auth["Auth & Multi-Tenant DAL (JWT + org_id)"]
        API["REST API Routes (/api/tutor, /api/student, /api/live, /api/parent)"]
        Fallback["TypeScript AI & Cache Fallbacks"]
    end

    subgraph Data["Data & Realtime Plane (Supabase PostgreSQL)"]
        PG["PostgreSQL + Row Level Security (org_id)"]
        PGV["pgvector HNSW (768-dim Question Bank)"]
        RT["Supabase Realtime (Broadcast + Presence)"]
        Storage["Supabase Storage (Listening MP3 Audio)"]
    end

    subgraph Cache["Distributed Rate Limit & Cache"]
        Redis["Upstash Redis REST (Sliding Window + Hot State)"]
    end

    subgraph AI["Python FastAPI AI Engine (services/ai-engine)"]
        FastAPI["FastAPI Service (uv + Pydantic v2)"]
        Parser["Exam Parser & Glued-MCQ Normalizer"]
        Grader["4-Criteria IELTS Writing Rubric Grader"]
        Embed["768-dim Embedding & Semantic Dedup"]
        Sync["Audio Transcript Timestamp Aligner"]
    end

    Browser -->|HTTPS| API
    Parent -->|Signed 30d Token| API
    Browser <-->|WebSocket| RT
    API --> Auth
    API --> Redis
    API --> PG
    API --> PGV
    API --> Storage
    API -->|"X-AI-Engine-Secret"| FastAPI
    API -.->|"Graceful Fallback"| Fallback
    FastAPI --> Parser
    FastAPI --> Grader
    FastAPI --> Embed
    FastAPI --> Sync
    FastAPI --> Gemini["Google Gemini API (2.5 Flash + Embedding-001)"]
```

---

## 2. Real-Time Live Classroom & Exam Proctoring Flow

```mermaid
sequenceDiagram
    participant T as Tutor Studio / Proctor
    participant R as Supabase Realtime
    participant A as Next.js API + Redis
    participant S as Student Workspace / Review

    Note over T,S: Mode 1 — Live Co-Review (Screen-Share Safe)
    T->>A: POST /api/live/co-review/:subId (reviewed only)
    T->>R: Broadcast "sync" (section, focusedQ, marks)
    R-->>S: Instant update (<150ms)
    S-->>A: 3.5s fallback poll when offline/no anon key

    Note over T,S: Mode 2 — Live Exam Proctor Dashboard
    S->>A: POST /api/student/submissions/:id/heartbeat (10s)
    T->>A: POST /api/tutor/assignments/:id/proctor (lock / +5m / force_submit)
    T->>R: Broadcast "command"
    R-->>S: Lock overlay / extend timer / force submit
```

---

## 3. Architecture Decision Records (ADRs)

### ADR-01: Multi-Tenant Isolation (App DAL + PostgreSQL RLS)
- **Context:** Multiple teachers and academies must share one SaaS deployment with zero cross-tenant data leakage.
- **Decision:** Every resource table (`classes`, `assignments`, `teaching_sessions`, `vocabulary_items`, `proctor_sessions`, `live_review_states`, `ai_jobs`, `question_bank_items`) carries `org_id`. Authorization is enforced in both the Next.js server layer (`assertOrgAccess` + `org_members` lookup) and PostgreSQL Row Level Security policies (`current_org_id()`).
- **Onboarding:** Teachers self-register isolated workspaces; students join via unambiguous class invite codes (e.g., `LEXIS-7K2P`) or tutor-provisioned accounts.

### ADR-02: Hybrid Realtime (WebSocket Broadcast/Presence + REST Fallback)
- **Context:** Serverless platforms require reliable delivery even if a client is behind a restrictive corporate/school firewall or `NEXT_PUBLIC_SUPABASE_ANON_KEY` is omitted in minimal deployments.
- **Decision:** Primary low-latency sync runs over Supabase Realtime Broadcast/Presence channels (`co-review:<submissionId>`, `proctor:<assignmentId>`), backed by Redis/PostgreSQL state persisted via REST endpoints with automatic polling fallback.

### ADR-03: Polyglot AI Engine (Python FastAPI + Graceful TS Fallback)
- **Context:** AI/NLP workloads (essay rubric grading, `pgvector` embeddings, document parsing, timestamp alignment, and reproducible evaluation suites) benefit strongly from Python (`FastAPI`, `pydantic`, `pytest`), while single-click Vercel deployments should remain frictionless.
- **Decision:** House the AI Engine in `services/ai-engine/` behind `AI_ENGINE_URL` + `X-AI-Engine-Secret`. The Next.js client (`src/lib/ai-engine-client.ts`) automatically falls back to TypeScript implementations when the Python service is not deployed, guaranteeing zero hard outage.

### ADR-04: FSRS-4.5 Spaced Repetition & Snapshotted Flashcard Decks
- **Context:** Binary `Learning / Mastered` checkboxes cannot model memory decay, and filtering a live deck while mutating mastery causes cards to shift and skip mid-round.
- **Decision:** Implement the FSRS-4.5 forgetting curve (`src/lib/fsrs.ts`) with 4 ratings (`Again / Hard / Good / Easy`), dynamic `Due Today` queues, and a **snapshotted session deck** (`flashcardDeckIds`) so every card is reviewed in deterministic order with zero skipping.

---

## 4. Database Migrations

Apply in order inside Supabase Dashboard → SQL Editor:
1. `supabase/schema.sql` — Base tables (`users`, `classes`, `assignments`, `submissions`, `teaching_sessions`, `vocabulary_items`, `student_profiles`, `audio` bucket)
2. `supabase/migrations/001_v2_multi_tenant.sql` — `organizations`, `org_members`, `org_id`, `invite_code`, tenant RLS + backfill
3. `supabase/migrations/002_v2_realtime_fsrs.sql` — FSRS-4.5 columns, `proctor_sessions`, `live_review_states`
4. `supabase/migrations/003_v2_ai_engine_pgvector.sql` — `ai_jobs`, `question_bank_items` (`vector(768)` + HNSW index), `match_question_bank` RPC
