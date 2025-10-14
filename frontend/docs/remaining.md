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
- POST /videos/:id/views — Track views on playback start. ✅ 2025-01-24
- GET /videos/:id/metrics — Display metrics (total views, unique viewers, recent views, weekly views). ✅ 2025-01-24

Remaining
- Video metadata editing: description editing (currently AI-generated only).
- Upload status: GET /videos/:id/upload/status for real-time upload progress (polling or websocket).

## Share Links

Implemented ✅ _(2025-01-24)_
- POST /videos/:id/sharelinks — Create video share link.
- GET /videos/:id/sharelinks — List share links for a video.
- POST /projects/:slug/sharelinks — Create project share link (owner-only).
- GET /projects/:slug/sharelinks — List project share links.
- DELETE /sharelinks/:id — Revoke share link (team-scoped with permission checks).
- Permissions: Video uploaders OR project owners can manage video shares; project owners only for project shares.
- UI: Share links modal integrated in video detail, project settings, and navigation sidebar.
- Analytics: View count and last viewed timestamp displayed per link.
- QR codes: Generated for each link for easy mobile sharing.
- Public access: GET /share/:id (public video/project access via share link).
- Public media: /share/:id/video/(thumbnail|stream/download) — Used in shared.tsx.

Remaining
- None — share link management fully implemented.

## Other UI Integrations

Implemented
- Quota/metrics: nav-quota.tsx fetches real data from backend `/me/quota` API. ✅ 2025-10-08

Not Implemented
- Analytics: UI for aggregated metrics (videos, storage, usage).
- Notifications: for invites, processing completion, etc. (if backend adds).

## Cross-cutting Concerns

Implemented ✅ _(2025-01-24)_
- Error handling: Centralized error utilities in `src/lib/error-handler.ts`:
  - extractErrorMessage(): Parse errors from various formats (API responses, Error instances, strings).
  - handleApiError(): Unified error handler with toast notifications and logging.
  - handleFetchError(): HTTP response error handler with status code mapping.
  - withErrorHandling(): Wrapper for async operations with automatic error handling.
  - getStatusMessage(): Maps HTTP codes to user-friendly messages.
- Loading states: Comprehensive skeleton components in `src/components/ui/skeletons.tsx`:
  - Card skeletons: ProjectCardSkeleton, VideoCardSkeleton
  - List skeletons: TeamListItemSkeleton, MemberListItemSkeleton
  - Detail skeletons: VideoDetailSkeleton, ProjectDetailSkeleton
  - Grid/list containers: ProjectGridSkeleton, VideoGridSkeleton, TeamListSkeleton, MemberListSkeleton
  - Generic: TableSkeleton with configurable rows/columns
- Local caching: TTL-based cache manager in `src/lib/cache.ts`:
  - CacheManager class with get/set/remove/clear/getOrFetch methods
  - localCache (localStorage) and sessionCache (sessionStorage) singletons
  - Predefined cache keys: TEAMS, PROJECT_PREFIX, VIDEO_PREFIX, USER_PROFILE
  - Predefined TTLs: SHORT (1min), MEDIUM (5min), LONG (15min), HOUR (1hr)
  - Helper functions: getCacheKey, clearAllCaches, clearTeamCaches, clearProjectCaches, clearVideoCaches
- Toast notifications: Sonner toast system integrated in App.tsx across all layouts.
- Best practices: Comprehensive usage examples in `src/lib/usage-examples.tsx` demonstrating:
  - Basic error handling patterns
  - withErrorHandling wrapper usage
  - Manual and automatic caching patterns
  - Skeleton component integration
  - Success toast notifications
  - Cache clearing strategies

Not Implemented
- Optimistic updates: Consider implementing for smoother UX on mutations.
- Real-time: websockets for upload progress, notifications.
- Testing: unit tests for API calls, integration tests for flows.
