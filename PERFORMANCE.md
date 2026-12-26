# Phase 10 performance report

## What changed

On 26 December 2026, a test account with 2,000 chat messages opened AI Mentor. The existing client requested the entire conversation. Both the dashboard assistant and full page now request 41 rows, display 40 and use the extra row to decide whether to show Load older messages.

The chronological order is (created_at, id). The first read walks the existing owner, time and ID index backwards. Subsequent reads seek before the oldest displayed message. Both the anchor lookup and the outer query filter by authenticated account. An invalid cursor format returns 400. A deleted or inaccessible cursor returns an empty array. A new message arriving later cannot shift an older page. The previous full-array and offset options remain available for existing callers.

The resume repository skips private raw text on ordinary analysis and roadmap reads. Retry and resume workflows request it explicitly. This cuts the database payload for those reads. The HTTP analysis response is unchanged. It would be misleading to attribute all endpoint latency improvements to that projection since each timed round mixes three endpoints.

## Run the checks

Use Node 24 and install dependencies in both projects. Run these commands from the backend root.

- `npm test` runs the backend suite with fixtures.
- `npm run test:performance` creates an independent, stateless Prisma Dev instance on ephemeral ports, applies the SQL migration files and starts the Express app on loopback. It never reads the application's database URL as the target. No provider or paid service is needed.
- `npm run test:performance -- --legacy` measures the old full-history request against current code. This only switches the chat request. The original baseline below also predates the resume projection.
- `npm run test:isolated` uses the same in-memory setup for the Chrome journey. Start the frontend at localhost port 5173 with login encryption enabled and install Chrome first. The journey uses synthetic users and simulated AI.
- Run `npm run check` in the frontend project to test the production build, logic, UI and browser journeys. Its Playwright server uses port 5174.

The runner uses the installed Prisma Dev package as an explicit development dependency. Its embedded PostgreSQL engine may print an experimental SQLite warning from the development tooling. Check the exit status. This is a local test, not a hosted capacity estimate.

## Measurements

The harness seeds one account, a valid session, 2,000 fixed-size chat messages and a 95,000-character resume. It warms up with 12 requests and measures 90 requests per level, split evenly between chat, analysis and career analytics. Elapsed time includes transfer to the local client through response body consumption. Each request has a 10-second timeout. Each endpoint has 30 observations per level. The p95 is the 29th sorted observation. Reported bytes are uncompressed response bodies.

| Concurrent requests | Original chat p95 | Updated chat p95, run 1 | Updated chat p95, run 2 | Original mixed requests/s | Updated requests/s, runs 1 and 2 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 94.33 ms | 8.53 ms | 12.21 ms | 34 | 147 and 105 |
| 6 | 133.48 ms | 32.75 ms | 42.64 ms | 51 | 247 and 198 |
| 16 | 379.26 ms | 67.45 ms | 102.36 ms | 54 | 291 and 194 |

The initial chat response shrank from 668,787 to 13,759 bytes, about 97.9%. The smaller request covers the initial view. Reading every older message still requires additional requests. The index plan for the 41-row query showed an Index Scan. The 106-byte resume response and 81-byte analytics response were unchanged. At concurrency 16 their p95 times were 336.01 and 336.13 ms originally, 58.12 and 63.46 ms in the first optimized run, then 96.96 and 99.40 ms in the second.

All 270 timed requests per run passed response checks. A separate burst of 32 requests on the second run followed 282 successful requests in the same minute. The existing 300-per-minute limit admitted 18 more and returned 14 expected 429 responses with Retry-After. This checks controlled backpressure. It does not establish a maximum sustainable throughput.

## Decisions and limitations

- No new index, Redis cache or background worker was justified. The existing index supported the bounded query. The shared frontend query cache handles reuse and invalidation. The UI still retains previously loaded messages when users explicitly request more pages.
- The two optimized runs show timing variation. Repeat on staging with representative account mixes before setting a production service target. The test excludes WAN latency, Neon cold starts and live AI response time.
- During setup, a local Prisma Dev process routed different database names to the same template database. Two synthetic benchmark accounts were removed after checking their IDs, creation times and exact fixture properties. Their message count was verified as zero afterwards. The final runner creates an independent stateless server and checks for an empty schema before applying migrations. No hosted data was used for the benchmark.
