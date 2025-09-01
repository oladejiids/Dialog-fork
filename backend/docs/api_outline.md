## REST API outline (proposal)

High-level list of endpoints inferred from the current frontend. This is only an outline for confirmation. After you confirm, I’ll add detailed request/response schemas, auth, and error shapes.

Base URL: /api
Auth: Bearer token (exchanged from Google OAuth token) — see Auth section

### Auth & profile
- POST /auth/exchange-google-token — exchange Google OAuth access token for a first-party session/JWT
- GET /auth/me — current user profile (name, email, avatar)
- POST /auth/logout — revoke current session

### Teams (orgs) & membership
- GET /teams — list teams the user belongs to (for team switcher)
- POST /teams — create a team
- GET /teams/{teamId} — team details
- PATCH /teams/{teamId} — update team
- DELETE /teams/{teamId} — delete team
- GET /teams/{teamId}/members — list team members
- POST /teams/{teamId}/members — add member(s) by email/invite
- DELETE /teams/{teamId}/members/{userId} — remove member
- POST /teams/{teamId}/invites — create invite link(s)
- POST /teams/{teamId}/invites/{token}/accept — accept invite

### Quota & usage
- GET /me/quota — user-level quota/usage (matches sidebar “Quota” concept)

### Projects
- GET /projects — list projects (optionally scoped by team via header or query)
- POST /projects — create a project
- GET /projects/{slug} — get project
- PATCH /projects/{slug} — update project (name, description, icon, thumbnail)
- DELETE /projects/{slug} — delete project
- GET /projects/{slug}/members — list project members (members modal in UI)
- POST /projects/{slug}/members — add member(s) immediately (no invite/accept flow)
- DELETE /projects/{slug}/members/{userId} — remove member
- GET /projects/{slug}/videos — list videos for project (supports q, from, to, sort) — each item includes state: ready|processing

### Membership shortcuts (for sidebar)
- GET /me/projects — list projects the current user is a member of (used to populate sidebar)

### Videos — listing, search, detail
- GET /videos — list all accessible videos (supports: q, from, to, sort=date|views|comments|shares|title, projectSlug) — each item includes state: ready|processing
- GET /videos/{id} — get single video (title, status, project, metrics, media URLs)
- PATCH /videos/{id} — update metadata (title, description, project)
- DELETE /videos/{id} — delete video

### Videos — upload & processing
- POST /videos — initiate a new video (title, projectSlug); returns video id and storage upload contract
	- Response may include: presignedUrl OR multipart session OR tus endpoint
- POST /videos/{id}/complete — finalize after storage upload, enqueue processing
- GET /videos/{id}/status — processing status (queued, processing, ready, failed)
- GET /videos/{id}/thumbnail — primary thumbnail (or include in GET /videos/{id})
- GET /videos/{id}/stream — HLS/DASH manifest URL (or include in GET /videos/{id})
- GET /videos/{id}/download — downloadable original/MP4 when allowed

### Video interactions (views, comments, shares)
- POST /videos/{id}/views — register a view (idempotent per session/device where possible)
- GET /videos/{id}/comments — list comments
- POST /videos/{id}/comments — add comment
- DELETE /videos/{id}/comments/{commentId} — remove comment (owner/moderator)
- POST /videos/{id}/share-links — create a share link (if private sharing is allowed)
- DELETE /videos/{id}/share-links/{shareId} — revoke share link

### Captions & transcripts
- GET /videos/{id}/captions — list caption tracks
- POST /videos/{id}/captions — upload caption track (VTT/SRT)
- DELETE /videos/{id}/captions/{trackId} — remove caption track
- GET /videos/{id}/transcript — get transcript (if generated)

### Activity, analytics, and search (future placeholders in UI)
- GET /activity — activity feed
- GET /summaries — video summaries
- GET /goals — goals
- GET /analytics — usage/engagement analytics

Notes
- The frontend currently mocks data; filters in gallery use q, from, to, sort. Endpoints above include these.
- Upload UX appears in header and gallery pages; the API proposes an initiate/complete flow and storage presign, not raw file POST.
- Members modals/menus suggest per-project membership management; team-level endpoints support team switcher. Quotas are user-level only.
- Project membership is immediate upon POST /projects/{slug}/members; there is no separate invite accept step. Sidebars should use GET /me/projects on sign-in.

Please confirm this outline. After confirmation, I’ll enrich this doc with detailed schemas (requests/responses), auth requirements, error formats, and pagination/filtering contracts per endpoint.
