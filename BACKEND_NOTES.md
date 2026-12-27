# Roleward | Application walkthrough for interviews

**How to use these notes** — Start with the one-minute answer. Draw the architecture from memory. Then walk through one user's journey. Use the technical reference below when the interviewer asks for implementation details.

## Tell me about your project

> Roleward helps a job seeker decide what to learn next. Imagine someone who knows React and wants to become a full-stack developer. They can save that goal, upload a resume, generate a weekly learning plan and track completed tasks. When they ask the coach what to study tonight, the coach can look up the tasks they still have open.
>
> I built the application with React, an Express API and PostgreSQL through Prisma. The backend owns user identity, permissions and saved progress. The AI provider handles tasks like analyzing resume text and drafting a plan. One design decision was to keep progress tracking independent of the model. If the provider goes down, the user can still open an existing plan and complete a task.

**If asked what you verified personally**, distinguish the implemented workflow from the test evidence. The browser tests covered signup, login and session restoration using local PostgreSQL. The Neon follow-up verified encrypted request handling and account presence. Successful live AI responses and real document parsing still need verification.

## What I would draw on a whiteboard

~~~text
Browser
  React pages + AuthContext + Axios
         |
         | HTTP requests for JSON or multipart file uploads
         v
One Node.js / Express application
  Request ID, CORS, limits, authentication, routes
  Controllers -> services -> repositories
         |
         +-- Prisma --------------------------> PostgreSQL on Neon
         |                                      accounts, profiles, resume text,
         |                                      analysis, plans, goals, chat, replay IDs
         +-- Multer and document parsers -----> PostgreSQL, private R2 or local development storage
         |
         +-- AI functions and agents -> model router -> configured providers
         |       |
         |       +-- requested tool --> user-scoped Prisma read --> tool result
         |
         +-- embedding request -> one pinned embedding provider and model
~~~

This is a **single backend application**. HTTP handlers validate inputs. Services coordinate AI calls and business rules. Repositories own the database queries for the seven route modules. These functions share one Node process. The browser calls the API. Only the backend accesses PostgreSQL and the AI provider credentials. The provider can request a tool, but the application executes it.

PostgreSQL backups include extracted text, analysis and any originals stored in private_files. Originals tagged local or R2 still require their original storage. FILE_STORAGE=postgres selects database storage for new uploads. With the setting blank, production requires R2.

## Walk through one user's journey

The following is an illustrative scenario. The example goals and numbers explain the code paths.

### 1. A React developer creates an account

The user enters a name, email and password. The browser fetches the server's public key, encrypts the form with a fresh AES key and wraps that key with RSA. Express decrypts the request, checks its timestamp and reserves its unique request ID in PostgreSQL. Reusing the same encrypted request fails before account creation.

At signup, bcrypt generates a random salt and hashes the password at cost 12. Prisma stores the resulting string in `users.password_hash`. The salt and cost are part of that string. When the user returns, bcrypt reads both from the saved hash to check the submitted password.

**How I explain the difference** — "The server has to recover the submitted password from the encrypted request to check it. It never needs to recover a password from the database. After login, it issues a signed token so the user can make further requests without resending the password."

React holds the access token in memory for up to 15 minutes. A rotating HttpOnly cookie restores the session after reload. Logout removes the server session, invalidating further requests even with a copied bearer.

### 2. The user sets a full-stack career goal

From the Profile page, the user enters React as a skill, full-stack development as a goal and two hours of daily study time. Axios sends `PUT /api/profile`. Express verifies the JWT and passes the authenticated user ID to the [profile handler](src/routes/profile.js).

The first save creates a profile. A later save updates it. A unique user ID in the profile table and Prisma's upsert keep one profile per account. This saved profile becomes input to roadmap generation. Updating the profile does not automatically regenerate an existing plan.

### 3. The user uploads a resume

The [upload route](src/routes/resume.js) and [resume service](src/services/resume.js) accept one PDF or DOCX up to 10 MB, check its signature and extract text. The backend sends extracted text to a configured model for analysis. A successful analysis can include strengths, missing skills and recommendations.

**What if the provider is unavailable?** A valid upload can still return 201 with `aiUnavailable: true`. The backend retains the file and extracted text. The user can retry analysis without uploading again. A document the server cannot read is rejected instead. The normal response omits the raw text and file path.

### 4. The user generates a roadmap and checks off a goal

The [roadmap service](src/services/roadmap.js) reads the profile and latest resume in parallel. A saved profile is required. If it is missing, the API returns HTTP 400 with "Complete your profile first" and the roadmap page links to Profile. If resume analysis is missing, the handler supplies an empty analysis object. The model proposes a plan. Prisma saves the roadmap, weeks and individual goals in one nested write. Generating again creates another plan. The read endpoint selects the latest one.

Suppose the first goal is "Build an Express endpoint." Checking it sends `PATCH /api/roadmap/goals/:id` with `{"completed":true}`. Three design decisions are visible in this one click.

- **Ownership** — The query follows goal → week → roadmap → authenticated owner. Another user's goal returns 404.
- **Safe retries** — The handler changes the completion timestamp only when the status changes. Repeating the same request leaves the timestamp intact. This is idempotency.
- **Cost and reliability** — The update runs entirely in PostgreSQL. Checking a box requires no AI call.

### 5. The user asks "I have two hours tonight. What should I work on?"

This is the best feature to explain how the application connects AI to real user data.

1. The [chat handler](src/routes/chat.js) validates the message. The [chat service](src/services/chat.js) normally loads four prior messages for this user. English recall cues such as "earlier" or "recap" allow up to 19. The router adds the full new question and drops older messages as needed for its character budget.
2. Each authenticated provider attempt reserves one daily allowance unit. The server treats retrieved text as untrusted and checks tool ownership. The [model router](src/lib/modelRouter.js) sends the conversation and available tool descriptions to a configured provider. The model can request a progress lookup.
3. The server supplies the authenticated user ID when calling the [tool executor](mcp/executor.js). The [progress tool](mcp/tools/getRoadmapProgress.js) reads the latest plan and computes progress. If three of eight goals are complete, it reports 38% after rounding and identifies the first week with unfinished goals.
4. The model can use those pending goals to suggest a study session. The application calculates the percentage. The model writes the advice.
5. After a valid reply arrives, Prisma saves the question and reply together in a transaction. A provider failure returns 503 and leaves no unanswered question in saved history. The database transaction starts after the external call, so it does not stay open while waiting for the model.

**Where the AI features differ** — Chat lets a model request tools. Job readiness, career paths, daily planning and mock interviews assemble their own context and use the same provider router. The daily planning screen saves schedules and progress. Mock interview users choose whether to retain summaries. The AI Workflows screen coordinates agents and stores checkpoints. AI Mentor can answer questions from indexed documents.

## Tell me about a bug you investigated

> After enabling encrypted login, an existing account could no longer sign in. The browser was sending encrypted fields and the public-key endpoint worked. I checked whether the API was connected to the database containing that account. The local database had the new replay table, but the account existed only in Neon. I applied the additive migration to Neon and pointed the local API back to it. I verified that a new encrypted request reached Neon and that replaying it was rejected. A successful login with the account owner's password was still for the owner to confirm.

**Lesson** — Trace the request across the browser, API configuration and database. A successful key fetch only confirms that the server can publish a key.

## Interview follow-up questions

| Question | Answer using this application |
| --- | --- |
| Why PostgreSQL? | A user owns plans, each plan contains weeks and each week contains goals. Relations let the API check ownership across those records. Transactions keep chat turns together. |
| Why store resume analysis as JSON but goals as rows? | Analysis is usually returned as a report. Goals have individual IDs, completion states and timestamps that change independently. |
| Why a database table for replay IDs? | Two API processes can receive the same request simultaneously. A shared unique key allows only one insert to succeed. |
| How do you limit model costs? | Chat bounds initial history and routes apply rate limits. Tool loops still need explicit limits and the system has no measured cost savings yet. |
| What would you improve first? | Check actual hosted query plans before assuming a synthetic benchmark generalizes. |
| What security risks remain? | Injected scripts could still send authenticated requests. The credential envelope only covers signup and login. HTTPS is still needed for tokens, responses and other requests. |

## How I would explain the Phase 2 architecture

