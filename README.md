# AccessEd

AccessEd is an academic ERP and accessible publishing platform built for Indian higher-education institutions. Faculty upload a lecture file once (PDF, scanned textbook page, DOCX, plain text, or recorded audio/video). The backend parses the source into a page-linked canonical lesson graph and generates regional-language adaptations, simplified study notes, spatial diagram walkthroughs, Grade 1 ASCII Braille (`.brf`), and offline study packs for enrolled students.

## How the Platform Works

### Ingestion and Canonical Lesson Graph

Uploading course material triggers a PostgreSQL-backed conversion job managed by `server/services/conversionWorker.ts`. Instead of running separate AI calls for every student, the worker extracts the document once into a structured `CanonicalLessonGraph` (`shared/lessonContract.ts`) containing page-indexed paragraphs, diagram descriptions, timestamped captions, and locked English syllabus terms.

Text-based PDFs and DOCX files parse locally via `pdf-parse` and `mammoth`. Scanned PDFs with fewer than 50 extracted characters, textbook images, and lecture audio or video files route directly to `gemini-3.1-flash-lite` for multimodal OCR, captioning, and step-by-step spatial diagram narration. The worker enforces bounded concurrency, retries transient failures up to three times, and recovers interrupted `in_progress` jobs on server restart.

### Faculty Fidelity Gate

New uploads remain hidden from students until faculty review the generated output. After translating a chapter, an automated audit checks the adapted text against the source for altered numbers, dropped syllabus terms, or unsupported claims.

In `/teacher/conversions`, faculty inspect flagged passages side by side with the original source, edit or accept individual flags, and approve publication. Approving a lesson releases it to enrolled students and generates Grade 1 40-cell `.brf` Braille and audio scripts directly from the verified text.

### Student Reading and Exam Preparation

Students configure reading preferences before signing in at `/pre-login-accessibility` or later in `/profile` without selecting a disability category. Available controls include six starter presets, root font scaling from 75% to 300%, adjustable line spacing, dyslexia-friendly typography, four contrast themes (including Yellow-on-Black AAA), and push-to-talk voice navigation (`Alt+M`, which cancels speech synthesis and pauses media playback before opening the microphone).

Inside a published chapter, the reader renders standard Hindi, Marathi, Tamil, or Bengali prose while keeping locked English exam terms paired inline in parentheses. Clicking any highlighted term opens its definition and pronunciation guide. Students can switch between Side-by-Side, Regional Only, Inline Terms, and Simplified Notes layouts, download `.brf` files for embossers, or cache the chapter into IndexedDB (`client/src/lib/offline-store.ts`) for offline study.

The Active-Recall Exam Coach lets students answer chapter prompts by voice or text in their comfort language. It grades conceptual accuracy separately from English exam readiness and returns a source-cited formal English model answer.

### Institutional Telemetry

Administrators and faculty monitor live database metrics at `/admin/analytics` (`GET /api/pilot/metrics`), including published lessons, approved language packs, fidelity flags caught and resolved, average faculty review duration, estimated unit cost per chapter, and Exam Coach score distributions.

## Stack and Provider Routing

| Layer | Technologies |
| :--- | :--- |
| Frontend | React 18, Vite, Tailwind CSS, Radix UI, TanStack Query, Wouter, IndexedDB |
| Backend | Node.js, Express, Drizzle ORM, Neon PostgreSQL, Multer, `pdf-parse`, `pdf-lib`, `mammoth` |
| Storage | Azure Blob Storage with local disk fallback (`uploads/`) |
| AI and Speech | Google Gemini (`gemini-3.1-flash-lite`, fallback `gemini-flash-lite-latest`), Kokoro-82M ONNX TTS |
| Optional Adapters | Sarvam AI (`sarvam-m`, `bulbul:v2` TTS), MeitY Bhashini ULCA (NMT and TTS), OpenAI-compatible endpoints (Groq, Hugging Face, Together, vLLM, Ollama) |

Provider selection lives in `server/services/aiRouter.ts` and can be overridden per pipeline stage through environment variables. Setting `AI_LIVE_MODE=false` switches the router to a deterministic offline stub mode.

## Local Development

```bash
npm install
cp .env.example .env
```

Set `DATABASE_URL` and `GEMINI_API_KEY` in `.env`. See `.env.example` for optional Azure Blob, Sarvam, Bhashini, and open-weight model variables.

Push the database schema:

```bash
npm run db:push
```

To seed sample courses (`MED101` Human Physiology and `CS301` through `CS304`):

```bash
npx tsx script/refresh_demo_data.ts
```

Start the development server on `http://127.0.0.1:54321`:

```bash
npm run dev
```

Build and run in production mode:

```bash
npm run check
npm run build
npm run start
```

### Seeded Demo Accounts

All seeded accounts use the password `password123`.

| Role | Email | Primary Views |
| :--- | :--- | :--- |
| Student | `maya.sharma@university.edu` | `/student/courses`, `/student/content/ci_med1`, `/student/assessments` |
| Faculty | `anand.rao@university.edu` | `/teacher/dashboard`, `/teacher/conversions` |
| Admin | `priya.patel@university.edu` | `/admin/dashboard`, `/admin/analytics` |
