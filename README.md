# AccessEd

Live App: https://accessed-ed.fly.dev  
Source Code: https://github.com/rameshtavishwakarma97-design/Accessible-Education  
Pitch Deck (PPTX): [View / Download AccessEd-GHCI27-Team-Shreeshta.pptx](./AccessEd-GHCI27-Team-Shreeshta.pptx)  
Demo Video (MP4): [Watch / Download accessed-demo-final.mp4](./accessed-demo-final.mp4) (`3m 49s` walkthrough with voiceover and captions)

Built by Team Shreeshta (Rameshta Vishwakarma and Nain Shree)

---

## Solution Overview

AccessEd converts one faculty upload into seven verified, exam-safe formats for an entire classroom.

Millions of students in India complete school in Hindi, Marathi, Tamil, or Bengali before entering English-medium universities. Standard lecture PDFs arrive in dense English with static diagrams, small fixed fonts, and no audio or Braille alternatives. Asking students to copy pages into generic consumer chatbots creates three structural failures:

| Classroom Reality | Generic AI Chatbots (Per Student) | AccessEd (Once Per Class) |
| :--- | :--- | :--- |
| Technical exam terms | Translates or renames syllabus terms unpredictably | Locks key English terms inline with clickable bilingual definitions |
| Numbers and formulas | Can silently shift digits like `0.1s` to `0.5s` with no audit | Automated fidelity audit highlights mismatches beside the original page |
| Textbook figures and charts | Skips diagrams or guesses unlabeled visual layouts | Generates step-by-step spatial diagram walkthroughs |
| Print and hostel access | Text chat only; breaks offline without Wi-Fi | Builds read-aloud `.wav`, `40-cell .brf` Braille, high-contrast PDF, and IndexedDB offline packs |
| Cost at 100-student scale | Paid repeatedly by every student for every chapter | Converted once (`~$0.04` per chapter in sample metrics) and shared across the cohort |

Faculty spend under a minute verifying flagged differences (`48s` average in demo metrics) instead of re-reading 40 pages. Students study in their strongest language while staying aligned to English university exams.

---

## Key Features Across Portals

```mermaid
flowchart LR
    U["Teacher Uploads Once (PDF / Scan / DOCX / Audio / Video)"] --> G["Canonical Lesson Graph"]
    G --> A["Automated Accuracy Check"]
    A --> R["Teacher Side-by-Side Review (Clears Mismatches)"]
    R -->|"Approve & Publish"| O["Student Study Packs Released"]
    O --> L1["Regional Bilingual Notes (HI / MR / TA / BN / EN)"]
    O --> L2["Simplified Notes & Transcript"]
    O --> L3["Read-Aloud WAV & Spoken Diagrams"]
    O --> L4["40-Cell Braille (.brf) & High-Contrast PDF"]
    O --> L5["IndexedDB Offline Pack + Alt+M Voice Control"]
```

- **Pre-login accessibility freedom:** Anyone can adjust contrast (`Yellow on Black AAA` included), text size up to `300%`, dyslexia-friendly spacing, captions, and preferred languages at `/pre-login-accessibility` without submitting disability paperwork. Multiple visual, auditory, reading, and keyboard supports combine on a single profile.
- **Bilingual reader with locked exam vocabulary:** Students read Hindi, Marathi, Tamil, or Bengali explanations next to the original English text, or switch directly to Simplified Notes and Transcripts. Exam terms stay anchored in English with click-to-hear pronunciations.
- **Hands-free navigation and campus workflows:** Pressing `Alt+M` pauses active media playback before listening for voice commands (`open courses`, `switch to Hindi`, `yellow contrast`). Screen-reader-ready announcements, voice-dictated direct messages, and quizzes with automatic `2.0x` extended timing follow the same controls.
- **Active-recall Exam Coach:** Students answer chapter prompts by voice or text in their comfort language. Exam Coach grades conceptual accuracy separately from English phrasing and links back to the exact lesson page in a formal English model answer.
- **Self-serve academic administration:** Administrators build school, department, program, year, and division trees directly in the browser, bulk-enroll cohorts across Core, Elective, and Waitlist tabs, and monitor live database metrics (`/admin/analytics`).

Sample courses (`MED101` Human Physiology and `CS301` through `CS304`) are seeded for immediate evaluation. The pipeline itself accepts any college or school subject across engineering, law, commerce, sciences, medicine, and humanities.

---

## System Architecture and Technology Stack

