# Backend Implementation Roadmap

1. **Persist and enrich user profiles** ✅ _(completed 2025-10-08)_
   - ✅ Upsert Hanko users into the database on first auth.
   - ✅ Populate avatar, display name, and other profile fields for `/auth/me` responses.
2. **Extend roles and permissions beyond teams** ✅ _(completed 2025-10-08)_
   - ✅ Define and enforce role checks for project and video operations.
   - ✅ Audit existing handlers to ensure owner/member rules are applied consistently.
3. **Harden the data model** ✅ _(completed 2025-10-08)_
   - ✅ Add composite unique indexes (e.g., project `team_id + slug`, team member `team_id + user_id`).
   - ✅ Wire foreign keys and cascades for projects, videos, share links, and invites.
   - ✅ Schedule cleanup for expired invites and orphaned records.
4. **Finalize project endpoints** ✅ _(completed 2025-10-08)_
   - ✅ Enforce owner-only mutations on projects and membership changes.
   - ✅ Guarantee slug uniqueness within a team and cascade deletes to dependent records and storage.
   - ✅ Ensure member additions deduplicate and resolve users correctly.
5. **Polish team invite workflow** ✅ _(completed 2025-10-08)_
   - ✅ Add stronger expiry handling (expiry check on loading an invite link).
6. **Validate video lifecycle basics** ✅ _(completed 2025-10-08)_
   - ✅ Check project membership and quotas before creating videos.
   - ✅ Restrict updates and deletes to authorized project members.
   - ✅ Remove related captions, share links, and objects on delete.
7. **Replace upload and processing placeholders** ✅ _(completed 2025-10-08)_
   - ✅ Implement real object storage interactions for initiate/parts/complete/abort.
   - ✅ Record processing state transitions and background job simulation.
8. **Deliver streaming and download features** ✅ _(completed 2025-10-08)_
   - ✅ Provide byte-range support on stream endpoints.
   - ✅ Back download and thumbnail routes with stored media.
9. **Track interactions and improve collaboration tools** ✅ _(completed 2025-10-10)_
   - ✅ Persist view counters and build aggregated metrics endpoints.
   - ✅ Attribute comments to authors.
10. **Strengthen captions and transcript endpoints** ✅ _(completed 2025-10-10)_
    - ✅ Replace mocked transcript responses with content derived from caption files.
    - ✅ Store caption files in object storage with UUID references.
    - ✅ Derive plain text transcripts from WebVTT caption files.
    - ✅ Provide read-only endpoints for captions and transcripts (auto-generated during processing).
11. **Secure and monitor share links** ✅ _(completed 2025-10-12)_
    - ✅ Restrict video share creation to video uploaders and project owners.
    - ✅ Restrict project share creation to project owners only.
    - ✅ Scope revocations by team, add expiration/password options, and log analytics.
12. **Enhance personal dashboards** ✅ _(completed 2025-10-08)_
    - ✅ Implement real quota calculations for `/me/quota`.
    - Ensure `/me/projects` reflects membership with necessary details.
13. **Improve observability and documentation** ✅ _(completed 2025-10-13)_
    - ✅ Replace `gin.H` responses with typed schemas in Swagger.
    - Emit structured audit logs for key actions (invites, share events, create/delete).
14. **Expand automated test coverage** ✅ _(completed 2025-10-14)_
   - ✅ Add unit and integration tests for team routes, invite flows, and share link scoping.
   - ✅ Cover new permission rules for projects and videos.
