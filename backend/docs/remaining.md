# Remaining and Mocked Endpoints (audit)

Scope: backend API under prefix `/api/v1` as registered in `backend/internal/router/router.go`. This file lists endpoints that are currently mocked, stubbed (placeholders), or implemented but still missing key behavior (auth, validation, permissions, persistence, etc.).

Legend:
- Mocked: returns synthetic data or uses fake auth without real verification
- Placeholder: minimal stub (often just 200/204) without real functionality
- Minimal: implemented but missing important pieces (auth, validation, side effects)

Updated: 2025-09-18

## Auth
- POST /api/v1/auth/exchange-google-token — Mocked (no Google verification, no real JWT issuance/persistence)
- GET /api/v1/auth/me — Mocked (hard-coded profile; not tied to token)
- POST /api/v1/auth/logout — Placeholder (returns 204; no token revocation/blacklist)

Cross-cutting gaps:
- No JWT/auth middleware; `currentUserID()` is mocked in handlers.
- No roles/permissions model applied across routes.

## Me
- GET /api/v1/me/quota — Mocked (static numbers; no real accounting)
- GET /api/v1/me/projects — Minimal (depends on mocked user ID; no real auth context)

## Teams
- GET /api/v1/teams/:teamId/members — Minimal (no permission checks)
- Missing (not implemented):
  - GET /api/v1/teams — list teams
  - POST /api/v1/teams — create team
  - GET /api/v1/teams/:teamId — get team
  - PATCH /api/v1/teams/:teamId — update team
  - DELETE /api/v1/teams/:teamId — delete team
  - POST /api/v1/teams/:teamId/members — add member
  - DELETE /api/v1/teams/:teamId/members/:userId — remove member
  - Team invites (issue/accept/resend/revoke)

## Projects
- GET /api/v1/projects — Minimal (no auth filtering)
- POST /api/v1/projects — Minimal (no owner linkage; duplicate slug/validation handling limited)
- GET /api/v1/projects/:slug — Minimal (no permission enforcement)
- PATCH /api/v1/projects/:slug — Minimal (no permission enforcement; limited validation)
- DELETE /api/v1/projects/:slug — Minimal (no cascade cleanup/constraints)
- Members:
  - GET /api/v1/projects/:slug/members — Minimal (no permission filtering)
  - POST /api/v1/projects/:slug/members — Minimal (emails accepted; no user resolution/dedupe; role handling shallow)
  - DELETE /api/v1/projects/:slug/members/:userId — Minimal (no validation/permissions)
- Share links:
  - POST /api/v1/projects/:slug/sharelinks — Minimal (validation/permissions)
  - GET /api/v1/projects/:slug/sharelinks — Minimal (validation/permissions)

## Videos
- GET /api/v1/videos — Minimal (filters OK; no access control or uploader attribution)
- GET /api/v1/projects/:slug/videos — Minimal (same as above)
- POST /api/v1/videos — Minimal (no project existence/ownership/quota checks)
- GET /api/v1/videos/:id — Minimal (no permission checks)
- PATCH /api/v1/videos/:id — Minimal (no permission checks; limited validation)
- DELETE /api/v1/videos/:id — Minimal (no permission checks; no cleanup)

### Upload & Processing
- POST /api/v1/videos/:id/uploads/multipart/initiate — Placeholder (no storage integration)
- POST /api/v1/videos/:id/uploads/multipart/parts — Placeholder (no presigned URLs)
- POST /api/v1/videos/:id/uploads/multipart/complete — Placeholder (no finalization/ETag assembly)
- POST /api/v1/videos/:id/uploads/multipart/abort — Placeholder (no cleanup)
- GET /api/v1/videos/:id/status — Mocked (synthetic progress; no pipeline)

### Streaming & Delivery
- GET /api/v1/videos/:id/stream — Placeholder (returns 200; no Range/content handling)
- HEAD /api/v1/videos/:id/stream — Placeholder (returns 200)
- GET /api/v1/videos/:id/download — Placeholder (returns 200; no bytes)
- GET /api/v1/videos/:id/thumbnail — Implemented (cache + fallback) — OK

### Interactions & Metrics
- POST /api/v1/videos/:id/views — Mocked (ack only; no persistence/aggregation)
- Metrics endpoints (e.g., aggregated views/comments/shares) — Missing

### Comments
- GET /api/v1/videos/:id/comments — Minimal (no auth/moderation)
- POST /api/v1/videos/:id/comments — Minimal (no authorship from real user; no moderation/rate limits)
- DELETE /api/v1/videos/:id/comments/:commentId — Minimal (no permission checks)

### Captions & Transcript
- GET /api/v1/videos/:id/captions — Minimal (no permission checks)
- POST /api/v1/videos/:id/captions — Minimal (accepts file; not validated/persisted to storage robustly)
- DELETE /api/v1/videos/:id/captions/:trackId — Minimal (no permission checks)
- GET /api/v1/videos/:id/transcript — Mocked (placeholder empty transcript)

## Share Links
- POST /api/v1/videos/:id/sharelinks — Minimal (no permission checks)
- GET /api/v1/videos/:id/sharelinks — Minimal (no permission checks)
- POST /api/v1/projects/:slug/sharelinks — Minimal (no permission checks)
- GET /api/v1/projects/:slug/sharelinks — Minimal (no permission checks)
- DELETE /api/v1/sharelinks/:id — Minimal (no permission checks)

Public resolve:
- GET /api/v1/share/:id/video — Minimal (no analytics/logging; basic response)
- GET /api/v1/share/:id/videos — Minimal (same; includes thumbnail fallback)

## Additional gaps (not endpoints)
- Auth middleware (JWT verification), user persistence/upsert, and context propagation
- Roles/permissions (project/team scoped) and enforcement
- Quota accounting & enforcement on uploads/creation
- Processing pipeline (state transition from processing→ready, thumbnails, transcripts, etc.)
- User directory/search endpoints for member invites/autocomplete
- Activity/analytics endpoints (views timeline, share analytics)
- API base path/doc consistency: code uses `/api/v1`, some docs reference `/api`

