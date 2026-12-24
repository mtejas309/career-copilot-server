# Phase 1 — Security and integration reliability

## Changes
- Scope roadmap goal reads and updates to the authenticated owner through the parent roadmap; PATCH now requires an explicit boolean `completed` and repeated identical requests preserve the completion timestamp.
- Keep resume uploads private (no static public mount), hide raw text and filesystem paths in public API responses and remove paths from admin details. Validate file signatures, size and extracted text; clean up failed uploads. Add authenticated `POST /api/resume/retry`.
- Reject malformed authentication, profile, chat and interview inputs. Require an HS256 JWT with a valid user ID. Introduce bounded, single-instance in-memory rate limits, an exact CORS allowlist, response headers and centralized safe HTTP errors.
- Store user and assistant chat messages transactionally on successful inference; failures no longer persist unmatched questions.
- Fix interview summary mapping for question strings.
- Add `.env.example` with placeholders, seven regression tests with mock database/model boundaries, and a CI workflow for installing dependencies, running tests and validating Prisma.
- No schema migration or new dependency required.

## Setup and compatibility
For local PostgreSQL on Node 24, configure a private `.env.local` with a loopback DATABASE_URL and a separate JWT_SECRET of at least 32 bytes. Run `npm run start:local`. This binds to 127.0.0.1 and loads that file instead of .env. Set `$env:LOCAL_PORT = '3001'` in PowerShell if port 3000 is occupied. Leave AI keys empty in both the file and shell for offline testing. Gemini-only agents return 503 without a key. Regular `npm start` still uses .env.

Copy `.env.example` into a private local `.env` and configure an authorized database/AI provider; generate a new strong JWT_SECRET of at least 32 bytes. Rotating the secret invalidates prior login tokens. Configure CORS_ORIGINS for actual client origins (including preview ports).
Merge/deploy the matching frontend Phase 1 changes together with this branch because PATCH /api/roadmap/goals/:id changed its contract.

## Test evidence
All eight tests passed on Node 24, including the new missing-key agent checks. The suite uses mocked database and model boundaries.

Separate HTTP checks against local PostgreSQL passed for registration, duplicate email, login, identity, profile validation and persistence, two-user isolation, admin denial and missing-key chat and agent responses. Failed chat left history empty. Both configured databases reported both migrations applied. Real document parsing and live AI responses remain unverified.

## Remaining work
Distributed rate limit, secure revocable sessions, audit logs, file cleanup/retention, malware scanning, robust parser isolation (signature check alone is not sufficient), production storage, validated AI outputs, unified providers, timeouts and bounded tool loops. Interview persistence, RAG, standard MCP, and orchestration remain future phases.