AccessEd ships as a unified container on Fly.io (`fly.toml` and `Dockerfile`), running an Express 5 API server, Drizzle PostgreSQL storage, background conversion workers, and the built React client under one TLS endpoint.

```mermaid
flowchart TB
    Client["React 18 + Vite Client (Tailwind CSS / Radix UI / Wouter)"] <-->|"JSON + Bearer JWT"| API["Express 5 Server & Auth Layer"]
    Client <-->|"Zero-Signal Study"| IDB["Browser IndexedDB Offline Store"]
    API <-->|"Drizzle ORM (WebSockets / Pool)"| PG[("PostgreSQL (Neon)")]
    API -->|"Enqueues Jobs"| Worker["Conversion Worker (Max 2 Concurrent, 3 Retries)"]
    Worker <-->|"Raw Uploads & Converted Media"| Blob["Azure Blob Storage / Local uploads/"]
    Worker --> Router["Stage-Routed AI Router (server/services/aiRouter.ts)"]
    Router --> Gemini["Gemini 3.1 Flash-Lite (Vision OCR, Captions, Audit, Coach)"]
    Router --> Kokoro["Kokoro-82M ONNX in Node worker_threads"]
    Router -.->|"Optional Adapters"| Indic["Sarvam AI / MeitY Bhashini ULCA / OpenAI-Compatible"]
```

| Layer | Technologies | Architectural Role |
| :--- | :--- | :--- |
| Frontend UI | React 18, Vite 7, Tailwind CSS, Radix UI, Wouter, TanStack Query, Recharts | Student, faculty, and admin workspaces with cached state and interactive charts |
| Offline Persistence | Browser IndexedDB (`offline-store.ts`) | Stores chapter prose, translations, notes, and audio for zero-connectivity study |
| Backend Runtime | Node.js (>=20), Express 5, Multer, Swagger UI (`/api/docs`) | Multipart file ingestion up to `50 MB`, RBAC API routes, interactive OpenAPI docs |
| Database | PostgreSQL (`@neondatabase/serverless` and `pg`) with Drizzle ORM | Stores institute hierarchy, users, `CanonicalLessonGraph`, jobs, messages, and telemetry |
| File & Media Storage | Azure Blob Storage (`@azure/storage-blob`) with disk fallback | Separates converted `.brf`, `.pdf`, and `.wav` assets from stateless web instances |
| Hosting | Fly.io (`fly.toml`, `Dockerfile`) | Global edge TLS termination, auto-start/stop Machines, `/api/health` checks |

---

## GenAI Models and Components Used

All AI operations pass through `server/services/aiRouter.ts`, where each pipeline stage (`ingestion`, `adaptation`, `fidelity`, `coach`, `tts`, `stt`) maps independently via environment variables.

| Stage | Primary Model / Engine | Responsibility |
| :--- | :--- | :--- |
| Multimodal Ingestion | Google Gemini (`gemini-3.1-flash-lite`, fallback `gemini-flash-lite-latest`) | Vision OCR on scanned PDFs/images, lecture audio/video transcription, step-by-step diagram narration |
| Language Adaptation | Google Gemini (or Sarvam `sarvam-m` / Bhashini ULCA / vLLM) | Translates chapters into HI, MR, TA, or BN while preserving locked English terminology |
| Fidelity Auditing | Cross-check prompt pass over `CanonicalLessonGraph` | Flags numerical mutations, dropped exam keywords, and unsupported claims before publication |
| Exam Coach Grading | Dual-axis scoring prompt | Separates subject understanding from English grammar and returns a page-cited model answer |
| Read-Aloud Synthesis | Kokoro-82M (`onnx-community/Kokoro-82M-v1.0-ONNX` via `kokoro-js`) | Runs quantized `q8` CPU inference in a dedicated Node `worker_threads` worker with `textHash` `.wav` caching |
| Sovereign / Open Weights | Sarvam AI (`bulbul:v2`), MeitY Bhashini, Groq/Together/vLLM/Ollama | Drop-in adapters via `AI_*_PROVIDER`; `AI_LIVE_MODE=false` activates offline deterministic stubs |

---

## Data Sources and Processing Approach

