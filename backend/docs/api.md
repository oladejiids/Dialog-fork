## Ascents Dialog REST API (detailed)

Base URL: /api
Auth: Bearer <token>

This document defines endpoint behaviors, request/response schemas, and errors. It aligns with `api_outline.md` and the latest decisions:
- Project membership is immediate (no invite accept flow)
- Only user-level quota
- Videos have a state: ready | processing; PATCH /videos has no privacy field
- Video upload uses multipart upload flow
- Video streaming supports the HTTP Range header for byte-range chunk loading

### Conventions
- Authentication: Authorization: Bearer <token>
- Sorting: sort= one of date|views|comments|shares|title and order=asc|desc where relevant
\- Listing endpoints return arrays. Video listings accept a limit query to return the N most recently uploaded (newest first).
- Dates: ISO 8601 strings (UTC)
- IDs: UUID strings; projectSlug is a URL-safe slug
- Errors: consistent JSON error envelope (see Errors section)

### Error format
All error responses use HTTP status codes with this JSON shape:
```json
{
	"error": {
		"code": "string",
		"message": "string",
		"details": { "...": "..." }
	}
}
```

Common codes: unauthorized, forbidden, not_found, validation_error, conflict, rate_limited, internal

---

## Auth & profile

POST /auth/exchange-google-token
- Purpose: Exchange a Google OAuth access token for a first-party session/JWT
- Request
```json
{ "googleAccessToken": "string" }
```
- Response 200
```json
{
	"token": "jwt-string",
	"expiresAt": "2025-12-31T23:59:59Z",
	"user": { "id": "uuid", "email": "a@b.com", "name": "Alice", "avatarUrl": "https://..." }
}
```

GET /auth/me
- Response 200
```json
{ "id": "uuid", "email": "a@b.com", "name": "Alice", "avatarUrl": "https://..." }
```

POST /auth/logout
- Response 204 (no body)

---

## Quota (user)

GET /me/quota
- Response 200
```json
{
	"storageBytesUsed": 123456789,
	"storageBytesLimit": 53687091200,
	"videosCount": 42,
	"videosLimit": 1000
}
```

---

## Membership shortcuts (sidebar)

GET /me/projects
- Purpose: Populate the sidebar with projects the user is a member of
- Response 200
```json
[
	{ "slug": "marketing", "name": "Marketing", "icon": "📁", "createdAt": "2025-01-01T00:00:00Z" }
]
```

---

## Projects

GET /projects
- Query: q
- Response 200
```json
[
	{ "slug": "marketing", "name": "Marketing", "description": "", "createdAt": "..." }
]
```

POST /projects
- Request
```json
{ "name": "string", "description": "string" }
```
- Response 201
```json
{ "slug": "marketing", "name": "Marketing", "description": "", "createdAt": "..." }
```

GET /projects/{slug}
- Response 200
```json
{ "slug": "marketing", "name": "Marketing", "description": "", "createdAt": "..." }
```

PATCH /projects/{slug}
- Request (any subset)
```json
{ "name": "string", "description": "string", "icon": "string", "thumbnailUrl": "string" }
```
- Response 200
```json
{ "slug": "marketing", "name": "...", "description": "...", "icon": "...", "thumbnailUrl": "..." }
```

DELETE /projects/{slug}
- Response 204

GET /projects/{slug}/members
- Response 200
```json
[
	{ "userId": "uuid", "email": "a@b.com", "name": "Alice", "role": "member" }
]
```

POST /projects/{slug}/members
- Behavior: Immediate membership (no invite/accept step)
- Request
```json
{ "emails": ["a@b.com", "c@d.com"], "role": "member" }
```
- Response 200
```json
{ "added": [ { "userId": "uuid", "email": "a@b.com" } ], "skipped": [ { "email": "c@d.com", "reason": "already_member" } ] }
```

DELETE /projects/{slug}/members/{userId}
- Response 204

GET /projects/{slug}/videos
- Query: limit, q, from, to
- Behavior: Returns the N most recently uploaded videos (newest first), limited by the optional limit.
- Response 200
```json
[
	{
		"id": "uuid",
		"title": "Launch Reel",
		"projectSlug": "marketing",
		"state": "processing",
		"createdAt": "2025-01-01T00:00:00Z",
		"views": 10,
		"comments": 0,
		"shares": 0,
		"thumbnailUrl": null
	}
]
```

---

## Videos

