# MPTeaching

An academic, IELTS Computer-Based Test–style English homework, live teaching, and exam portal built for tutors and 1-on-1 / small-group learners.

Designed with **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, **Supabase (PostgreSQL + Storage)**, and **Google Gemini API**.

---

## Screenshots

| Tutor Student Hub & Analytics | Screen-Share Safe Live Teaching Studio |
| :---: | :---: |
| ![Tutor Hub](docs/screenshots/tutor-hub.png) | ![Live Teaching Studio](docs/screenshots/live-teaching-studio.png) |
| **IELTS Split-Screen Workspace** | **Vocabulary Notebook & Flashcards** |
| ![IELTS Split Screen](docs/screenshots/ielts-split-screen.png) | ![Vocabulary Flashcards](docs/screenshots/vocabulary-flashcards.png) |

---

## Key Features

### Tutor Studio (`/tutor`)
- **AI Document-to-Exam Importer** — Upload `.docx` or `.pdf` exams (plus optional separate Answer Key documents). Gemini parses them into structured, interactive sections with automatic splitting for glued tab-collapsed MCQ options (`A.`/`B.`/`C.`/`D.`).
- **12 Academic English Section Types**:
  - Listening Part 1, Part 2 & Part 3 (direct browser-to-Supabase audio uploads up to 50 MB)
  - Phonetics (preserves `<u>` underlines), Lexico-Grammar, Word Formation, Error Correction (2-column interactive table)
  - Guided Cloze, Open Cloze, Reading Comprehension (IELTS split-screen layout with resizable panes & text highlighting)
  - Sentence Transformation & Key Word Transformation, Paragraph / Essay Writing (with inline tutor annotations & separate scoring)
- **Student-First Dashboard & Hub** — Manage accounts (username + password, no email required), organize classes, track student completion `%` and tutor review progress side by side.
- **Screen-Share Safe Live Teaching Studio** — Neutral view by default with **zero** answer-key or color spoilers when sharing your screen. Confirm each answer with `[✓]` / `[✗]`, add inline corrections directly below wrong items, save words directly with `+ Save to Vocab`, navigate by section tabs, and auto-save continuously (~650 ms debounce). A discreet **`Key Helper: OFF`** toggle stays off unless enabled.
- **Monthly Teaching Log & 1-Click Parent Report** — Track lesson counts and dates per student each month, calculate monthly tuition automatically, and generate a copy-ready summary for Zalo/Messenger in **Vietnamese or English**.
- **Private Tutor Notes & Tuition Tracker** — Tutor-only notes, weekly schedule, and per-lesson tuition rate protected behind server-side role checks and RLS.
- **Listening Audio Timestamps** — Pin exact playback timestamps to any listening question (`Q2 · 1:42`) for 1-click jump during live review and student revision.
- **Progress Trend Chart & Skill Breakdown Analytics** — Overall and **per-category** session-by-session accuracy charts (e.g. Listening Part 1, Word Formation, Reading) with trend deltas, clickable skill filters, and weakest-to-strongest bars.
- **Printable PDF Study & Mistake Sheets** — 1-click clean A4/Letter PDF export combining session mistakes, tutor corrections, and vocabulary notes.
- **Shared Vocabulary Notebook** — Add, edit, link words to sessions, and track mastery alongside each student.