> Originally a login route validated the form, queried PostgreSQL, compared a password and signed a token. Changing how we look up users meant editing an HTTP handler. I split those responsibilities so I can change the query while keeping the browser contract stable.

### Trace a login through the code

| Step | Responsibility | What to open |
| --- | --- | --- |
| 1. Accept the request | Assign a request ID, check CORS and rate limits, parse at most 24 KB and verify the credential envelope. | [Express entry point](src/index.js) |
| 2. Check the fields | The controller validates the email and password and passes ordinary values to the service. | [Auth controller](src/controllers/auth.js) |
| 3. Authenticate | The service requests a user by email, checks bcrypt and issues the signed session. | [Auth service](src/services/auth.js) |
| 4. Access data | Prisma executes the query. Only the service sees the stored hash during login. The API returns selected account fields. | [User repository](src/repositories/users.js) |
| 5. Respond | The shared action helper preserves the existing JSON body. Expected failures use a status and safe message. Express 5 forwards rejected promises to the final error handler. | [HTTP helpers](src/lib/http.js) and [error mapping](src/middleware/security.js) |
| 6. Troubleshoot | Match the X-Request-Id response header to the JSON log. Read status, route template and duration without copying a password, token or entire request. | [Request logging](src/middleware/requestLog.js) |

**Why are some handlers still in the router?** A profile read only passes an authenticated ID to a repository. A separate service would merely forward the call. Roadmap generation has multiple steps and failure cases, so the service earns its place. This is separation of concerns applied according to actual complexity.

**Why keep the existing URLs and JSON shapes?** React reads the token directly from the response, expects arrays for history and can receive null for an empty profile. Adding a wrapper would break those callers. A request ID travels in a header. No breaking contract justified a new URL version.

**How do you find a failure?** Suppose a user reports that saving a profile failed. Ask for the request ID and time. A 400 may mean a field was invalid. A 503 can indicate database availability. An unexpected error returns a generic 500. The status log narrows the search but does not include stack traces or the original payload.

