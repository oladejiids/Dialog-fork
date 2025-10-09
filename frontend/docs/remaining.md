# Frontend audit: remaining work (API integrations)

Status as of 2025-10-10. Frontend is React/TypeScript/Vite with shadcn/ui. Below lists API endpoints that are available but not yet integrated into the UI. Team management is fully hooked up; project member management with roles and permissions is implemented; team-based access control for project URLs is now enforced; project creation and owner settings flows are complete; focus shifts to videos, shares, and remaining project features.

Legend
- Implemented: API calls exist in components and UI reflects data.
- Not Implemented: Endpoints exist but no frontend integration.
- Partial: Some endpoints hooked but incomplete.

## Auth & Identity

Implemented
- GET /auth/me — Used in AuthContext for profile and teamId; updates on team switch.
- POST /auth/logout — Used in AuthContext for logout flow.
- Auth surfaces (header, sidebar, settings) render avatar, full name, and email from the enriched `/auth/me` payload and cache it locally for quick restores.

Remaining
- None — ready for next milestone.

## Team context & membership

Implemented
- All team endpoints fully integrated:
  - GET /teams — Lists teams in team-switcher.
  - POST /teams — Create team modal in team-switcher.
  - PATCH /teams/:teamId — Edit team modal.
  - DELETE /teams/:teamId — Delete team with confirmation.
  - POST /teams/:teamId/members — Invite members (generates QR/code).
  - GET /teams/:teamId/members — Lists members with roles.
  - DELETE /teams/:teamId/members/:userId — Remove member (owner-only).
  - POST /teams/switch — Switches active team; auto-switches on leave/delete.
  - GET /teams/invitecode/:teamId — Generates invite code for QR.
  - POST /teams/join/:code — Joins team via code.
  - GET /teams/info/:code — Previews team info in join modal.
- UI includes modals for create/edit/delete, join with preview, member management, QR invites.

Remaining
- Email invites: UI for resend/revoke if backend adds email delivery.
- Team settings page: expand beyond modal for advanced config.

## Projects

Implemented
- GET /projects — Fetch and display project list with owner information (ownerId, ownerName).
- POST /projects — Create project modal with required-field checks, slug uniqueness validation, and thumbnail preview/upload.
- GET /projects/:slug — Project detail page (members modal).
- PATCH /projects/:slug — Edit project details (owner-only).
- DELETE /projects/:slug — Delete project with confirmation (owner-only).
- GET /projects/:slug/members — List project members with roles.
- POST /projects/:slug/members — Add members to project.
- DELETE /projects/:slug/members/:userId — Remove member from project (owner cannot be removed).
- Role-based permissions: hide/show edit/delete UI based on ownership.
- Member role display: shows "owner" or "member" for each project member.
- Thumbnails: Upload, display, and remove project thumbnails with preview and persistence across page refreshes.
- Dynamic project loading: Video upload modals load projects from API instead of using hardcoded options.
- Team-based access control: Project URLs (/projects/:slug) return 404 when accessed in wrong team context.
- Project settings route at `/projects/:slug/settings` lets owners edit name, description, icon, and thumbnails with the same validation rules.

Remaining
- Permissions: backend validation for owner-only operations.
- Sorting & filtering: enhance projects index with search/sort controls once APIs are available.

## Videos

Implemented
- GET /videos — List all videos (integrated in video gallery pages). ✅ 2025-10-08
- GET /projects/:slug/videos — List project videos (integrated in project video pages). ✅ 2025-10-08
- Video gallery data flows with loading and empty states. ✅ 2025-10-08

Not Implemented
- POST /videos — Create/upload video (need upload UI with progress). ✅ 2025-10-10
- GET /videos/:id — Video detail in video-detail.tsx (currently static). ✅ 2025-10-10
- PATCH /videos/:id — Edit video metadata (title only, description is AI-generated). ✅ 2025-10-10
- DELETE /videos/:id — Delete video. ✅ 2025-10-10
- GET /videos/:id/comments — List comments. ✅ 2025-10-10
- POST /videos/:id/comments — Add comment. ✅ 2025-10-10
- DELETE /videos/:id/comments/:commentId — Delete comment. ✅ 2025-10-10
- GET /videos/:id/captions — List captions. ✅ 2025-10-10 (AI-generated, read-only)
- POST /videos/:id/captions — Add caption. (N/A - AI-generated only)
- DELETE /videos/:id/captions/:captionId — Delete caption. (N/A - AI-generated only)
- GET /videos/:id/transcript — Get transcript. ✅ 2025-10-10

