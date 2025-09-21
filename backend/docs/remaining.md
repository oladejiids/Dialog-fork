# Backend audit: remaining work (API `/api/v1`)

Status as of 2025-09-18. Auth is Hanko-based via middleware; protected routes are team-scoped. Below lists mocked, placeholder, or missing behaviors. Document reflects latest changes: team invites + join, public share media routes, Swagger types (including /auth/me), router tests updated, and TeamScope relaxed for /auth/me.

Legend
- Mocked: synthetic data or hard-coded behavior
- Placeholder: minimal stub (e.g., 200/204 without side effects)
- Minimal: implemented but missing validations, permissions, or side effects

## Auth & Identity
Implemented
- GET /auth/me — Minimal: returns profile from Hanko claims and current `teamId` (nullable when not selected). TeamScope allows this endpoint without a selected team.
- POST /auth/logout — Placeholder: returns 204; no session invalidation beyond Hanko cookie lifecycle.

Remaining
- Persist/lookup users in DB (upsert on first auth; map Hanko subject/email to user record).
- Enrich profile: avatar sync, display name derivation rules, additional fields.

Cross-cutting
- Roles/permissions model: Missing (no admin/owner checks across projects/teams).
- Auditing/analytics: Missing (no request-level or share-level analytics beyond logs).

## Team context & membership
Implemented
- Hanko session middleware and TeamScope middleware enforce an active team for protected routes (except `/auth/me`).
- GET /teams — List teams for current user.
- POST /teams — Create team (adds creator as owner member).
- POST /teams/:teamId/members — Invite by email (Minimal: creates TeamInvite with token + 24h expiry; no email delivery).
- GET /teams/:teamId/members — List members (Minimal: no permission checks, paging, or roles filtering).
- POST /teams/switch — Switch active team (validates team exists and membership).
- POST /teams/join — Join via invite token (validates expiry; upserts membership; marks invite accepted; cleans up expired invites).

Remaining / Improvements
- GET /teams/:teamId — Read team details.
- PATCH /teams/:teamId — Update team (name, settings).
- DELETE /teams/:teamId — Delete team (and cascade rules).
- DELETE /teams/:teamId/members/:userId — Remove member.
- Invite workflow: resend/revoke tokens; email delivery hooks; dedupe invites; optional message.
- Permission checks: restrict invites/updates to team admins/owners.
- Data hygiene: unique constraints on (team_id, email) for TeamMember; additional indexes.

## Projects
Implemented (team-scoped)
- CRUD: /projects (list/create), /projects/:slug (get/patch/delete).
- Members: list/add/remove.

Remaining / Improvements
- Ownership/role enforcement: restrict mutations to project admins/owners.
- Creator linkage: on create, add creator as ProjectMember (owner).
- Validation: ensure slug uniqueness within team (composite unique (team_id, slug)); prevent collisions.
- Delete behavior: cascades (videos, sharelinks, members) and storage cleanup.
- Add members: resolve emails to users when possible; dedupe; role handling and validation.

## Videos
Implemented (team-scoped)
- List, create, get, patch, delete.
- Comments, captions, transcript endpoints exist.

Remaining / Improvements
- Create validation: verify target project exists in current team; enforce quota/limits.
- Permissions: restrict updates/deletes to project members/roles.
- Processing lifecycle: real state transitions and background jobs (ingest, transcode, thumbnail, transcript).
- Cleanup on delete: remove captions, sharelinks, and storage objects.

### Upload & Processing
- Initiate/parts/complete/abort — Placeholders (no object storage or presigned URLs).
- Status — Mocked (synthetic progress only).

### Streaming & Delivery
- /videos/:id/stream (GET/HEAD) — Placeholders (no range/byte-range support).
- /videos/:id/download — Placeholder.
- /videos/:id/thumbnail — Implemented (cache + fallback); real storage fetch works when present.

### Interactions & Metrics
- POST /videos/:id/views — Mocked (ack only; counters not persisted).
- Aggregated metrics endpoints — Missing.

### Comments
- List/add/delete — Minimal (no authorship attribution, moderation, or rate limiting).

### Captions & Transcript
- List/add/delete captions — Minimal (no storage validation; no language constraints).
- Transcript — Mocked (empty response).

## Share Links
Implemented
- Create/list for videos and projects (team-scoped in create/list).
- Revoke by ID.
- Public resolve (no auth):
  - GET /share/:id/video — returns video details with public media URLs.
  - GET /share/:id/videos — returns project video list with public media URLs (includes public stream/download in response).
  - Public media endpoints for share links:
    - /share/:id/video/(thumbnail|stream|download)
    - /share/:id/videos/:videoId/(thumbnail|stream|download)

Remaining / Improvements
- Permissions: only owners/admins should create/list/revoke.
- Revoke: enforce team ownership on ID (currently by ID without team filter).
- Expiration/password/limits for share links.
- Analytics: track resolves/views per share link.

## Me
- GET /me/quota — Mocked.
- GET /me/projects — Minimal: team-scoped and membership-based.

## Data model & constraints
Implemented
- team_id fields on Project, Video, ShareLink.
- TeamInvite model with token, expiry, accepted timestamps.

Remaining / Improvements
- Composite keys and foreign keys:
  - Project unique (team_id, slug).
  - Video.team_id FK to Team; Video.project_slug FK aligned to Project within same team.
  - ShareLink.team_id FK and owner scoping.
- Cascades for deletes (project → videos/sharelinks/members; video → captions/comments/sharelinks).

## Observability & Docs
Implemented
- Swagger: docs compile; added concrete types for `/auth/me`, public share list, uploads request/response, etc.

Remaining / Improvements
- Add more concrete schemas for responses where we return `gin.H` (e.g., enriched video/project detail).
- Structured audit logs for key actions (create/delete, invites, share events).

## Tests
Implemented
- Router tests aligned with Hanko auth via mock validator; team selection and membership seeded.
- Sharelinks tests updated to team-aware and public resolve paths.

Remaining / Improvements
- Add tests for team endpoints (ListMyTeams, JoinTeam, Invite responses) and share revoke scoping by team.
- Add permission tests (admin-only operations) once roles are introduced.

