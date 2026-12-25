# AI Career Copilot — Backend Server

A Node.js + Express REST API powering an AI-driven career coaching platform. Features resume analysis, personalized roadmap generation, and a custom tool-assisted AI mentor chat.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js |
| Framework | Express.js |
| Database | PostgreSQL (Neon) |
| ORM | Prisma |
| Authentication | JWT + bcryptjs |
| File Uploads | Multer |
| Resume Parsing | pdf-parse + mammoth |
| AI | Gemini, OpenRouter, Groq, OpenAI and local Ollama |
| AI Architecture | Custom MCP-style tool executor |

---

## Features

- JWT-based authentication (signup, login, protected routes)
- User profile management (skills, goals, education, salary)
- Resume upload (PDF + DOCX), text extraction, AI analysis
- AI-generated weekly learning roadmap with goal tracking
- custom tool-assisted AI career mentor chat (context-aware, tool-calling)
- Super admin panel (user management, stats, role control)

---

## Project structure

| Location | Responsibility |
| --- | --- |
| [src/index.js](src/index.js), [src/config.js](src/config.js) | Build the Express app and validate startup settings |
| [src/middleware](src/middleware) | Request IDs, JSON logging, authentication, rate limits, CORS and safe errors |
| [src/routes](src/routes), [src/controllers](src/controllers) | Match endpoints, validate HTTP input and return JSON |
| [src/services](src/services) | Authentication, document processing, chat and roadmap workflows |
| [src/repositories](src/repositories) | Prisma queries for API routes and transactional chat writes |
| [src/lib](src/lib) | Prisma client, AI routing, credential envelopes, HTTP and validation helpers |
| [mcp](mcp) | Custom tool executor and specialized agents |
| [prisma/schema.prisma](prisma/schema.prisma) | Eight application tables, including replay protection |

Follow a complete login or coaching request in [the application walkthrough](BACKEND_NOTES.md).

## API reference

With the server running, open [GET /openapi.json](http://localhost:3000/openapi.json)
or load it in a local OpenAPI viewer. The [specification](src/openapi.js)
follows the configured auth mode. Keep real credentials and tokens out of external viewers.
All API paths remain under /api. Successful responses retain their original JSON shapes.
Failures have an error string. Use the X-Request-Id response header to find a request
in the structured server logs. GET /health checks the process only.

## AI configuration

All AI settings are server-side. Restart Node after changes. Leave credentials and local model names unset to keep inference disabled. The authenticated GET /api/agents/providers reports configuration only. Run `npm run ai:check` to check model catalogs for configured providers. This issues GET requests with no prompts. A listed model still needs a real inference test for permissions, quota and tool support.

| Variable | Behavior |
| --- | --- |
| AI_PROVIDERS | Ordered comma-separated chat allowlist. Defaults to gemini,openrouter,groq,ollama. An empty string disables chat and structured generation. |
| GEMINI_API_KEY, OPENROUTER_API_KEY, GROQ_API_KEY, OPENAI_API_KEY | Private credentials for the matching hosted provider. OpenAI chat also needs openai in the allowlist. |
| GEMINI_CHAT_MODEL, OPENROUTER_CHAT_MODEL, GROQ_CHAT_MODEL, OPENAI_CHAT_MODEL | Optional model overrides. Check [defaults](src/ai/providers.js) against the models available to your account. |
| OLLAMA_CHAT_MODEL | Exact installed model tag for the loopback Ollama server on port 11434. Choose a tool-capable model for chat. |
| AI_EMBEDDING_PROVIDER, AI_EMBEDDING_MODEL | Set together. Supported choices are gemini, openrouter, openai and ollama. No automatic switching between embedding spaces. |
| AI_TIMEOUT_MS | Per-attempt timeout, 100 to 120000 ms. Default 15000. Shared upstream request budget of 70 seconds per operation. |
| AI_RETRIES | Additional attempts per request, 0 to 3. Default 1. Backoff starts at 250 ms and doubles. |
| AI_CONTEXT_CHARS | Chat history character budget, 10000 to 100000. Default 32000, up to 20 messages including the latest question. |

To use only local models, install the desired models separately, set AI_PROVIDERS to ollama and set OLLAMA_CHAT_MODEL to the installed chat tag. Leave embedding settings unset until needed. No model downloads occur during installation.

Hosted providers can charge for requests, including retries. Configure only providers approved to receive the data. A retryable error before tool use can send the original prompt, including resume text or conversation, to the next configured provider. To prevent cross-provider fallback, specify one provider. Token and timing logs go to stdout. Missing usage counts are null.

Reference documentation for the shared HTTP protocol:
[Gemini](https://ai.google.dev/gemini-api/docs/openai),
[OpenRouter](https://openrouter.ai/docs/api/reference/overview),
[Groq](https://console.groq.com/docs/openai),
[OpenAI](https://platform.openai.com/docs/api-reference/embeddings/create) and
[Ollama](https://docs.ollama.com/api/openai-compatibility).

## Custom tool architecture

The model can request tools. A custom in-process executor supplies user-scoped results. Standard MCP transport is planned for a later phase.

```
User message
     ↓
The configured model decides required tools
     ↓
MCP executor runs tools
     ↓
getUserProfile()        → skills, career goal
getResumeAnalysis()     → strengths, skill gaps
getRoadmapProgress()    → completed %, pending goals
getChatHistorySummary() → recent topics, questions
     ↓
The configured model generates personalized response
```

---

## Getting Started

### 1. Clone and install

```bash
git clone https://github.com/mtejas309/career-copilot-server.git
cd career-copilot-server
npm install
```

### 2. Set up environment variables

Create a `.env` file:

```env
DATABASE_URL="postgresql://user:password@host/dbname?sslmode=require"
JWT_SECRET=""
GEMINI_API_KEY=""
PORT=3000
```

- **DATABASE_URL** — Get from [neon.tech](https://neon.tech) (free PostgreSQL)
- **JWT_SECRET** — Generate with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
- **GEMINI_API_KEY** — Get from [aistudio.google.com](https://aistudio.google.com)

Use a JWT secret of at least 32 bytes. Production requires explicit CORS_ORIGINS
and a trusted TLS terminator for authentication. See [the rollout guide](BACKEND_NOTES.md#activation-and-rollback)
for encrypted signup and login. The standard launcher reads .env. Use npm run start:local
with a separate .env.local for loopback PostgreSQL.

### 3. Run database migrations

```bash
npx prisma migrate status
npx prisma migrate deploy
npm run db:generate
```

### 4. Start the server

```bash
# Development (auto-restart)
npm run dev

# Production
npm start
```

Server runs at `http://localhost:3000`

---

## Make Yourself Admin

After signing up, run this SQL in your Neon dashboard:

```sql
UPDATE users SET role = 'admin' WHERE email = 'your@email.com';
```

---

## Environment Variables

| Variable | Description |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Secret key for signing JWTs |
| `GEMINI_API_KEY` | Google Gemini API key |
| `PORT` | Server port (default 3000) |

---

## Scripts

| Script | Description |
|---|---|
| `npm test` | Run the regression suite |
| `npm run dev` | Start with auto-reload |
| `npm start` | Start production server |
| `npm run db:migrate` | Run Prisma migrations |
| `npm run db:generate` | Regenerate Prisma client |

---

## License

MIT
