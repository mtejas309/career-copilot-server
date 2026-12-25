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
| AI Architecture | Official MCP SDK with in-memory transport |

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
| [mcp](mcp) | MCP server, client, tool registry and specialized agents |
| [prisma/schema.prisma](prisma/schema.prisma) | Ten application tables, including replay protection |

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

## Document retrieval and cited answers

Use a Bearer token on all routes. The frontend has no document screen yet.
The regular chat endpoint is unchanged. The document question endpoint is
stateless and returns citations without storing document passages in chat history.

| Method and path | Request and result |
| --- | --- |
| POST /api/documents | Multipart field document, one PDF, DOCX or UTF-8 TXT up to 5 MB. Returns 202 with document ID. Normalized duplicate content for the same owner returns 409. |
| GET /api/documents | Own metadata including status and chunk counts. |
| GET /api/documents/{id} | Single document status. Unknown or foreign ID returns 404. |
| PUT /api/documents/{id} | Same upload format. Replaces text and invalidates prior chunks immediately. |
| POST /api/documents/{id}/retry | Requeue a failed or ready document. Use after changing embedding models. |
| DELETE /api/documents/{id} | Deletes the owned document and cascades to its chunks. |
| POST /api/documents/search | JSON query, returns matching passages with cosine scores. |
| POST /api/documents/ask | Same query, returns answer and sources. Each source has documentId, name, revision, position and quote. |

Example request for search or ask. Omit optional fields to search all document types.

~~~json
{
  "query": "What SQL topics should I practice?",
  "kind": "txt",
  "topK": 3,
  "hybrid": true
}
~~~

Pass an optional numeric documentId to restrict retrieval. Query length is 1 to
2000 characters. Top K defaults to 5 and allows 1 to 10. Hybrid defaults to
false. It adds a bounded PostgreSQL full-text bonus after cosine filtering.
The score in the response remains the cosine similarity.

### Processing and privacy

Uploads persist extracted text in PostgreSQL, including when no embedding model
is configured. Originals are parsed in memory and discarded. Text must be
nonempty and at most 100000 UTF-16 units. Scanned PDFs need OCR elsewhere.
Use non-sensitive samples for testing. Queued text will go to the configured
embedding provider after setup and restart. Questions also go to the embedding
provider. Retrieved passages go to the configured chat provider, potentially
including fallbacks. Use only approved providers.

Set AI_EMBEDDING_PROVIDER and AI_EMBEDDING_MODEL together as described above.
The worker starts with the API when embeddings are enabled and polls every
15 seconds while idle. Without them, documents remain queued and search/ask
return 503. Answers also need a chat model. A failed job requires a retry.
One worker runs per API process. Default RAG_CHUNK_SIZE is 1200 Unicode code
points (400 to 2400), RAG_CHUNK_OVERLAP is 180 (0 to half the size), and
RAG_MIN_SCORE is 0.35 (0 to 1). Tune these with representative questions.

Run npm test for the isolated pgvector and parser fixtures. Run
npm run test:rag:local against a migrated loopback database for HTTP and
Prisma checks in a rolled-back transaction. The simulated provider failure
deliberately produces one rag.index_failed event.

## MCP tool architecture

The [official MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk) connects
an internal [client](mcp/executor.js) to a [server](mcp/server.js) for each operation.
Both ends live inside Express. No MCP port or standalone public endpoint is exposed.
The API verifies the JWT before creating a session. The server binds the account
to the session and exposes only the requested subset of [read-only tools](mcp/registry.js).

| Tool | Scope and output |
| --- | --- |
| getUserProfile | Coaching and agents. Skills, goal and preferences |
| getResumeAnalysis | Coaching and agents. Latest analysis, excluding file path and raw text |
| getSkillGaps | Coaching. Missing skills from the latest analysis |
| getRoadmapProgress | Coaching and agents. Current plan, completed and pending goals |
| getChatHistorySummary | Coaching and daily planning. Topics and recent questions |
| searchKnowledgeBase | Authenticated POST /api/documents/search only. Ranked document passages |

Ordinary chat has no document search capability. The separate document answer
route retains its isolated retrieval and citation checks. The model can request
at most four tools per chat turn. A failed read returns a safe error to the caller.
Execution logs contain the tool name, outcome and elapsed milliseconds.
The 10-second read timeout (71 seconds for document retrieval) bounds the
wait for results. An in-flight Prisma query may continue after timeout.

Run `node --test test/mcp.test.js` for SDK protocol tests and
`npm run test:rag:local` for six tools against a migrated loopback database
with simulated embeddings. The test transaction rolls back. The isolation and
retry checks intentionally produce some failed tool events.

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
