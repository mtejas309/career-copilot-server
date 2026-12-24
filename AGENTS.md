# Backend phase documentation

When completing a development phase or fixing a reported phase bug, update
[BACKEND_NOTES.md](BACKEND_NOTES.md) in the same change. Revise the current
behavior sections and append a phase entry using the template at the end.
Check the actual implementation on both sides of any changed API contract.
Distinguish source review, mocked tests, real integration checks and pending
work. Keep historical results dated or tied to a revision. Never include
credentials, real tokens, private keys or personal data in the notes.

## Phase progression

For the active backend roadmap, verify each phase, fix regressions, document
the evidence and commit locally on a separate branch before continuing directly
to the next phase through Phase 11. Do not wait for routine manual approval
between phases. Keep the existing approval rules for publishing and merging.
Preserve user work and existing records. Distinguish local migrations from
hosted rollout and keep later user instructions authoritative.