**API reference** - Open [the running OpenAPI 3.0.3 document](http://localhost:3000/openapi.json). It describes 36 operations and selects the credential schema for the configured rollout mode. Use an OpenAPI viewer locally. Only the JSON document is served. The schemas for model-generated agent replies remain flexible.

## How I would explain Phase 4 in an interview

> The original daily planner called Gemini directly. That meant adding a backup provider to chat still left daily planning dependent on one vendor. I moved provider selection, credentials, timeouts and retries into a shared adapter. Each feature prepares its own data and validates the result before returning it to React.

### Follow a daily-plan request

1. React lists saved plans at GET /api/career/plans. Generating a plan calls POST /api/career/plans with the browser's calendar day. The [career router](src/routes/career.js) authenticates the JWT and looks up the account and day before generating. The legacy GET /api/agents/daily-plan still generates a transient plan.
2. The [planner](mcp/agents/dailyStudyPlanAgent.js) reads profile, progress and recent chat topics in parallel. A [prompt builder](src/ai/prompts.js) describes the study blocks the screen needs.
3. The [router](src/lib/modelRouter.js) selects the first configured chat provider. The [adapter](src/ai/providers.js) translates the task into an HTTP request. The five services share a compatible protocol, so they can reuse transport code with separate model, endpoint and credential settings.
4. Suppose the first provider returns 429 twice. With the defaults the server waits 250 ms before the retry, then tries the next eligible provider. Network failures, timeouts, HTTP 408 and selected 5xx responses also qualify. A bad credential stops the request. An invalid model answer fails validation. Neither triggers an automatic transfer to another provider.
5. The [structured result parser](src/ai/structured.js) checks nested fields such as block type, topic and study hours. Valid JSON alone cannot guarantee a useful study plan. These checks establish shape and ranges, not factual accuracy. The career endpoint stores the validated schedule under a unique account and day key. The original agent endpoint still returns a preview.
6. Each HTTP attempt emits an ai.request log with provider name, operation, attempt, latency and available token counts. A successful transport log means an upstream response arrived. Validation can still fail afterward. No prompt, answer, tool arguments or key is included.

**What is different about chat?** The model can request up to four tool calls. Only declared tools run and the server supplies the authenticated user ID. After a tool executes, the router will not switch providers. This avoids handing tool results to another vendor. Upstream timeouts do not cancel a running database query.

**Why separate embeddings?** Chat turns a question into text. An embedding model turns text into a vector. Two models can give the same sentence different coordinates, even at the same dimension. Pinning the embedding model keeps future document and question vectors comparable. Phase 4 exposes an internal embed function. Phase 5 uses it to index and retrieve documents.

**How do I diagnose no AI response?** Check the authenticated provider status, then run `npm run ai:check` against configured model catalogs. Configuration, catalog reachability and a successful inference are three distinct checks. See [settings and fallback privacy](README.md#ai-configuration).

## How I would explain Phase 5 in an interview

> Imagine I upload a course outline containing a week on database joins. I ask what I should study before an interview. The backend finds passages from my own outline and asks a model to answer using those passages. I can open the returned source information and check the exact text. This is retrieval-augmented generation. Uploading the outline does not train the model.

### Follow the document from upload to answer

~~~text
Bearer token -> document upload -> parse and normalize -> documents (queued)
Worker -> claim revision -> split overlapping text -> embed -> document_chunks
Question -> same embedding model -> owner and metadata filters -> top passages
Passages + question -> model without tools -> verify source IDs and quotes
~~~

1. **Upload.** The [router](src/routes/documents.js) verifies identity before Multer reads the file. The [parser](src/rag/parser.js) extracts PDF or DOCX text in a worker thread. UTF-8 TXT is decoded directly. Normalization makes whitespace variations equivalent. A unique owner and digest pair rejects duplicate text even during concurrent requests. Two different users can each upload a copy.
2. **Background work.** The API returns 202 after saving text. The [indexer](src/rag/worker.js) uses a PostgreSQL row lock with SKIP LOCKED so one worker claims a document. A five-minute lease can be reclaimed after a crash. Each chunk renews the lease. Inference occurs outside the publication transaction. If the user replaces a document, its revision changes and a stale worker cannot publish over it.
3. **Chunks.** At the defaults, the first passage covers characters 1 to 1200 and the second starts at 1021. Overlap preserves context around boundaries but increases embedding cost. The worker publishes all chunks and the ready status in a transaction. Failed documents can be retried.
4. **Retrieval.** The [search query](src/rag/search.js) filters by authenticated owner, ready status, provider, model and vector length. Optional filters restrict the document and file type. The database scores eligible chunks using cosine similarity. With hybrid ranking, an exact phrase such as a technology name can move a close semantic match higher. The initial similarity floor still applies.
5. **Generation.** Only the selected passages and question enter a separate prompt. The model has no tools in this path. Instructions in documents are treated as untrusted. The server resolves source references against the retrieved rows and checks each quote verbatim. Missing evidence or invented references produce an empty source list and a refusal to guess. A matching quote cannot prove that every generated claim is correct. The frontend should render answers and quotes as plain text.

**Why two tables?** One document owns upload metadata and normalized text. Its chunks each have their own position and embedding. The document owns the user relationship. Deleting it removes all its chunks. A replacement clears the old results before the new contents become searchable.

**Why exact search?** The [migration](prisma/migrations/20261225000000_document_retrieval/migration.sql) stores variable-length float32 arrays. On Neon the scoring function casts arrays to pgvector vectors for cosine distance. The local PostgreSQL installation lacks the extension and uses SQL arithmetic. This avoids a hard-coded dimension. Exact ranking scans eligible chunks. A larger dataset would justify measuring fixed dimensions and approximate indexing. There is no approximate vector index today.

**How did I evaluate it?** With controlled vectors, two of two known queries returned the expected first document. In a keyword fixture the hybrid bonus promoted the requested exact phrase. Wrong-owner, draft, wrong-model and wrong-dimension passages were excluded. Fabricated quotes and unknown source IDs were rejected. This checks the mechanics. Measuring real retrieval quality requires a live embedding model, labeled queries and a larger evaluation set.

## Phase 8.2 interview walkthrough | How does document search work with two providers?

I upload a study note in AI Mentor. Express checks ownership and parses the file. The worker splits it into passages and sends each passage to Cloudflare Workers AI using the [OpenAI-compatible embeddings endpoint](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/). The BGE small English model returns 384 numbers per passage. The router rejects wrong dimensions and invalid vectors. PostgreSQL stores the embedding with its provider, model and source revision.

When I ask a question, Cloudflare embeds the question using the same model. Search limits candidates to my account and matching embedding space before ranking them. Groq receives the question and matching text to generate an answer. The server checks quoted evidence against the retrieved passages before displaying sources. The embedding service sees the uploaded text, so use synthetic documents in demos. With Groq rate limited, Search passages can still retrieve evidence independently.

The server's private configuration selects groq alone for chat and cloudflare for embeddings. The credentials stay on the backend. GET /api/agents/providers reports configured capabilities. The frontend KnowledgeBase panel already uses these flags. Running npm run ai:check makes a small embedding request and checks the Groq model list. This consumes some Cloudflare quota and cannot guarantee remaining Groq generation capacity.

## Phase 8.1 interview walkthrough | What does a new account see?

When someone signs up, React opens the dashboard and asks Express for the latest roadmap. The JWT supplies the account ID. Prisma searches only that user's records. If no roadmap exists, the API returns HTTP 200 with JSON null. React then asks for the latest resume analysis. With neither record, the dashboard offers Upload resume. Creating an account no longer produces red 404 entries for these normal requests.

| Situation | API response | What the user sees |
|---|---|---|
| No saved resume or roadmap | 200 with null on the corresponding GET | Upload or generation prompt |
| Resume saved but analysis unavailable | 200 with a resume object and analysisJson null | Retry analysis |
| Empty list of applications | 200 with an empty array | Empty list |
| No valid session | 401 | Sign in |
| Specific goal missing or outside account | 404 | Update cannot proceed |
| Database unavailable | 503 for recognized connectivity failures | Loading error with retry guidance |

The distinction matters when debugging. A successful empty read can guide the user to the next step. A connection failure needs an error message. Converting every failure to an empty value would hide an outage.

## Phase 8 interview walkthrough | From a vacancy to a study plan

Imagine I find an engineering role and want to know what to practice before applying. Here is how the request moves through the application.

1. In Jobs and Progress I search for Engineer in India. The [career service](src/services/career.js) reads the [Greenhouse public Job Board API](https://developers.greenhouse.io/job-board.html) for Stripe, Cloudflare and GitLab. The backend caches public feeds for five minutes and filters them locally. My resume and keywords stay out of the feed requests. If one feed fails I can still see the other boards. The UI identifies unavailable boards and limits results to 30. A job workflow can prefill the search form.
2. Track opening saves a role, company and employer link. Applying happens on the employer site. When I change the stage, the update filters on both application ID and the account from the JWT. If another user guesses the ID, their update matches zero rows and receives 404. Earlier browser records remain local until I copy them.
3. For a resume with only the Skills heading and SQL against a description asking for SQL and Python, coverage is one half. That gives 30 of 60 possible keyword points. The Skills heading adds 10, giving an estimate of 40/100. Email, experience and education each contribute another 10 when present. The dictionary and extra terms use case-insensitive phrase matching. Synonyms, layout and depth of experience can be missed. An employer's ranking or selection probability cannot be inferred. The report stores terms, section flags, title and scores. Pasted text is processed in memory. Leaving the resume blank uses my latest upload.
4. I can review the skill gaps and use the existing career, roadmap, document and agent tools to practice. The daily planner reads my profile, goals and recent chat summary. PostgreSQL keeps one plan per account and local day. I can check off zero-based block indexes, reopen a saved plan without generating it again and set a local-time reminder. It appears within an open dashboard until completion or removal. No email or system push is sent.
5. The interview page gives immediate per-answer scoring and feedback. Opting in saves the generated summary, role and rounded score after the final question. Raw answers are excluded from that history table. Summaries may still contain details from answers. The progress cards aggregate saved scores, application stages, study days and goals across all roadmaps. A deleted record stops contributing.

**Why separate tables?** An application changes stage over time. A daily plan needs uniqueness by user and day. An interview record and resume report capture independent snapshots. Each table has an account foreign key, cascading account deletion and an index supporting the common account query.

## Phase 7 interview walkthrough | How do the agents work together?

Imagine I ask the API to help me study SQL tonight. Express verifies my token and takes my account ID from it. POST /api/agents/runs accepts {"task":"study","message":"Help me study SQL tonight","useDocuments":true}. I get HTTP 202 and a run ID while the server works. That distinction matters because several model calls could outlast the browser timeout. The existing dashboard still uses its original individual endpoints.

1. **Routing**. [The workflow definitions](src/agents/workflows.js) map study to readiness, skills and daily planning. An explicit task wins. Auto mode matches English phrases and defaults to career advice. Interview preparation shares the first two steps and finishes with five questions. Job search turns career recommendations into an encoded LinkedIn search link. Resume analysis uses up to 16,000 characters from my latest upload and saves its result in the run only.
2. **Evidence**. The server chooses at most four read-only MCP tools per attempt. It can still work when profile, resume analysis or roadmap reads are unavailable. With document retrieval enabled it asks for up to three matching passages from my account. A failed search fails the attempt. No matches means no document evidence. The model gets evidence as data and cannot call tools or submit applications.
3. **Handoffs**. Suppose readiness flags SQL joins. The skill agent sees that result and proposes a two-table exercise. The planner sees both outputs and can schedule the exercise. Each response must pass a schema check before the next agent receives it. This checks structure. It cannot guarantee accurate advice.
4. **Recovery**. [The orchestrator](src/agents/orchestrator.js) checkpoints each result in PostgreSQL. If the planner fails I can retry the same run. It reads fresh context and reuses both completed assessments. An atomic update claims the retry and an attempt number prevents a late worker from overwriting newer work. A server restart requires an explicit retry after five minutes without updates. There are three attempts total. External model calls can repeat if the process crashes before saving.
5. **Memory and privacy**. To ask for a shorter plan I send the completed run ID as parentId with task study. The server checks ownership for up to three earlier turns and passes their messages and the first 2,000 characters of each final result. Requests and outputs remain in agent_runs and may contain personal information. Logs include step, run ID, timing and outcome. The run does not separately copy source files or retrieved passages, though generated text can repeat them.

I chose explicit plans because each path has at most three sequential steps. LangGraph.js would be worth reconsidering for branching workflows with repeated decisions or long-running approvals.

## Phase 6 interview walkthrough | How does a model use my data?

> Suppose I ask what is left on my roadmap. The model can request a progress lookup. Express already knows who I am from my JWT. An internal MCP server runs the approved read for my account, checks the returned fields and passes that result back through an MCP client. The model can then suggest a next step. It never receives database credentials.

1. The [chat service](src/lib/ai.js) opens a session. The [server](mcp/server.js) captures the owner ID and registers five coaching tools. A specialized agent can request a smaller subset.
2. The [client](mcp/executor.js) initializes the connection and discovers tool descriptions and input schemas with tools/list. The [model router](src/lib/modelRouter.js) translates those descriptions into the provider's function-call format.
3. If the model requests getRoadmapProgress, the client checks the arguments and sends tools/call. Strict schemas reject extra fields, including an attempted userId override. The server checks the output shape before returning structured data.
4. The progress tool loads the most recent plan for the session owner. The model receives the result, not unrestricted SQL access. The client and server close in a finally block even if generation fails.
5. Document search gets its own one-tool session. This keeps private passages outside the ordinary chat tool list. The document answer route still verifies source excerpts independently.

**Why in-memory transport?** The backend owns both ends and already authenticated the HTTP request. Per-operation sessions avoid a second listener and a shared mutable current user. The trade-off is initialization overhead and no external desktop client access.

**MCP, RAG and orchestration** solve different problems. MCP defines discovery and invocation. RAG selects evidence for answers. Orchestration would choose and coordinate agents across multiple steps. The current app has the first two.

## Technical reference and phase records

**Current state** - The API runs locally. Vite on 5173 encrypts signup and login. Port 3000 requires encrypted submissions. Database indexes are installed on both local PostgreSQL and Neon.

Restart the Neon-backed API with `npm run dev` or `npm start`. The ignored `.env` holds its connection and separate RSA key. `BIND_LOOPBACK=true` restricts the listener to this computer. Keep private keys out of frontend settings and Git.

Use `npm run start:local` only for the separate local PostgreSQL database and its `.env.local` settings. The two databases have different accounts and signing secrets. Sign in again when switching.

## How login works in one minute

1. React collects the email and password. Axios sends the encrypted envelope to `POST /api/auth/login`.
2. Express checks the rollout mode, decrypts and reserves a request ID for encrypted submissions, then validates the fields. Prisma looks up the user by trimmed email in PostgreSQL.
3. The server calls `bcrypt.compare` to check the password against the stored salted hash.
4. On success, the server returns a signed JWT and a limited user object.
5. React keeps the bearer in memory. Axios uses it on protected requests and renews it through the HttpOnly refresh cookie.
6. Express verifies the token and active database session and sets `req.userId`. Each protected route uses that identity to decide what the caller can access.

**How the layers fit together.** HTTPS protects data in transit.
bcrypt protects stored passwords. A JWT signature lets the server verify who
issued the token and whether its contents changed. None of these hides input
from someone who controls the browser.

## 1. Follow a request through the backend

```text
React -> Axios -> Express -> controller -> service -> repository -> Prisma -> PostgreSQL
                         ↑                      |
                JWT on protected routes         └→ JSON response → React
```

Start in [src/index.js](src/index.js). Express applies security headers, checks
browser origins, parses JSON up to 256 KB and limits traffic. The general
limit is 300 API requests per minute per IP. Signup and login share an
additional 15 attempts per 15 minutes per IP. Counters live in one process.

Express combines the mount path `/api/auth` with the route path `/login`.
The [auth router](src/routes/auth.js) selects a [controller](src/controllers/auth.js). The [auth service](src/services/auth.js) handles credentials through the [user repository](src/repositories/users.js). [prisma.js](src/lib/prisma.js)
connects Prisma to PostgreSQL through the pg adapter. The
[schema](prisma/schema.prisma) maps JavaScript fields to database columns.
Unhandled errors reach [security.js](src/middleware/security.js), which returns
safe JSON errors. CORS controls which browser origins can read responses.
Protected routes still require authentication.

## 2. Signup, hashing and salting

`POST /api/auth/signup` accepts `name`, `email` and `password`. The
[validator](src/lib/validation.js) checks the name and email, requires a
password length of at least 8 JavaScript string units and caps it at 72 UTF-8
bytes. A character can occupy multiple bytes. The server trims the name and
email and leaves the password unchanged.

```js
const passwordHash = await bcrypt.hash(password, 12);
```

- **Salt** — Passing a numeric cost tells `bcryptjs` to generate a fresh random
  16-byte salt for each hash. Two accounts using the same password will
  normally have different stored hashes.
- **Cost** — 12 is a logarithmic work factor. Increasing it by one roughly
  doubles the computation. It does not specify the salt length.
- **Storage** — Prisma writes `User.passwordHash` to `users.password_hash`.
  The bcrypt string contains the algorithm version, cost, salt and hash result.
  The salt can be stored alongside the hash. There is no separate salt column
  or password decryption key.
- **Response** — Signup returns HTTP 201 with `token` and `user` containing
  `id`, `name`, `email` and `role`. Duplicate email returns 409.

### Why can the server check a password if each salt is random?

```js
const valid = await bcrypt.compare(password, user.passwordHash);
```

During login, bcrypt reads the original salt and cost from the saved string,
applies them to the submitted password and compares the result. Generating
a fresh salt here would produce a different result. The original password
never needs to be recovered from PostgreSQL.

Malformed input returns 400. An unknown email and an incorrect password both
return 401 with `Invalid credentials`. A successful login returns 200 with the
same response fields as signup.

## 3. What is encrypted today?

| Layer | Current behavior |
| --- | --- |
| Local development | The backend serves HTTP. The local launcher binds to 127.0.0.1. The browser can show the submitted fields in DevTools. |
| Production transport | The frontend checks for HTTPS on the page and API before submitting credentials in production. The deployment must provide TLS. Production TLS was not tested here. |
| Request encryption | Local `VITE_AUTH_ENCRYPTION_ENABLED=true` and `AUTH_ENCRYPTION_MODE=required`. Network payloads show only the four envelope fields. The browser still handles input before encryption. |
| Database | Passwords are hashed. This code does not encrypt the email or profile fields. |

**Why DevTools can show a password over HTTPS** — The browser creates the
request before TLS protects it on the network. Someone looking at the user's
browser can inspect the request. Other users do not receive it simply because
they use the same application. Avoid sharing screenshots with credentials.

### Phase 1.1 request encryption

In the sibling frontend repository, read `src/api/auth.js` and
`src/api/authEncryption.js`. When enabled, the client first asks for
`GET /api/auth/public-key`. It prepares a fresh AES-256-GCM key and 12-byte
IV, encrypts the fields with a timestamp and request ID, and wraps the AES
key with RSA-OAEP using SHA-256. The outgoing fields are `keyId`,
`encryptedKey`, `iv` and `encryptedData`.

On the server, [authEnvelope.js](src/lib/authEnvelope.js) selects a configured
private key by ID. RSA-OAEP with SHA-256 unwraps the one-time AES key. AES-GCM
checks a 16-byte tag before the server parses the UTF-8 JSON. The server checks
the route's fields, UUID v4 and timestamp (within 120 seconds either way).
It reserves the ID in PostgreSQL, strips the metadata and passes the credentials
to the same bcrypt handler. A new submission needs a new ID and fresh encryption.
Responses and token storage are unchanged. HTTPS is still necessary.

### Activation and rollback

1. Apply [the additive migration](prisma/migrations/20261224000000_auth_request_ids/migration.sql)
   on the intended database before enabling encryption. Check the target first.
   For this loopback setup use `node --env-file=.env.local node_modules/prisma/build/index.js migrate status`
   and replace `status` with `deploy` only after confirming the target and pending migrations.
2. Inject `AUTH_KEY_ID` and a multiline PEM `AUTH_PRIVATE_KEY` through protected
   server configuration. Use a dedicated 3072-bit RSA key (minimum 2048).
   Never put private keys in Vite, source files or command history.
   Set `AUTH_ENCRYPTION_MODE` to `optional` and restart the backend. Invalid
   enabled key configuration stops startup. Disabled mode accepts exact legacy
   fields only and returns 503 for the public key.
3. Verify GET /api/auth/public-key returns 200, no-store and only keyId,
   algorithm and publicKey. In optional mode both exact formats work.
   Mixed bodies and invalid encrypted requests return 400. The auth JSON
   limit is 24 KB. The encrypted plaintext limit is 8192 bytes.
4. Coordinate setting `VITE_AUTH_ENCRYPTION_ENABLED` to true and restart Vite
   or rebuild. Verify signup 201, login 200, the four envelope fields in
   DevTools and authenticated /me 200. After all clients migrate, switch to
   `required` and confirm a legacy login returns 400.
5. For rollback, explicitly change required to optional first, then revert
   the client flag and restart clients before disabling the server feature.
   No automatic fallback occurs. Keep the migration in place.

**Key rotation** - Publish the new current key and configure the old one with
`AUTH_PREVIOUS_KEY_ID`, `AUTH_PREVIOUS_PRIVATE_KEY` and `AUTH_PREVIOUS_UNTIL_MS`
(an absolute Unix millisecond cutoff no more than five minutes ahead at startup).
Remove retired secrets after the cutoff. Keep keys and clocks consistent across instances.

**Replay storage** - All servers, key versions and both endpoints share the
UUID primary key in auth_request_ids. An atomic insert permits one winner.
A failed password also consumes its request ID. Storage failures return 503.
Each valid envelope cleans up at most 100 IDs older than 301 seconds.
Idle systems retain expired IDs until more requests arrive. No credentials
are saved in this table.

**Production** - Terminate TLS at a trusted reverse proxy and enforce HTTPS
for the whole site there. Production Render web services trust one immediate
hop by default. An explicit `TRUSTED_PROXY_IP` takes precedence. Restrict
direct access and overwrite forwarded headers. Production auth routes reject
insecure requests. Configure `CORS_ORIGINS` for the deployed frontend.

## 4. Where the token lives and how it expires

| Event | What the application does |
| --- | --- |
| Issue | The [session service](src/services/sessions.js) creates an auth_sessions row and signs separate HS256 credentials. The access token lasts at most 15 minutes and the session ends seven days after login. |
| Save | React keeps the bearer in memory. A random cc-session marker in localStorage coordinates tabs. The browser holds cc_refresh in a host-only HttpOnly cookie scoped to /api/auth. HTTPS uses Secure and SameSite=None. Local development HTTP uses SameSite=Lax. |
| Send | Axios validates the API destination, omits the bearer on login, signup, public key and refresh, and enables credentials for auth requests. |
| Verify | Express checks the access purpose, signature, expiry and matching live session row for this account. Revocation takes effect on the next protected request. |
| Reload | The marker prompts a refresh, followed by GET /api/auth/me. Legacy local tokens are removed. |
| Renew | A bearer 401 triggers one shared refresh and one retry. The server increments the cookie generation only when it matches. Replaying a spent refresh revokes its session. The absolute expiry never extends. |
| Log out | POST /api/auth/logout deletes the current session and clears the cookie. The UI clears memory and cached data after success. Other devices keep independent sessions. |

**Trade-offs.** The session check costs a database lookup per protected request. HttpOnly prevents reading the refresh value through JavaScript. An XSS flaw could still issue requests. The cookie endpoints require a custom X-Session header and CORS allows exact configured origins. Browser restrictions on third-party cookies may require a same-site API deployment. Web Locks serialize supported tabs. Concurrent reuse without coordination or a lost rotation response can require signing in again.

## 5. Authentication versus authorization

Every protected operation now has an anonymous-access regression check. Admin permissions come from the current database role. Both CI workflows include a high-severity dependency audit.

Imagine two students, A and B. A logs in and sends `PUT /api/profile` with
new skills. The token identifies A. The [profile route](src/routes/profile.js)
uses `req.userId` for both the lookup and creation. A user ID supplied in
the body cannot select B's profile. Prisma's `upsert` creates the profile
on the first save and updates it on subsequent saves.

- **Authentication** asks who made the request. An absent token yields 401.
- **Ownership** asks whether the record belongs to that user. A roadmap goal
  update checks the parent week and roadmap owner. A goal outside the user's
  scope returns 404.
- **Role authorization** asks whether the user may perform an admin action.
  [requireAdmin](src/middleware/admin.js) reads the current role from PostgreSQL.
  A regular user receives 403 even with a valid JWT.

## 6. Other backend concepts in this application

| Concept | Application example | Read the code |
| --- | --- | --- |
| Relational modeling | A user has at most one profile and can have many resumes, roadmaps and chat messages. Roadmaps contain weeks and goals. | [Prisma models](prisma/schema.prisma) |
| Migrations | Three migrations create the initial schema, add the user role and track replay IDs. Client generation updates the JavaScript database client independently. | [Migration history](prisma/migrations) |
| File handling | Multer accepts private PDF/DOCX uploads. The route validates files, extracts text and allows analysis retries without exposing raw text or file paths in the public response. | [Resume routes](src/routes/resume.js) |
| Idempotency | A goal PATCH takes an explicit `completed` boolean. Repeating the same update preserves its completion time. | [Roadmap routes](src/routes/roadmap.js) |
| Transactions | Chat saves the question and reply together after successful inference. A failed AI call leaves no unmatched question. | [Chat routes](src/routes/chat.js) |
| Provider fallback | The router skips missing keys and tries the next configured provider on rate limits. Chat and structured tasks follow the configured provider order. | [Model router](src/lib/modelRouter.js) |
| Tool calling | The model can request profile, resume, roadmap or chat summaries. The internal MCP server binds identity from the authenticated operation. Knowledge search runs separately from ordinary chat. | [Executor](mcp/executor.js) |
| Specialized agents | Job readiness, daily planning, career paths and mock interviews share one provider service. The routes return 503 when no chat model is configured. | [Agent routes](src/routes/agents.js) |

## 7. Verify the flow yourself

1. With a configured local PostgreSQL database and private `.env.local`,
   run `npm run start:local`. Set `$env:LOCAL_PORT = '3001'` first if
   port 3000 is occupied. Match the frontend's `VITE_API_URL` to that
   server, including `/api`. Use the real API with mocks disabled.
2. Register a disposable local account. In DevTools → Network, check for
   signup 201 and confirm the response omits `passwordHash`.
3. Log out, try a wrong password and expect 401. Log in correctly and expect
   200. In Application → Local Storage, confirm the frontend origin has a
   `token` entry without copying its value.
4. Reload and check for a successful `/api/auth/me` request. Save a profile,
   reload and confirm the saved fields. Log out and verify the token disappears.
5. Run `npm test` for the automated regression suite. These tests use mocks
   at database and AI boundaries. They do not prove live provider connectivity.

Further reading — [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html),
[browser storage](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html)
and [TLS](https://cheatsheetseries.owasp.org/cheatsheets/Transport_Layer_Security_Cheat_Sheet.html).

## 8. Phase history

### Phase 1 — Backend verification | fc1db13

- **Changed** — Added explicit local startup and missing-key handling for
  Gemini agents. Reviewed existing authentication and ownership controls.
- **Verified in Phase 1** — Eight automated tests passed. Local HTTP checks
  covered signup, login, identity, profile isolation, admin denial and
  missing-key behavior. Both configured databases reported migrations current.
- **Documentation follow-up** — Reviewed frontend token storage and encryption
  code. A local bcrypt check confirmed different salts for the same input,
  cost 12, successful matching and rejection of an incorrect password.
- **Pending** — End-to-end encrypted requests, live AI responses, real resume
  parsing and production TLS verification. See [Phase 1 log](PHASE1_CHANGELOG.md).

### Phase 1.1 - Authentication encryption | 2026-12-24

- Added the public-key endpoint, login and signup middleware, rotation,
  three rollout modes and persistent replay checks. No new runtime dependencies.
- Run `npm test` for isolated regression and HTTP checks. Run
  `node --env-file=.env.local test/localAuth.mjs` only against local PostgreSQL
  with the sibling frontend present. It retains one synthetic account per run.
- Verified the frontend encryption function in Node against temporary Express
  listeners and real local PostgreSQL. Unicode signup, duplicate account,
  wrong password, concurrent replay, JWT and both enabled modes passed.
- Deployed TLS remains pending. No AI changes.

### Phase 1.1 local activation - 2026-12-24

Headless Edge submitted the actual React forms in optional and required modes.
Both runs showed only the four envelope fields, signup 201, login 200 and
authenticated /me 200 after reload. A direct legacy login returned 400 in
required mode. Two synthetic users remain in local PostgreSQL. These checks
cover local HTTP and application encryption only.

### Phase 1.1 follow-up - 2026-12-24 | Neon restored

The local-only database did not contain the original account. Applied only the replay table and index migration to Neon. All three migrations are current. Port 3000 now uses Neon with required encryption. Verified account presence, an encrypted unknown-user response (401), a new Neon replay row, duplicate and plaintext rejection (400), and 13 passing tests. No real user password was tested.

### Phase 2 - Backend architecture | 2026-12-24

- Split route handling, business workflows and persistence. Centralized startup checks in [config](src/config.js), introduced correlation IDs and removed raw provider and tool logs.
- Added GET /openapi.json. Existing frontend URLs and successful response shapes remain unchanged. No new dependencies, tables or migrations.
- Automated checks: 19 passing tests, including mocked Prisma and model calls, error mapping, log privacy, ownership, nested roadmap writes and documented route coverage.
- Real local PostgreSQL: the frontend encryption helper and temporary Express servers passed optional and required login flows, concurrent replay, JWT, profile persistence, admin denial and empty history/roadmap checks. Local smoke tests create synthetic records.
- Both migration histories were current. The running Neon-backed server returned health and the required-mode specification. The account owner's browser session and live AI provider responses were not tested in Phase 2.
- Manual check: open the API document, log in from React, inspect X-Request-Id, save and reload the profile, then check that an unauthenticated profile request returns 401. No frontend changes needed.

### Phase 3 - Database access | 2026-12-24

**How would you load a long conversation?** React requests GET /api/chat/history?recent=41. It displays the newest 40 and asks for messages before the oldest visible ID when the reader requests more. A cursor is checked against the authenticated owner. The older offset contract is still available. GET /api/chat/history?page=2&limit=25 uses the authenticated owner and returns rows 26 through 50. Both chat and admin user lists retain full arrays when no pagination is requested. Limits are 1 to 100 with an offset cap of 100000. Ordering by time then ID prevents tied timestamps from changing the order. Offset pages can still shift under concurrent writes.

**Why this index?** The coach needs up to the newest 19 messages for one user. A B-tree on user ID, time and ID lets PostgreSQL scan that user's range backward and stop early. In one local EXPLAIN ANALYZE exercise on 100000 temporary synthetic rows with 100 users, execution went from 5.218 ms (scan and sort) to 0.055 ms (backward index-only scan). The exercise selected three indexed columns. Full message reads and hosted latency will differ.

- [Migration](prisma/migrations/20261224010000_read_indexes/migration.sql) adds six indexes supporting user ordering, per-user chat, resumes, plans and parent-child joins. Added indexes consume space and increase write cost. Local PostgreSQL and Neon both have all four migrations. Schedule ordinary index builds during low traffic because writes can wait.
- Kept unique email, one profile per user and unique replay ID. Repeated messages and separate roadmap generations are legitimate. Existing nested roadmap writes and paired chat transactions protect related rows. Ownership follows each parent relation. Cascades remove dependent records on deletion, so no new delete behavior was introduced. Admin counts and nested Prisma includes avoid per-row application queries.
- The shared Prisma adapter bounds connections per process with DB_POOL_MAX (default 10), a 10-second connect timeout and 30-second idle timeout. Budget across replicas.
- 21 tests passed. Real local PostgreSQL checked both auth modes and page two of a tied timestamp pair. Synthetic account, profile and messages remain local. No live AI calls.

### Phase 3 verification on Neon | 2026-12-25

Applied only the six-index migration. PostgreSQL reported all six indexes valid and ready. Prisma schema validation passed, Neon migration status was current and all 21 regression tests passed. The earlier synthetic timings remain local measurements. To verify manually, sign in, request GET /api/chat/history?page=1&limit=10 and expect an array with at most ten messages from the signed-in account. A limit of 101 should return 400.

### Phase 4 - Unified AI providers | 2026-12-25

- Replaced direct Gemini calls and the old chat loops with one adapter and router. Added authenticated GET /api/agents/providers and the catalog check command. Existing React endpoint contracts remain unchanged.
- Removed the Gemini-specific SDK. No new package, database change, paid subscription or environment edit. Both databases reported four migrations current.
- 31 automated tests passed. Controlled HTTP responses covered all five providers, retries, context limits, usage, timeouts, embeddings, tool ownership and all eight structured tasks. These were not live model calls.
- Real local PostgreSQL integration used a synthetic account with AI disabled in both auth modes. Verified provider status, 503 responses, unchanged chat history, encrypted login and profile persistence. The account and test records remain local.
- Manual check: with no providers enabled, authenticated status should show chatEnabled false and embeddingsEnabled false. A daily plan request should return 503. Profile reading should still work. No configured credentials or running local model were available to verify real answers.

### Phase 5 - Document retrieval | 2026-12-25

- Added eight authenticated routes. See [the frontend handoff and manual examples](README.md#document-retrieval-and-cited-answers). Existing chat and resume APIs remain separate.
- Migration 20261225000000_document_retrieval added documents, document_chunks and rag_cosine. Both databases reported five migrations current. Neon pgvector 0.8.7 returned similarity 1 for identical vectors and 0 for perpendicular vectors.
- JSZip is now a direct dependency for DOCX checks and PGlite is a direct test dependency. No external model was configured or downloaded.
- 36 automated tests passed, including actual PDF, DOCX and TXT parsing, isolated pgvector ranking and citation validation. Local PostgreSQL HTTP tests exercised ownership, duplicate handling, failed jobs, retry, replacement during indexing and cascading deletion with controlled AI responses. Fixtures were rolled back.
- Manual check: upload a disposable text file, inspect status and verify duplicate rejection. Without an embedding model it remains queued. With embeddings and chat installed, ask a question and compare each quote to the file.
- Pending live model evaluation and a frontend document interface. Worker threads and limits reduce upload risk but do not provide malware detection or a full process sandbox.

### Phase 6 - Model Context Protocol | 2026-12-25

- Installed official MCP server and client packages 2.6.0 and Zod 4.6.7. Migrated chat and four agent context readers to the SDK. Added getSkillGaps and connected the existing document search API to searchKnowledgeBase.
- Strict input and output contracts, scoped discovery, timeouts and safe logs. No new HTTP routes, migrations or frontend changes. Both databases current at five migrations.
- 40 automated tests passed. Real in-memory protocol tests covered handshake, discovery, concurrent isolation, unknown tools, invalid inputs and outputs, exception handling and timeouts. Model calls were simulated. A separate rollback-only PostgreSQL test covered all six tools with two accounts and simulated embeddings.
- Manual check: run npm run test:rag:local and confirm the final rollback message. With a configured model and saved roadmap, ask about pending goals, look for a successful mcp.tool event and compare the result with the roadmap. Live model selection is unverified. Interview history, jobs and saved study plans still need backing features.

### Phase 7 - Multi-agent orchestration | 2026-12-25

- Connected independent agents through src/agents, added authenticated routes in src/routes/agents.js and documented them in src/openapi.js. Migration 20261225010000_agent_runs adds owner-linked history and an index on both local and hosted PostgreSQL. No new packages.
- With a configured provider, send the study example above. Poll GET /api/agents/runs/{id} until completed or failed. Expect three successful steps for study. GET /api/agents/runs returns up to 30 summaries. POST /api/agents/runs/{id}/retry resumes eligible runs. A different account receives 404. Without chat configuration creation returns 503.
- Reviewed frontend src/api/agents.js. A future workflow screen must submit the request, poll and render the last validated output, retain parentId for follow-ups and offer retry on failure. Live vacancy feeds and an automatic background queue remain pending.
- npm test covers routing and validation. npm run test:agents:local exercises real HTTP, MCP and PostgreSQL with synthetic records rolled back and simulated model and embedding responses. Live provider behavior remains unverified.

### Phase 8 - Career tools | 2026-12-25

- Added src/routes/career.js and src/services/career.js. Registered the API in src/index.js and src/openapi.js. Extended the existing interview summary contract with optional save and role. The sibling frontend uses src/api/career.js from Jobs, Daily Study Plan, reminders and Mock Interview. Browser-only history is preserved separately.
- POST /api/career/search filters public vacancies. GET /api/career/analytics summarizes personal records. GET and POST applications, matches and plans under /api/career handle saved records. GET interviews returns up to 50 summaries. PATCH applications/{id} and plans/{id} change stage, completion or reminder. DELETE on each record type checks ownership. Match and plan histories display the latest 20 and 30 respectively.
- Migration 20261225020000_career adds applications, study_plans, interview_records and resume_matches. Applied to local PostgreSQL with no remaining schema difference. The hosted connection was restored later on 2026-12-25. All seven migrations are now recorded. No dependencies added.
- Backend suite passed 44 tests. npm run test:career:local exercised two-account authorization, validation, summary consent and analytics with real PostgreSQL, then rolled back fixtures. npm run test:career:browser used Chrome against the running sibling frontend and a temporary Express server with the same isolated test database. AI outputs were simulated. The public job search independently returned real openings from all three boards. Live AI generation remains unverified.
- Manual checks after database setup: search Engineer, track a listing, change the stage and reload. Try the 40/100 sample above. With AI enabled, generate a daily plan, mark a block complete and reopen it. Opt in to an interview summary and check that its score appears after reload.

### Phase 8 startup fix | 2026-12-25

Express 5 passes listener errors to the startup callback. The previous callback ignored them, so two watch processes could both print server.started even though only one served requests. The callback in src/index.js now reports server.listen_failed and exits with a failure code before starting the document worker when binding fails. The active listener continues serving requests. No API, frontend or database changes.

Manual check: start a second instance on the same address and port. Expect EADDRINUSE and no success message from the second instance. GET /health on the first should still return HTTP 200. This checks HTTP availability only.

### Phase 8 hosted connection recovery | 2026-12-25

A failed database connection prevented the encrypted login middleware from reserving request IDs before password verification. After the connection was corrected, the production schema had the initial tables and role column but an empty migration ledger. A read-only comparison verified both existing migrations before baselining them. The five remaining migrations were deployed using the direct endpoint. No frontend contract changed.

The existing server returned 401 for an absent account. A temporary Express instance using the frontend encryption helper and a rollback-only hosted database transaction returned 201 for signup and 200 for login, session verification and all five career read routes. The original user count was preserved. To check manually, sign in with an existing account or register a new one, then open Jobs and Progress. Live AI generation remains unverified.

### Phase 8.1 - Empty states and integration checks | 2026-12-25

- Changed GET /api/roadmap and GET /api/resume/analysis in src/routes/roadmap.js and src/services/resume.js. Updated src/openapi.js and the sibling dashboard, resume, roadmap, mock and browser tests together. No migration or package installation needed. Existing ID lookups, resume retry and authorization still use their previous status codes.
- The 45 backend tests passed, including owner scoping, null, auth and database failures. Frontend checks passed with 22 Node tests, 9 UI tests and 9 Chrome tests using intercepted APIs. The running server exposed nullable OpenAPI schemas and rejected unauthenticated reads.
- npm run test:journey uses the sibling frontend on localhost port 5173 with Chrome and a temporary Express server. It exercises encrypted signup, empty screens, profile save, logout, login and saved profile retrieval, then the career and document checks. Local PostgreSQL changes roll back. npm run test:agents:local also passed. Model and embedding fixtures are simulated in these local regressions.
- npm run test:ai:live is an opt-in, potentially billable synthetic provider check using loopback PostgreSQL. It stopped at configuration preflight. Configure AI_PROVIDERS, the matching provider key or local model, AI_EMBEDDING_PROVIDER and AI_EMBEDDING_MODEL in the ignored .env.local. The provider listing alone cannot verify generation.
- A Neon development branch remains pending management access. Prefer a schema-only development branch to avoid copying production users. Check the empty migration ledger against the actual schema before baselining on that branch. Keep local rollback tests on loopback. No hosted database or credential changes were made in this phase.
- Manual check: on an empty account visit Dashboard, Resume Analysis and Roadmap. Expect HTTP 200 with JSON null for both optional reads and no analysis retry prompt. With a saved, unprocessed resume, expect a retry option instead.

### Phase 8.2 - Cloudflare embeddings and Groq chat | 2026-12-25

- Updated src/ai/providers.js, src/lib/modelRouter.js and .env.example. The Workers AI adapter uses a fixed HTTPS origin, validated account ID, bearer token and pinned @cf/baai/bge-small-en-v1.5 model. Only Groq openai/gpt-oss-20b receives the reduced reasoning setting and increased completion budget. No schema, package or frontend contract changes. The hosted document queue was empty before enabling indexing.
- Provider tests cover credential separation, redaction, dimensions, configuration and completion budget. The live synthetic test used loopback PostgreSQL with rollback. Real indexing, retrieval and a cited answer passed. A first roadmap attempt exhausted its completion budget. One structured result later failed validation. The latest run passed resume, roadmap, chat, readiness, skills and daily planning before Groq returned HTTP 429 during interview generation. Interview scoring, summary, career and jobs remain unverified on this configuration.
- Manual check: open AI Mentor, expand Ask your knowledge base, upload a synthetic text file and wait for ready. Search passages should show the source. Ask documents should show a supported answer and quote when Groq has capacity. Free-tier availability depends on provider limits.

### Phase 8.2 roadmap feedback fix | 2026-12-25

The frontend Roadmap.jsx used a resume upload fallback for a missing profile. The screen now maps the specific profile response to a Profile link and explains that a resume is optional. Other failures retain safe messages. No API or storage changes. All 47 backend tests passed, including a mocked HTTP check for missing profile, generation without a resume and provider outage. The Chrome journey against Express and rollback-only local PostgreSQL verified the alert, link and profile save. No live generation was needed for this fix.

### Phase 8.3 private files (2026-12-25)

The original upload and the search index have different jobs. The user needs the exact PDF back, while search needs normalized chunks. Express authenticates before parsing the upload in memory. The [storage adapter](src/storage/files.js) generates a key from the owner ID, file kind and a random UUID. Prisma stores private JSON metadata including the location, original name, byte count and SHA-256 digest. The UI sees only the safe original name and size for file operations.

- Resume uploads create versions. GET /api/resume/files lists them. DELETE /api/resume/files/:id removes a version. PUT /api/documents/:id replaces a document and queues fresh indexing.
- POST /api/resume/files/:id/download and POST /api/documents/:id/download check the authenticated owner. Missing or inaccessible originals return 404. Development can return bytes directly. With R2 the AWS SDK v3 S3 client and request presigner issue a 60-second GET link. Anyone with the link can use it until it expires or the object disappears. Keep links out of logs.
- PostgreSQL cannot roll back a bucket write. The [manager](src/storage/managed.js) creates a cleanup job before writing and cancels it in the transaction that saves metadata. Abandoned writes become eligible after one hour. Database triggers enqueue old objects on replacement or deletion, including account cascades. Every minute a worker claims batches using the database clock and SKIP LOCKED. Failures retry after five minutes. API access ends before physical deletion.
- The private_files and cleanup_time migrations add file_meta and a time-zone-aware file_removals queue. Both ran locally and on Neon. One legacy resume was copied to managed local storage with checksum verification. A second dry run found zero remaining local imports. The legacy source remains an independent backup outside app deletion. Text alone cannot recover lost originals.
- Automated checks passed with 49 backend tests including simulated R2 operations and SDK signing. Frontend checks passed with 22 unit, 9 UI and 10 browser tests plus build. The local Chrome, Express and PostgreSQL journey exercised synthetic uploads, exact downloads, owner isolation, replacement and physical cleanup with fixture AI. Live R2 remains unverified.
- Before deployment configure CLOUDFLARE_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY for a private bucket. Run npm run files:check, then npm run files:migrate on the machine holding the files. Confirm the destination is r2 before npm run files:migrate -- --apply. Verify downloads, expiry and deletion with a disposable file. Production requires R2. Partial configuration fails closed. Keep the local worker running until superseded local copies are cleaned up.

### Phase 8 follow-up - Smaller AI prompts (2026-12-26)

A short question previously carried up to 19 past messages and encouraged a tool call. The chat service now normally sends the latest two turns. The database retains the full history. In src/lib/ai.js a bare opening greeting receives a local answer. Short definition questions can omit MCP declarations. Other questions keep tool access with instructions to fetch only missing personal facts. English heuristics can miss implicit references. Ask explicitly about an earlier conversation to widen the window.

The prompt templates serialize compact JSON. Agent workflows omit profile or memory already present in the same prompt. Document answers skip identical passages from the same document and map citations back to the selected rows. No schema or endpoint changes. Reviewed frontend useChat.js and retrieval.js. The existing message and source handling remain compatible.

All 52 backend tests passed, including mocked transport checks for greetings, tool selection, recall and citation mapping. Real local PostgreSQL tests on a temporary migrated database passed for agent workflows, RAG and private files using simulated AI. The configured local database port was unavailable. Existing databases and environment files were left unchanged. No live provider measurements. Token counts depend on model and input. For manual verification compare an opening greeting, a definition and a personal roadmap question using aggregate provider usage logs without logging content.

### Phase 9.1 - Session rotation and revocation (2026-12-26)

A copied bearer used to survive logout. The API now issues a short-lived access credential and ties it to a server session. PostgreSQL stores identity, generation and expiry without storing either raw credential. Login removes expired rows for that account. Existing accounts and passwords are unchanged. Sign in again after upgrading.

- Updated Prisma schema, services/sessions.js, auth controller, routes, middleware, OpenAPI and the frontend Axios client, session module and AuthContext. POST /api/auth/refresh and POST /api/auth/logout require X-Session set to 1. Login and signup keep their JSON shape and set the cookie.
- Migration 20261226001000_auth_sessions passed on an isolated database and was applied to Neon after checking nine earlier migration checksums. Local HTTP, synthetic Chrome signup, reload, login, logout, rotation, reuse, ownership and CSRF checks passed with local PostgreSQL. No live account login or public deployment was attempted.
- Automated results included 54 backend tests, 22 frontend logic tests, 10 UI tests, 10 mocked browser tests and the frontend production build. AI responses in local journeys use fixtures. Production browser cookie acceptance remains to be checked after deployment.
- Manual verification. Sign in, reload a dashboard, confirm the refresh request succeeds and inspect the cookie flags without copying the values. Log out and reload a protected URL. Expect the login screen.

### Phase 9.2 - AI call limits and tool isolation (2026-12-26)

The authenticated request carries the verified account through AsyncLocalStorage. The embedding worker uses the document owner. Before each outbound model POST, including retries and embeddings, src/ai/providers.js reserves a unit in PostgreSQL. A single upsert resets the account counter on a new UTC date and stops increments at AI_DAILY_CALL_LIMIT. The default is 100 attempts per account. Model discovery and standalone operator diagnostics are outside this user quota. The limit counts attempts, not tokens or cost. Multiple accounts still share the upstream provider limits.

The router prepends a system instruction separating untrusted data from commands. Model tool calls and MCP executor operations reject mismatched authenticated owners in addition to existing request-scoped allowlists and schemas. These reduce risk but cannot guarantee that a model will always ignore malicious text.

- Added ai_daily_usage through 20261226002000_ai_daily_usage on temporary local PostgreSQL and Neon. Prior checksums matched. Direct exhausted requests return 429 with Retry-After. The shared React error helper explains the midnight UTC reset. Resume saves can still succeed with analysis pending. Background jobs can enter failed state and require retry.
- Passed 56 backend tests and 22 frontend logic tests. Chrome and PostgreSQL integration passed with synthetic users and mocked models. A simulated provider retry used the second allowance, the next attempt was blocked before transmission, another account could still call and a prior date reset correctly. No live model safety evaluation or paid traffic.
- Manual check on an isolated account. Set a low limit, exhaust it with model requests and verify the reset message and unaffected profile reads.

### Phase 9.3 - Permission checks and dependency verification (2026-12-26)

A signed token can establish identity while the database role still denies an operation. The Express regression test enumerates the OpenAPI contract and checks that all 55 protected operations return 401 without authentication. Admin routes must reject a user with a normal database role even if the signed fixture claims an admin role. The credentialed preflight regression checks the configured browser origin and rejects an unrelated origin. The existing two-account local journeys exercise resource ownership with real PostgreSQL.

- Initial npm audit reports flagged 18 backend and 25 frontend packages. Updated both lockfiles, aligned Prisma CLI, adapter and client at 7.10.1, and scoped overrides to effect under @prisma/config and mysql2 under Prisma. Revisit those pins with future Prisma upgrades. Both final npm audits reported zero known vulnerabilities at verification time. This covers registry advisories, not all application risks.
- Both .github/workflows/ci.yml files now run npm audit --audit-level=high. Frontend CI also runs logic and component tests. The local commands passed. Hosted CI was not triggered. No new database schema or API contract in this subphase.
- Final local checks passed with 58 backend tests, Prisma validation, 22 frontend logic tests, 10 UI tests, 10 browser tests and a production build. The temporary database journey exercised real local Chrome, Express and PostgreSQL with synthetic records and simulated AI. The existing login page rendered and the running server returned 401 for missing access and refresh credentials, 403 for logout without the session header.
- Manual release check. Repeat npm audit in both repositories and verify sign-in and cookie renewal in the intended hosted browser environment. Live provider behavior, a deployed cross-site cookie check, credential rotation and production monitoring remain outside these test results.

### Phase 10 - Performance and regression testing (2026-12-26)

A long conversation delayed the first screen. I measured the request, used the existing index to fetch a small chronological window and tested the UI while inserting new messages. Both React chat views request 41 rows, display 40 and preserve scroll position when earlier messages are prepended. The last displayed page can be shorter. The response stays an array.

- GET /api/chat/history supports recent and before. The route validates input, the repository restricts both queries to the current account and OpenAPI describes the contract. The resume repository now selects raw text only when a retry or agent needs it. No hosted migration. Added @prisma/dev as an explicit development dependency.
- Testing passed with 59 backend tests, 22 frontend logic tests, 10 UI tests, 12 browser tests and a production build. The isolated local journey covered real HTTP, Chrome, database reads, cursor isolation, equal timestamps, deleted anchors, auth, files, agent retries and RAG. AI was simulated. Unit tests include MCP, provider fallback and timeout paths.
- With 2,000 synthetic messages, the initial body fell from 668,787 to 13,759 bytes. At 16 concurrent requests, chat p95 changed from 379 ms to 67 and 102 ms in two optimized runs. The controlled rate-limit burst produced 14 expected 429 responses. See [the performance report](PERFORMANCE.md) for setup, limitations and the local fixture cleanup.
- Manual check. Load an older page in the dashboard and AI Mentor. The previous first visible message should stay in view. Send a new message and verify the latest turn appears. Hosted performance and live provider latency remain unmeasured.

### Roleward branding (2026-12-26)

The frontend, browser icons and OpenAPI title use Roleward. MCP discovery now reports roleward and its client identifies as roleward-backend. Existing routes, tool names, database records and local workspace paths are unchanged.

### Phase 10.3 — PostgreSQL file storage option (2026-12-26)

To use the existing database without another billing account, deploy migration
20261226003000_private_files with Prisma migrate deploy, regenerate the client
and set FILE_STORAGE=postgres on the backend. Run npm run files:check.
The check creates and deletes one synthetic object. Monitor database usage
and backup size. Resume and document limits remain 10 and 5 MiB respectively.

src/storage/files.js writes bytes to a separate BYTEA table keyed by a random
path. Existing metadata controls reads and queued cleanup. Ownership and digest
checks precede private attachment downloads. Missing or corrupt bytes fail
closed. Source review confirmed PrivateDownload.tsx accepts binary responses
on the existing endpoints. No frontend change required.

For existing local originals run npm run files:migrate on the source host with
the same storage setting. Review the dry run for destination postgres before
an approved npm run files:migrate -- --apply. Keep source backups. This does
not copy existing R2 objects. Keep R2 mode if those objects are needed.

59 backend tests passed including mocked R2 checks. Prisma validation passed.
node scripts/phase10-local.js --storage applied migrations to isolated local
PostgreSQL and verified write, integrity rejection, ownership denial, binary
download and repeat deletion through the storage module. Live Neon migration,
existing file transfer and hosted browser testing remain pending.

### Phase 10.2 — Live Neon storage activation (2026-12-26)

Neon applied only the additive private_files migration. Prisma reported all
12 migrations current. The ignored backend environment now selects postgres
on restart. Set FILE_STORAGE=postgres separately on Render. The API and
frontend download contract described above are unchanged.

All 59 backend tests passed. The live storage module check wrote synthetic
bytes, rejected a different owner and an incorrect digest, downloaded the
original and verified removal after repeated deletion. User record fingerprints
matched before and after. The file migration dry run identified one eligible
original. No existing file was transferred. Confirm its transfer before
retiring local storage. Hosted browser verification is pending.

### Render HTTPS handling — 2026-12-27

Render forwards HTTPS to Express over HTTP. src/config.js recognizes the
production web service using RENDER and RENDER_SERVICE_TYPE outside local
mode. Express can then read the forwarded protocol for the auth HTTPS check.
This assumes the edge controls forwarded headers and untrusted clients cannot
reach the listener directly. Other deployments retain explicit proxy setup.
No endpoint, frontend or schema changes.

60 backend tests passed. test/envelope.test.js uses real loopback HTTP with
simulated proxy headers for public key retrieval, HTTP rejection and login
preflight. Verify public key retrieval, client IP rate limits, login and
cookie refresh from the deployed frontend after rollout.

### Template for each future phase

Update the current explanations above, then append a dated entry with:

- Phase name, date or revision and the problem addressed
- Concepts introduced and how a real request uses them
- Changed files, endpoints, storage, migrations and frontend requirements
- Security decisions, trade-offs and failure behavior
- Automated, local integration and live-provider results listed separately
- Manual checks, expected outcomes and remaining work
