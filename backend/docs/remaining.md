# Backend audit: remaining work (API `/api/v1`)

Status as of 2025-09-22. Auth is Hanko-based via middleware; protected routes are team-scoped. Below lists mocked, placeholder, or missing behaviors. Document reflects latest changes: comprehensive team management (CRUD, invites, join, switching, delete with cascades), owner role enforcement, project member management with roles, owner information in project listings, frontend permission-based UI, and team-based access control for project URLs.

Legend
- Mocked: synthetic data or hard-coded behavior
- Placeholder: minimal stub (e.g., 200/204 without side effects)
- Minimal: implemented but missing validations, permissions, or side effects

## Auth & Identity
Implemented
- GET /auth/me — Minimal: returns profile from Hanko claims and current `teamId` (nullable when not selected). TeamScope allows this endpoint without a selected team.
- POST /auth/logout — Placeholder: returns 204; no session invalidation beyond Hanko cookie lifecycle.
- Persist/lookup users in DB (upsert on first auth; map Hanko subject/email to user record). ✅ 2025-10-08
- Enrich profile: avatar sync, display name derivation rules, additional fields returned by `/auth/me`. ✅ 2025-10-08

Remaining
- (none)

Cross-cutting
- Roles/permissions model: Implemented for teams and enforced on project/video mutations (owner/member rules). ✅ 2025-10-08
- Auditing/analytics: Missing (no request-level or share-level analytics beyond logs).

## Team context & membership
Implemented
- Hanko session middleware and TeamScope middleware enforce an active team for protected routes (except `/auth/me`, `/teams/join/*`, and team creation).
- GET /teams — List teams for current user.
- POST /teams — Create team (adds creator as owner member).
- PATCH /teams/:teamId — Update team properties (name, icon, type; owner-only).
- DELETE /teams/:teamId — Delete team (owner-only; cascades to members, selections, invites, projects, videos).
- POST /teams/:teamId/members — Invite members (owner-only; creates TeamInvite with unique token + 24h expiry; no email delivery).
- GET /teams/:teamId/members — List members (with roles).
- DELETE /teams/:teamId/members/:userId — Remove member (self or owner-only for others; preserves videos/projects).
- POST /teams/switch — Switch active team (validates membership).
- GET /teams/invitecode/:teamId — Generate/retrieve invite code (owner-only; team-specific).
- POST /teams/join/:code — Join via invite token (validates expiry; upserts membership; cleans up expired invites).
- GET /teams/info/:code — Preview team info by code (for UI).
- Owner role enforcement: mutations restricted to owners; "admin" migrated to "owner".
- Simplified membership: one TeamMember record per user-team; unique constraints prevent duplicates.
- Invite scoping: codes are team-specific; expiry handling with 410 Gone.

Remaining / Improvements
- Data hygiene: additional indexes on TeamMember (team_id, user_id unique); TeamInvite cleanup. ✅ 2025-10-08

## Projects
Implemented (team-scoped)
- CRUD: /projects (list/create), /projects/:slug (get/patch/delete).
- Members: list/add/remove with role support (owner/member).
- GET /projects — Returns projects with owner information (ownerId, ownerName) for permission checks.
- Thumbnails: POST /projects/:slug/thumbnail — Upload project thumbnail with automatic resizing (400x400px max) and JPEG compression; stores as base64 data URL.
- PATCH /projects/:slug — Supports thumbnailUrl: null for removal.
- Role enforcement: UI prevents non-owners from editing/deleting; backend validation enforced server-side. ✅ 2025-10-08
- Team-based access control: GET /projects/:slug returns 404 when project doesn't exist in current team context.
- Backend owner validation guards update/delete/member/thumbnail actions. ✅ 2025-10-08

Remaining / Improvements
- Creator linkage: on create, add creator as ProjectMember (owner) - implemented.
- Validation: ensure slug uniqueness within team (composite unique (team_id, slug)); prevent collisions. ✅ 2025-10-08
- Delete behavior: cascades (videos, sharelinks, members) and storage cleanup. ✅ 2025-10-08
- Add members: resolve emails to users when possible; dedupe; role handling and validation - implemented with userIds. ✅ 2025-10-08

## Videos
Implemented (team-scoped)
- List, create, get, patch, delete.
- Comments, captions, transcript endpoints exist.
- Mutations enforce project membership (create/update) and owner deletes. ✅ 2025-10-08
- Create validation: enforce quota/limits for uploads (project existence now verified). ✅ 2025-10-08
- Cleanup on delete: remove captions, sharelinks, and storage objects. ✅ 2025-10-08

Remaining / Improvements
- Processing lifecycle: real state transitions and background jobs (ingest, transcode, thumbnail, transcript).