```mermaid
flowchart TD
    In["Uploaded Material (<= 50 MB)"] --> Kind{"File Type Check"}
    Kind -->|"Digital PDF / DOCX / TXT"| Local["Local Extract: pdf-parse & mammoth (Preserves Page Numbers)"]
    Local -->|"< 50 Selectable Chars"| Scan["Classified as Scanned Image PDF"]
    Scan --> Vision["Gemini Multimodal Vision OCR"]
    Kind -->|"Image / Audio / Video"| Vision
    Local -->|">= 50 Chars"| Graph["Structured CanonicalLessonGraph"]
    Vision --> Graph
    Graph --> Queue["PostgreSQL conversion_jobs Queue (Recoverable Across Restarts)"]
    Queue --> Gate{"Teacher Fidelity Review"}
    Gate -->|"Flagged Line Edited or Cleared"| Pub["Publish Lesson + Generate .brf Braille, PDF & Cached WAV"]
```

1. **Multi-format input:** Faculty upload digital PDFs, scanned textbooks, `.docx` files, plain text/Markdown, images (`.png`, `.jpg`, `.webp`), or audio/video lectures (`.mp3`, `.wav`, `.m4a`, `.mp4`, `.webm`) up to `50 MB`.
2. **Page-linked extraction:** Digital files parse locally first so page citations match printed textbooks. Scanned pages under 50 characters route directly to Gemini vision OCR without user intervention.
3. **Single canonical source:** All outputs (four Indian languages, simplified text, transcripts, high-contrast `pdf-lib` exports, Grade 1 `.brf` Braille, and cached audio) derive from one `CanonicalLessonGraph` (`shared/lessonContract.ts`).
4. **Recoverable job worker:** Uploads enqueue inside PostgreSQL (`conversionWorker.ts`, bounded at two concurrent jobs with three automatic retries). If a Machine restarts mid-job, pending `in_progress` items resume cleanly on startup.
5. **Ready-to-explore dataset:** `server/seed.ts` populates realistic courses (`MED101`, `CS301`–`CS304`), student accessibility profiles, fidelity review flags, and pilot metrics on startup.

---

## Security, Privacy, and Responsible AI

- **Dignity-first preferences without health disclosures:** Students tune contrast, fonts, captions, languages, and voice navigation freely without submitting disability certificates or selecting diagnostic labels. Teachers see aggregate classroom accommodation needs (such as `2.0x` extended timing or caption needs) without access to medical histories.
- **Human verification before publication:** AI drafts never auto-publish to enrolled students. Automated checks flag altered numbers or missing terms side by side against the source, holding Braille and student study packs behind an explicit teacher approval action.
- **Locked exam terminology and dual scoring:** Academic terms stay in canonical English so translated study guides align with university question papers. Exam Coach avoids penalizing conceptual mastery for English fluency and anchors every model answer to exact source pages.
- **Application and transport security:** User passwords hash with `bcryptjs` (cost 10), sessions authenticate with signed 7-day JWT Bearer tokens (`SESSION_SECRET`), and routes enforce `requireAuth` and role checks (`requireRole`). Responses strip `passwordHash`, quiz endpoints strip `correctAnswers` before grading, and download routes sanitize file paths with strict allowlist patterns (`^[a-zA-Z0-9_-]{1,80}$`) and `path.resolve` prefix checks.

---

## Scalability and Real-World Economics

AccessEd is structured so deployment cost scales with **courses published** rather than **total enrolled students**:

1. **Shared per-chapter conversion economics:** One verified chapter conversion serves 60, 200, or 2,000 enrolled students without repeating multimodal LLM calls. Sample database telemetry measures conversion inference around `$0.04` per chapter once cached.
2. **Thread-isolated speech and deduplicated storage:** Running Kokoro-82M inside `worker_threads` with content-hash `.wav` caching keeps API latency fast during spikes, while Azure Blob Storage detaches converted files from container disks so Fly Machines can scale out cleanly.
3. **Host and vendor flexibility for public institutions:** Colleges with data residency mandates can route translation and speech to India's MeitY Bhashini ULCA APIs, Sarvam AI, or self-hosted vLLM/Ollama instances via configuration alone.

---

## Local Development and Fly.io Deployment

Copy environment variables, connect PostgreSQL, and start locally:

```bash
npm install
cp .env.example .env
npm run db:push
npm run dev
```

Production build check and Fly.io deployment (`fly.toml` and `Dockerfile`):

```bash
npm run check
npm run build
fly launch --no-deploy --org personal
fly secrets import < .env
fly deploy --ha=false
```

| Role | Seeded Demo Email | Password |
| :--- | :--- | :--- |
| Student | `maya.sharma@university.edu` | `password123` |
| Faculty | `anand.rao@university.edu` | `password123` |
| Admin | `priya.patel@university.edu` | `password123` |
