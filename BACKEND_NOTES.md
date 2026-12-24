# AI Career Copilot | Backend study notes

**Baseline** — Backend Phase 1, revision `fc1db13`. The frontend has optional
request encryption. The backend currently accepts ordinary JSON credentials.
Phase 1.1 integration and Phase 2 are pending.

## How login works in one minute

1. React collects the email and password. Axios sends them to `POST /api/auth/login`.
2. Express validates the fields. Prisma looks up the user by trimmed email in PostgreSQL.
3. The server calls `bcrypt.compare` to check the password against the stored salted hash.
4. On success, the server returns a signed JWT and a limited user object.
5. React saves the token under `token` in browser local storage. Axios sends it with later API requests.
6. Express verifies the token and sets `req.userId`. Each protected route uses that identity to decide what the caller can access.

**Three different protections are involved.** HTTPS protects data in transit.
bcrypt protects stored passwords. A JWT signature lets the server verify who
issued the token and whether its contents changed. None of these hides input
from someone who controls the browser.

## 1. Follow a request through the backend

```text
React form → Axios → Express middleware → route handler → Prisma → PostgreSQL
                         ↑                      |
                JWT on protected routes         └→ JSON response → React
```

Start in [src/index.js](src/index.js). Express applies security headers, checks
browser origins, parses JSON up to 256 KB and limits traffic. The general
limit is 300 API requests per minute per IP. Signup and login share an
additional 15 attempts per 15 minutes per IP. Counters live in one process.

Express combines the mount path `/api/auth` with the route path `/login`.
[auth.js](src/routes/auth.js) contains the handler. [prisma.js](src/lib/prisma.js)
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
| Optional request encryption | The inspected frontend setting is `VITE_AUTH_ENCRYPTION_ENABLED=false`. The backend has no public-key endpoint or decryption handler. |
| Database | Passwords are hashed. This code does not encrypt the email or profile fields. |

**Why DevTools can show a password over HTTPS** — The browser creates the
request before TLS protects it on the network. Someone looking at the user's
browser can inspect the request. Other users do not receive it simply because
they use the same application. Avoid sharing screenshots with credentials.

### Frontend Phase 1.1 code, awaiting backend support

In the sibling frontend repository, read `src/api/auth.js` and
`src/api/authEncryption.js`. When enabled, the client first asks for
`GET /api/auth/public-key`. It prepares a fresh AES-256-GCM key and 12-byte
IV, encrypts the fields with a timestamp and request ID, and wraps the AES
key with RSA-OAEP using SHA-256. The outgoing fields are `keyId`,
`encryptedKey`, `iv` and `encryptedData`.

**Keep the flag off with this backend.** The key request would fail and the
frontend would stop submission. Server decryption and replay checks are
pending. A request ID alone cannot prevent reuse. Even after integration,
HTTPS and bcrypt will still serve their separate purposes.

## 4. Where the token lives and how it expires

| Event | What the application does |
| --- | --- |
| Issue | `jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: '7d' })` creates an HS256 token with user ID, issued-at and expiration claims. Its payload is readable. The signing secret stays on the server. |
| Save | Frontend `src/context/AuthContext.jsx` calls `localStorage.setItem('token', token)` and keeps the user object in React state. No token row or session cookie is created. |
| Send | Frontend `src/api/axios.js` attaches `Authorization: Bearer <token>` when a token exists, except on the public-key request. |
| Verify | [requireAuth](src/middleware/auth.js) verifies the HS256 signature and expiration, checks the user ID is a positive 32-bit signed integer and assigns `req.userId`. Missing, invalid or expired tokens return 401. |
| Refresh the page | Local storage survives reloads. React calls `GET /api/auth/me` to reload the user from PostgreSQL. A missing account returns 401. |
| Expire | A 401 for the current bearer token outside login and signup clears the stored token and redirects to login. There is no automatic token refresh. |
| Log out | React removes `token` and clears the user state. A previously copied token may remain valid until expiry. There is no server-side revocation. |

**Security trade-off** — JavaScript running on the frontend origin can read
local storage. An XSS flaw could expose a bearer token. Treat the token like
a credential. Never paste it into tickets, screenshots or online decoders.

## 5. Authentication versus authorization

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
| Relational modeling | A user has at most one profile and can have many resumes, roadmaps and chat messages. Roadmaps contain weeks and goals. | [Seven Prisma models](prisma/schema.prisma) |
| Migrations | Two migrations create the initial schema and add the user role. Client generation updates the JavaScript database client independently. | [Migration history](prisma/migrations) |
| File handling | Multer accepts private PDF/DOCX uploads. The route validates files, extracts text and allows analysis retries without exposing raw text or file paths in the public response. | [Resume routes](src/routes/resume.js) |
| Idempotency | A goal PATCH takes an explicit `completed` boolean. Repeating the same update preserves its completion time. | [Roadmap routes](src/routes/roadmap.js) |
| Transactions | Chat saves the question and reply together after successful inference. A failed AI call leaves no unmatched question. | [Chat routes](src/routes/chat.js) |
| Provider fallback | The router skips missing keys and tries the next configured provider on rate limits. Chat and text generation use Gemini, OpenRouter and Groq in order. | [Model router](src/lib/modelRouter.js) |
| Tool calling | The model can request profile, resume, roadmap or chat summaries. The router supplies the authenticated user ID. This is a custom executor. Standard MCP and RAG remain pending. | [Executor](mcp/executor.js) |
| Specialized agents | Job readiness, daily planning, career paths and mock interviews call Gemini directly. The routes return 503 without its key. | [Agent routes](src/routes/agents.js) |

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

### Template for each future phase

Update the current explanations above, then append a dated entry with:

- Phase name, date or revision and the problem addressed
- Concepts introduced and how a real request uses them
- Changed files, endpoints, storage, migrations and frontend requirements
- Security decisions, trade-offs and failure behavior
- Automated, local integration and live-provider results listed separately
- Manual checks, expected outcomes and remaining work