### Upload & Processing
- Initiate/parts/complete/abort — Implemented with real storage integration (local/S3). ✅ 2025-10-08
- Status — Implemented with simulated processing progress and state transitions. ✅ 2025-10-08

### Streaming & Delivery
- /videos/:id/stream (GET/HEAD) — Implemented with byte-range support and storage-backed delivery. ✅ 2025-10-08
- /videos/:id/download — Implemented with storage-backed attachment response. ✅ 2025-10-08
- /videos/:id/thumbnail — Implemented (cache + fallback); real storage fetch works when present.

### Interactions & Metrics
- POST /videos/:id/views — Implemented with deduplication and persistence. ✅ 2025-10-10
- Aggregated metrics endpoints — Implemented (/videos/:id/metrics). ✅ 2025-10-10

### Comments
- List/add/delete — Implemented with authorship attribution. ✅ 2025-10-10

### Captions & Transcript
- GET /videos/:id/captions — List caption tracks (read-only). ✅ 2025-10-10
- GET /videos/:id/captions/:trackId/file — Serve caption files from storage (read-only). ✅ 2025-10-10
- GET /videos/:id/transcript — Derive plain text from WebVTT caption files with segments. ✅ 2025-10-10

Remaining / Improvements
- Caption generation during video processing (to be implemented in processing pipeline).
- Caption deletion will be handled via video deletion cascade.
- Language validation and constraints for captions.
- Support for multiple language tracks per video.

## Share Links
Implemented
- Video share links:
  - Create/list: video uploader or project owner. ✅ 2025-10-12
  - Revoke: video uploader or project owner (team-scoped). ✅ 2025-10-12
- Project share links:
  - Create/list/revoke: project owners only (team-scoped). ✅ 2025-10-12
- Public resolve (no auth):
  - GET /share/:id/video — returns video details with public media URLs.
  - GET /share/:id/videos — returns project video list with public media URLs (includes public stream/download in response).
  - Public media endpoints for share links:
    - /share/:id/video/(thumbnail|stream|download)
    - /share/:id/videos/:videoId/(thumbnail|stream|download)
- Expiration support: share links can have optional expiration timestamps. ✅ 2025-10-12
- Password protection: share links can be password-protected (bcrypt hashed). ✅ 2025-10-12
- Analytics tracking: view counts and last viewed timestamps tracked per share link. ✅ 2025-10-12
- Expired/revoked links return 410 Gone status. ✅ 2025-10-12

Remaining / Improvements
- Password verification on share link access (backend supports it, needs frontend integration).
- Enhanced analytics: track individual access events (user agents, IPs, timestamps) in separate table.

## Me
- GET /me/quota — Implemented: returns real video count and configurable limits. ✅ 2025-10-08
- GET /me/projects — Minimal: team-scoped and membership-based.

## Data model & constraints
Implemented
- team_id fields on Project, Video, ShareLink.
- TeamInvite model with token, expiry, accepted timestamps.
- TeamMember simplified to one record per user-team.
- Cascades for team delete (members, selections, invites, projects, videos).
- Composite keys and foreign keys:
  - Project unique (team_id, slug). ✅ 2025-10-08
  - Video.team_id FK to Team; Video.project_slug FK aligned to Project within same team. ✅ 2025-10-08
  - ShareLink.team_id FK and owner scoping. ✅ 2025-10-08
- Additional cascades for project/video deletes. ✅ 2025-10-08

Remaining / Improvements
- (none)

## Observability & Docs
Implemented
- Swagger: docs compile; added concrete types for `/auth/me`, public share list, uploads request/response, etc.
- ✅ 2025-10-13: Replaced all `gin.H` responses with strongly-typed structs (30+ types added to docs_types.go).
- ✅ 2025-10-13: Type-safe responses for teams, projects, videos, sharelinks, comments, transcripts, multipart uploads.
- ✅ 2025-10-13: Structured audit logging using slog for all key actions:
  - Team operations: create, update, delete, member add/remove, invite creation, join, switch
  - Project operations: create, update, delete, member add/remove, thumbnail upload
  - Video operations: create, update, delete, upload complete, state changes
  - Share link operations: create, revoke, access events
  - Comment operations: create, delete

Remaining / Improvements
- (none - observability improvements complete)

## Tests
Implemented
- Router tests aligned with Hanko auth via mock validator; team selection and membership seeded; updated for team endpoints (CRUD, invites, join, delete).

Remaining / Improvements
- Add tests for team endpoints (ListMyTeams, JoinTeam, Invite responses) and share revoke scoping by team.
- Add permission tests (owner-only operations) once roles are introduced.

