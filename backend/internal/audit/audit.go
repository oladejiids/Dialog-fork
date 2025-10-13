package audit

import (
	"log/slog"
	"time"
)

// Event types for structured audit logging
const (
	// Team events
	EventTeamCreated       = "team.created"
	EventTeamUpdated       = "team.updated"
	EventTeamDeleted       = "team.deleted"
	EventTeamMemberAdded   = "team.member.added"
	EventTeamMemberRemoved = "team.member.removed"
	EventTeamInviteCreated = "team.invite.created"
	EventTeamJoined        = "team.joined"
	EventTeamSwitched      = "team.switched"

	// Project events
	EventProjectCreated       = "project.created"
	EventProjectUpdated       = "project.updated"
	EventProjectDeleted       = "project.deleted"
	EventProjectMemberAdded   = "project.member.added"
	EventProjectMemberRemoved = "project.member.removed"
	EventProjectThumbnailSet  = "project.thumbnail.set"

	// Video events
	EventVideoCreated        = "video.created"
	EventVideoUpdated        = "video.updated"
	EventVideoDeleted        = "video.deleted"
	EventVideoUploadComplete = "video.upload.complete"
	EventVideoStateChanged   = "video.state.changed"

	// Share link events
	EventShareLinkCreated  = "sharelink.created"
	EventShareLinkRevoked  = "sharelink.revoked"
	EventShareLinkAccessed = "sharelink.accessed"

	// Comment events
	EventCommentCreated = "comment.created"
	EventCommentDeleted = "comment.deleted"
)

// Log emits a structured audit log entry using slog
func Log(event string, attrs ...any) {
	// Always include timestamp and event type
	logAttrs := []any{
		"event", event,
		"timestamp", time.Now().UTC().Format(time.RFC3339),
	}
	logAttrs = append(logAttrs, attrs...)
	slog.Info("audit", logAttrs...)
}

// Team audit logging helpers

func TeamCreated(userID, teamID, teamName string) {
	Log(EventTeamCreated,
		"user_id", userID,
		"team_id", teamID,
		"team_name", teamName,
	)
}

func TeamUpdated(userID, teamID, teamName string, changes map[string]any) {
	attrs := []any{
		"user_id", userID,
		"team_id", teamID,
		"team_name", teamName,
	}
	for k, v := range changes {
		attrs = append(attrs, "change."+k, v)
	}
	Log(EventTeamUpdated, attrs...)
}

func TeamDeleted(userID, teamID, teamName string) {
	Log(EventTeamDeleted,
		"user_id", userID,
		"team_id", teamID,
		"team_name", teamName,
	)
}

func TeamMemberAdded(userID, teamID, memberUserID, memberEmail, role string) {
	Log(EventTeamMemberAdded,
		"user_id", userID,
		"team_id", teamID,
		"member_user_id", memberUserID,
		"member_email", memberEmail,
		"role", role,
	)
}

func TeamMemberRemoved(userID, teamID, memberUserID string) {
	Log(EventTeamMemberRemoved,
		"user_id", userID,
		"team_id", teamID,
		"member_user_id", memberUserID,
	)
}

func TeamInviteCreated(userID, teamID, inviteCode string, expiresAt time.Time) {
	Log(EventTeamInviteCreated,
		"user_id", userID,
		"team_id", teamID,
		"invite_code", inviteCode,
		"expires_at", expiresAt.Format(time.RFC3339),
	)
}

func TeamJoined(userID, teamID, inviteCode string) {
	Log(EventTeamJoined,
		"user_id", userID,
		"team_id", teamID,
		"invite_code", inviteCode,
	)
}

func TeamSwitched(userID, fromTeamID, toTeamID string) {
	Log(EventTeamSwitched,
		"user_id", userID,
		"from_team_id", fromTeamID,
		"to_team_id", toTeamID,
	)
}

// Project audit logging helpers

func ProjectCreated(userID, teamID, projectID, projectSlug, projectName string) {
	Log(EventProjectCreated,
		"user_id", userID,
		"team_id", teamID,
		"project_id", projectID,
		"project_slug", projectSlug,
		"project_name", projectName,
	)
}

func ProjectUpdated(userID, teamID, projectID, projectSlug string, changes map[string]any) {
	attrs := []any{
		"user_id", userID,
		"team_id", teamID,
		"project_id", projectID,
		"project_slug", projectSlug,
	}
	for k, v := range changes {
		attrs = append(attrs, "change."+k, v)
	}
	Log(EventProjectUpdated, attrs...)
}