Video object
```json
{
	"id": "uuid",
	"title": "string",
	"description": "string",
	"projectSlug": "string",
	"state": "ready",
	"createdAt": "ISO-8601",
	"updatedAt": "ISO-8601",
	"metrics": { "views": 0, "comments": 0, "shares": 0 },
	"thumbnailUrl": null,
	"durationSeconds": 0
}
```

GET /videos
- Query: limit, q, from, to, projectSlug
- Behavior: Returns the N most recently uploaded videos (newest first), limited by the optional limit.
- Response 200
```json
[
	{
		"id": "uuid",
		"title": "...",
		"projectSlug": "...",
		"state": "ready",
		"createdAt": "...",
		"views": 10,
		"comments": 2,
	"shares": 1,
	"thumbnailUrl": "/api/videos/vid-uuid/thumbnail"
	}
]
```

GET /videos/{id}
- Response 200
```json
{
	"id": "uuid",
	"title": "Launch Reel",
	"description": "...",
	"projectSlug": "marketing",
	"state": "ready",
	"createdAt": "...",
	"updatedAt": "...",
	"metrics": { "views": 10, "comments": 2, "shares": 1 },
	"thumbnailUrl": "/api/videos/vid-uuid/thumbnail",
	"durationSeconds": 123,
	"sources": { "streamUrl": "/api/videos/vid-uuid/stream", "downloadUrl": "/api/videos/vid-uuid/download" }
}
```

POST /videos
- Purpose: Create a video record and start a multipart upload session
- Request
```json
{ "title": "string", "projectSlug": "string", "description": "string" }
```
- Response 201
```json
{
	"id": "uuid",
	"state": "processing",
	"upload": { "type": "multipart", "initiateUrl": "/api/videos/uuid/uploads/multipart/initiate" }
}
```

PATCH /videos/{id}
- Request (any subset)
```json
{ "title": "string", "description": "string", "projectSlug": "string" }
```
- Response 200 → Video object

DELETE /videos/{id}
- Response 204

### Upload: multipart (S3-compatible flow)

1) POST /videos/{id}/uploads/multipart/initiate
- Purpose: Start a multipart upload session
- Request: empty body
- Response 200
```json
{ "uploadId": "string" }
```

2) POST /videos/{id}/uploads/multipart/parts
- Purpose: Get signed URLs for a set of part numbers
- Request
```json
{ "uploadId": "string", "parts": [1, 2, 3, 4, 5] }
```
- Response 200
```json
{
	"parts": [
		{ "partNumber": 1, "url": "https://storage/...", "headers": { "Content-Type": "video/mp4" } },
		{ "partNumber": 2, "url": "https://storage/...", "headers": { "Content-Type": "video/mp4" } }
	]
}
```

Client uploads each part number directly to storage using PUT with the given URL and headers, capturing the ETag per part.

3) POST /videos/{id}/uploads/multipart/complete
- Purpose: Complete the multipart upload and assemble parts
- Request
```json
{ "uploadId": "string", "parts": [ { "partNumber": 1, "etag": "\"abcd\"" }, { "partNumber": 2, "etag": "\"efgh\"" } ] }
```
- Response 200
```json
{ "id": "uuid", "state": "processing" }
```

Optional) POST /videos/{id}/uploads/multipart/abort
- Request { "uploadId": "string" }
- Response 204

Processing status
GET /videos/{id}/status
- Response 200
```json
{ "id": "uuid", "state": "processing", "progress": 0.42, "stage": "transcoding" }
```

### Streaming: progressive with HTTP Range

GET /videos/{id}/stream
- Purpose: Serve video bytes with range requests for chunked loading
- Request headers
	- Range: bytes=<start>-<end> (optional). Example: Range: bytes=0-1048575
- Responses
	- 200 OK (no Range header): full content
	- 206 Partial Content: when Range is provided
- Response headers (206)
	- Accept-Ranges: bytes
	- Content-Range: bytes <start>-<end>/<size>
	- Content-Length: <end-start+1>
	- Content-Type: video/mp4

Example 206
Status: 206 Partial Content
Accept-Ranges: bytes
Content-Range: bytes 0-1048575/734003200
Content-Length: 1048576
Content-Type: video/mp4

HEAD /videos/{id}/stream
- Returns the same headers as GET without body; useful for preflight length checks

GET /videos/{id}/download
- Purpose: Download the original or mp4 rendition
- Response: 200 with Content-Disposition: attachment; filename="video.mp4"