### Student Portal (`/student`)
- **IELTS Split-Screen Workspace** — Resizable reading/passage pane with text highlighting alongside questions, audio playback, word counter, and continuous auto-save.
- **Strict Exam Mode** — Supports full exams or paragraph-writing-only tests with fullscreen lock, countdown timer, copy/paste/right-click blocking, violation logging, and auto-submit on limit exceeded.
- **Instant Privacy Controls** — Toggle **Results: Visible / Hidden** per assignment anytime. When hidden, answer keys, grading maps, and scores are completely stripped server-side.
- **Filtered Review & Cross-Session Mistake Bank** — Section tabs, **`All` / `Wrong Only` / `With Notes`** filters, and a dedicated **Mistake Bank** (`/student/mistakes`) with **Self-Test** and **Review** modes across all released sessions.
- **Vocabulary Notebook & Full Quizlet Study Suite** — Searchable word list with Web Speech pronunciation & bulk import, plus **Flashcards** (keyboard shortcuts, term/meaning flip), **Learn** (adaptive MCQ → written recall), **Write/Spell** (copy-to-learn & hints), **Match** (timed pair game with personal best), and **Test** (configurable MCQ + True/False + Written quiz).
- **Light & Dark Mode** — Zero-FOUC theme toggle persisted in `localStorage`, with automatic white-paper print styling for PDF exports.

---

## Security Architecture

- **Server-Side Data Access Only** — All database queries run exclusively inside Next.js Server Components and API Route Handlers using `SUPABASE_SERVICE_ROLE_KEY`. The key is never sent to the browser.
- **Supabase Row Level Security (RLS)** — Enabled on every table in `supabase/schema.sql` with no public policies, blocking direct anon-key access via PostgREST.
- **Zero-Leak Result Hiding** — When `show_results = false`, student API endpoints strip `correctAnswer`, `expectedErrors`, `sampleAnswer`, `explanation`, `grading`, and scores before leaving the server.
- **Authentication & Protection** — `bcrypt`-hashed passwords, `HttpOnly` HS256 JWT cookies, sliding-window login rate limiting (`429` with `Retry-After`), HTML sanitization (`sanitizeHtml`) for academic inline tags, and security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`).

---

## Tech Stack

- **Framework:** Next.js 16 (App Router, TypeScript, Turbopack)
- **Styling:** Tailwind CSS, Lucide Icons
- **Database & Storage:** Supabase (PostgreSQL + `audio` Storage bucket)
- **AI Parsing:** Google Gemini API (`@google/genai`), `mammoth` for `.docx` HTML extraction
- **Validation & Auth:** `zod`, `bcryptjs`, `jose`

---

## Quick Start

### 1. Create a Supabase Project
1. Create a free project on [Supabase](https://supabase.com) (choose a region near your users).
2. Open **SQL Editor → New query**, paste the entire contents of [`supabase/schema.sql`](supabase/schema.sql), and click **Run**.
3. From **Project Settings → API**, copy your **Project URL** and **`service_role` key**.

### 2. Get a Gemini API Key
1. Visit [Google AI Studio](https://aistudio.google.com/apikey) and create an API key.

### 3. Configure Environment Variables
Copy `.env.example` to `.env.local` and fill in your credentials:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key
GEMINI_API_KEY=your-gemini-api-key
APP_JWT_SECRET=replace-with-a-strong-random-secret-at-least-32-chars
```

Generate a strong `APP_JWT_SECRET`:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 4. Run Locally & Initialize Tutor Account
```bash
npm install
npm run dev
```
Open `http://localhost:3000`. When zero tutors exist, the app automatically prompts you with the **Initial Tutor Setup** screen.

### 5. Run Tests & Build Check
```bash
npx tsx src/lib/__tests__/grading.test.ts
npx tsc --noEmit
npm run build
```

### 6. Deploy on Vercel
Import the repository into [Vercel](https://vercel.com), add the 4 environment variables above, and deploy. Adjust `"regions"` in [`vercel.json`](vercel.json) to match your Supabase database region for the lowest latency (currently `hnd1` for Tokyo / `ap-northeast-1`).

### Optional: Interactive Portfolio Demo Mode
Set `DEMO_MODE=true` **only** on a public demo deployment to unlock 1-click **"Try as Tutor"** and **"Try as Student"** buttons on `/login` with auto-seeded sample data. Leave `DEMO_MODE=false` (or unset) in production.

*(See [`SETUP_GUIDE.md`](SETUP_GUIDE.md) for the Vietnamese step-by-step walkthrough.)*

---

## License

Released under the [MIT License](LICENSE).