func ProjectDeleted(userID, teamID, projectID, projectSlug string) {
	Log(EventProjectDeleted,
		"user_id", userID,
		"team_id", teamID,
		"project_id", projectID,
		"project_slug", projectSlug,
	)
}

func ProjectMemberAdded(userID, teamID, projectID, projectSlug, memberEmail, role string) {
	Log(EventProjectMemberAdded,
		"user_id", userID,
		"team_id", teamID,
		"project_id", projectID,
		"project_slug", projectSlug,
		"member_email", memberEmail,
		"role", role,
	)
}

func ProjectMemberRemoved(userID, teamID, projectID, projectSlug, memberUserID string) {
	Log(EventProjectMemberRemoved,
		"user_id", userID,
		"team_id", teamID,
		"project_id", projectID,
		"project_slug", projectSlug,
		"member_user_id", memberUserID,
	)
}

func ProjectThumbnailSet(userID, teamID, projectID, projectSlug string) {
	Log(EventProjectThumbnailSet,
		"user_id", userID,
		"team_id", teamID,
		"project_id", projectID,
		"project_slug", projectSlug,
	)
}

// Video audit logging helpers

func VideoCreated(userID, teamID, projectID, videoID, videoTitle string) {
	Log(EventVideoCreated,
		"user_id", userID,
		"team_id", teamID,
		"project_id", projectID,
		"video_id", videoID,
		"video_title", videoTitle,
	)
}

func VideoUpdated(userID, teamID, projectID, videoID string, changes map[string]any) {
	attrs := []any{
		"user_id", userID,
		"team_id", teamID,
		"project_id", projectID,
		"video_id", videoID,
	}
	for k, v := range changes {
		attrs = append(attrs, "change."+k, v)
	}
	Log(EventVideoUpdated, attrs...)
}

func VideoDeleted(userID, teamID, projectID, videoID string) {
	Log(EventVideoDeleted,
		"user_id", userID,
		"team_id", teamID,
		"project_id", projectID,
		"video_id", videoID,
	)
}

func VideoUploadComplete(userID, teamID, projectID, videoID string, sizeBytes int64) {
	Log(EventVideoUploadComplete,
		"user_id", userID,
		"team_id", teamID,
		"project_id", projectID,
		"video_id", videoID,
		"size_bytes", sizeBytes,
	)
}

func VideoStateChanged(teamID, projectID, videoID, fromState, toState string) {
	Log(EventVideoStateChanged,
		"team_id", teamID,
		"project_id", projectID,
		"video_id", videoID,
		"from_state", fromState,
		"to_state", toState,
	)
}

// Share link audit logging helpers

func ShareLinkCreated(userID, teamID, shareLinkID, resourceType, resourceID string, hasPassword, hasExpiry bool) {
	Log(EventShareLinkCreated,
		"user_id", userID,
		"team_id", teamID,
		"sharelink_id", shareLinkID,
		"resource_type", resourceType,
		"resource_id", resourceID,
		"has_password", hasPassword,
		"has_expiry", hasExpiry,
	)
}

func ShareLinkRevoked(userID, teamID, shareLinkID, resourceType string) {
	Log(EventShareLinkRevoked,
		"user_id", userID,
		"team_id", teamID,
		"sharelink_id", shareLinkID,
		"resource_type", resourceType,
	)
}

func ShareLinkAccessed(shareLinkID, resourceType, resourceID, ipAddress string, passwordUsed bool) {
	Log(EventShareLinkAccessed,
		"sharelink_id", shareLinkID,
		"resource_type", resourceType,
		"resource_id", resourceID,
		"ip_address", ipAddress,
		"password_used", passwordUsed,
	)
}

// Comment audit logging helpers

func CommentCreated(userID, teamID, videoID, commentID, commentText string) {
	Log(EventCommentCreated,
		"user_id", userID,
		"team_id", teamID,
		"video_id", videoID,
		"comment_id", commentID,
		"comment_length", len(commentText),
	)
}

func CommentDeleted(userID, teamID, videoID, commentID string) {
	Log(EventCommentDeleted,
		"user_id", userID,
		"team_id", teamID,
		"video_id", videoID,
		"comment_id", commentID,
	)
}