GET /videos/{id}/thumbnail
- Response 200 with image bytes (e.g., image/jpeg or image/png)
- Response headers
	- Content-Type: image/jpeg
	- Cache-Control: public, max-age=31536000, immutable
	- ETag: "..."

---

## Video interactions

POST /videos/{id}/views
- Purpose: Register a view (idempotent per session when possible)
 - Request
```json
{ "context": { "source": "gallery", "sessionId": "uuid" } }
```
 - Response 202
```json
{ "ack": true }
```

GET /videos/{id}/comments
- Response 200
```json
[
	{
		"id": "uuid",
		"user": { "id": "uuid", "name": "Alice", "avatarUrl": "..." },
		"text": "Nice!",
		"createdAt": "..."
	}
]
```

POST /videos/{id}/comments
- Request
```json
{ "text": "string" }
```
- Response 201
```json
{ "id": "uuid", "text": "string", "createdAt": "..." }
```

DELETE /videos/{id}/comments/{commentId}
- Response 204

Share links (management)

POST /videos/{id}/sharelinks
- Response 201
```json
{ "id": "uuid", "resourceType": "video", "resourceId": "uuid", "createdBy": "uuid", "createdAt": "..." }
```

GET /videos/{id}/sharelinks
- Response 200
```json
[
	{ "id": "uuid", "resourceType": "video", "resourceId": "uuid", "createdBy": "uuid", "createdAt": "..." }
]
```

POST /projects/{slug}/sharelinks
- Response 201
```json
{ "id": "uuid", "resourceType": "project", "resourceId": "slug", "createdBy": "uuid", "createdAt": "..." }
```

GET /projects/{slug}/sharelinks
- Response 200
```json
[
	{ "id": "uuid", "resourceType": "project", "resourceId": "slug", "createdBy": "uuid", "createdAt": "..." }
]
```

DELETE /sharelinks/{id}
- Response 204

Public resolve (no auth)

GET /share/{id}/video
- Response 200 → Video object

GET /share/{id}/videos
- Response 200 → array of VideoSummary (includes projectName; thumbnailUrl will be set or can be resolved at /api/videos/{id}/thumbnail)

---

## Captions & transcripts

GET /videos/{id}/captions
- Response 200
```json
[ { "id": "uuid", "lang": "en", "label": "English", "url": "https://.../captions.vtt" } ]
```

POST /videos/{id}/captions
- Accepts multipart/form-data
- Fields: file (VTT/SRT), lang (string), label (string)
- Response 201
```json
{ "id": "uuid", "lang": "en", "label": "English", "url": "https://..." }
```

DELETE /videos/{id}/captions/{trackId}
- Response 204

GET /videos/{id}/transcript
- Response 200
```json
{ "text": "string", "segments": [ { "start": 0.0, "end": 3.2, "text": "..." } ] }
```

---

## Teams (optional, no team-level quota)

GET /teams
- Response 200
```json
[ { "id": "uuid", "name": "Team A" } ]
```

POST /teams
- Request { "name": "string" }
- Response 201 { "id": "uuid", "name": "Team A" }

GET /teams/{teamId}
- Response 200 { "id": "uuid", "name": "Team A" }

PATCH /teams/{teamId}
- Request { "name": "string" }
- Response 200 { "id": "uuid", "name": "Team A" }

DELETE /teams/{teamId}
- Response 204

GET /teams/{teamId}/members
- Response 200
```json
[ { "userId": "uuid", "email": "a@b.com", "name": "Alice", "role": "member" } ]
```

POST /teams/{teamId}/members
- Request { "emails": ["a@b.com"], "role": "member" }
- Response 200 { "added": [ { "userId": "uuid", "email": "a@b.com" } ] }

DELETE /teams/{teamId}/members/{userId}
- Response 204

---

## Security & permissions (summary)
- All endpoints require authentication unless explicitly public
- Project- and team-scoped operations require membership with sufficient role (viewer|member|owner)
- Video operations are authorized by project membership
- Share links may grant limited access to a specific video when enabled

## Validation rules (high level)
- Project name: 1..120 chars; slug auto-generated and immutable unless explicitly changed
- Video title: 1..200 chars; description up to 10k
- Multipart: parts must be 5 MiB to 5 GiB except last, max 10,000 parts (provider-dependent)

## Notes
- Streaming supports the HTTP Range header (partial content) enabling chunk loading by the player
- Multipart upload is provider-agnostic but modeled after S3 for scalability
- State transitions: processing → ready; failures return state=processing with stage=failed and error details in GET /videos/{id}/status