### Upload & Processing
- POST /videos/:id/upload/initiate — Initiate multipart upload. ✅ 2025-10-10
- PUT /videos/:id/upload/parts/:part — Upload parts. ✅ 2025-10-10
- POST /videos/:id/upload/complete — Complete upload. ✅ 2025-10-10
- DELETE /videos/:id/upload/abort — Abort upload. ✅ 2025-10-10
- GET /videos/:id/upload/status — Upload progress (polling or websocket).

### Streaming & Delivery
- GET /videos/:id/stream — Integrated HTML5 player with range-aware stream endpoint. ✅ 2025-10-10
- GET /videos/:id/download — Download button wired to backend endpoint. ✅ 2025-10-10
- GET /videos/:id/thumbnail — Player poster consumes live thumbnail endpoint. ✅ 2025-10-10

### Interactions & Metrics
- POST /videos/:id/views — Track views (on play?).
- GET /videos/:id/metrics — Display metrics (views, etc.).

Remaining
- Video gallery: fetch and display videos in video-gallery-page.tsx and video-grid.tsx. ✅ 2025-10-08
- Video detail: full page with player, metadata, comments, captions. ✅ 2025-10-10
- Upload UI: drag-drop, progress bar, multipart handling. ✅ 2025-10-10
- Player: integrate streaming, controls, captions. ✅ 2025-10-10
- Comments/captions UI: add/edit/delete in video detail. ✅ 2025-10-10
- Permissions: restrict actions based on project membership/role. ✅ 2025-10-10 (isOwner checks implemented)
- Video metadata editing: title rename with inline editing. ✅ 2025-10-10
- Video deletion: with confirmation modal and navigation. ✅ 2025-10-10
- Comment management: all users can view all comments, delete own comments only. ✅ 2025-10-10
- Captions: AI-generated and displayed automatically (no manual upload). ✅ 2025-10-10

### Streaming & Delivery
- GET /videos/:id/stream — Integrated HTML5 player with range-aware stream endpoint. ✅ 2025-10-10
- GET /videos/:id/download — Download button wired to backend endpoint. ✅ 2025-10-10
- GET /videos/:id/thumbnail — Player poster consumes live thumbnail endpoint. ✅ 2025-10-10

### Interactions & Metrics
- POST /videos/:id/views — Track views (on play?).
- GET /videos/:id/metrics — Display metrics (views, etc.).

Remaining
- Video gallery: fetch and display videos in video-gallery-page.tsx and video-grid.tsx.
- Video detail: full page with player, metadata, comments, captions.
- Upload UI: drag-drop, progress bar, multipart handling.
- Player: integrate streaming, controls, captions. ✅ 2025-10-10
- Comments/captions UI: add/edit/delete in video detail.
- Permissions: restrict actions based on project membership/role.

## Share Links

Partial
- Public share pages: shared.tsx fetches GET /share/:id/videos and GET /share/:id/video for public access.

Not Implemented
- POST /share — Create share link (UI in video/project detail).
- GET /share — List user's share links.
- DELETE /share/:id — Revoke share link.
- Public media: /share/:id/video/(thumbnail|stream|download) — Used in shared.tsx.

Remaining
- Share management UI: create, list, revoke links.
- Permissions: only owners/admins can create/manage shares.
- Embed share links in video/project pages.

## Other UI Integrations

Implemented
- Quota/metrics: nav-quota.tsx fetches real data from backend `/me/quota` API. ✅ 2025-10-08

Not Implemented
- Analytics: UI for aggregated metrics (videos, storage, usage).
- Notifications: for invites, processing completion, etc. (if backend adds).

## Cross-cutting Concerns

- Error handling: consistent error messages from API responses.
- Loading states: spinners/skeletons during fetches.
- Offline/cache: local storage for teams, recent projects/videos.
- Real-time: websockets for upload progress, notifications.
- Testing: unit tests for API calls, integration tests for flows.
