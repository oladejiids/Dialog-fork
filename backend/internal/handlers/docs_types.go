package handlers

import "github.com/IDS-Company/Ascents-Dialog/backend/internal/models"

// NOTE: These lightweight structs are for Swagger annotations only.
// They mirror the runtime JSON shapes returned by handlers.

type ErrorEnvelope struct {
	Error struct {
		Code    string `json:"code" example:"Bad Request"`
		Message string `json:"message" example:"invalid request"`
	} `json:"error"`
}

type TokenExchangeRequest struct {
	GoogleAccessToken string `json:"googleAccessToken" example:"ya29.a0Af..."`
}

type TokenExchangeResponse struct {
	Token     string `json:"token" example:"mock-jwt"`
	ExpiresAt string `json:"expiresAt" example:"2025-01-01T00:00:00Z"`
	User      User   `json:"user"`
}

type User struct {
	ID    string `json:"id" example:"00000000-0000-0000-0000-000000000000"`
	Email string `json:"email" example:"user@example.com"`
	Name  string `json:"name" example:"Example User"`
	// AvatarUrl optional
	AvatarURL *string `json:"avatarUrl,omitempty" example:"https://example.com/a.jpg"`
}

// AuthMeResponse documents the /auth/me endpoint response.
type AuthMeResponse struct {
	ID        string  `json:"id" example:"00000000-0000-0000-0000-000000000000"`
	Email     string  `json:"email" example:"user@example.com"`
	Name      string  `json:"name" example:"Example User"`
	Team      *Team   `json:"team,omitempty"`
	AvatarURL *string `json:"avatarUrl,omitempty" example:"https://example.com/a.jpg"`
}

type QuotaResponse struct {
	StorageBytesUsed  int64 `json:"storageBytesUsed" example:"0"`
	StorageBytesLimit int64 `json:"storageBytesLimit" example:"10737418240"`
	VideosCount       int64 `json:"videosCount" example:"0"`
	VideosLimit       int64 `json:"videosLimit" example:"1000"`
}

type Project struct {
	Slug         string  `json:"slug" example:"project-alpha"`
	Name         string  `json:"name" example:"Project Alpha"`
	Description  *string `json:"description,omitempty" example:"Project description"`
	Icon         *string `json:"icon,omitempty" example:"folder"`
	ThumbnailURL *string `json:"thumbnailUrl,omitempty" example:"https://example.com/thumb.jpg"`
	CreatedAt    string  `json:"createdAt" example:"2025-01-01T00:00:00Z"`
}

type ProjectMember struct {
	UserID string `json:"userId" example:"00000000-0000-0000-0000-000000000000"`
	Email  string `json:"email" example:"user@example.com"`
	Name   string `json:"name" example:"Alice"`
	Role   string `json:"role" example:"member"`
	// AvatarURL optional gravatar link derived from email
	AvatarURL *string `json:"avatarUrl,omitempty" example:"https://www.gravatar.com/avatar/205e460b479e2e5b48aec07710c08d50"`
}

type AddProjectMembersRequest struct {
	Emails []string `json:"emails" example:"[\"a@example.com\",\"b@example.com\"]"`
	Role   string   `json:"role" example:"member"`
}

type AddProjectMembersResponse struct {
	Added []struct {
		UserID string `json:"userId"`
		Email  string `json:"email"`
	} `json:"added"`
	Skipped []struct {
		Email  string `json:"email"`
		Reason string `json:"reason"`
	} `json:"skipped"`
}

type VideoSummary struct {
	ID               string  `json:"id" example:"video-uuid"`
	Title            string  `json:"title" example:"Release Demo"`
	ProjectSlug      string  `json:"projectSlug" example:"project-alpha"`
	ProjectName      string  `json:"projectName" example:"Project Alpha"`
	State            string  `json:"state" example:"processing"`
	CreatedAt        string  `json:"createdAt" example:"2025-01-01T00:00:00Z"`
	ThumbnailURL     *string `json:"thumbnailUrl" example:"data:image/png;base64,..."`
	Views            int64   `json:"views" example:"0"`
	Comments         int64   `json:"comments" example:"0"`
	Shares           int64   `json:"shares" example:"0"`
	Duration         string  `json:"duration" example:"02:34"`
	UploadedByID     string  `json:"uploadedById" example:"user-uuid"`
	UploadedBy       string  `json:"uploadedBy" example:"Alex Smith"`
	UploadedByAvatar *string `json:"uploadedByAvatar,omitempty" example:"https://example.com/avatar.jpg"`
}

// PublicVideoSummary mirrors VideoSummary but includes sources for public share listings.
type PublicVideoSummary struct {
	ID           string  `json:"id" example:"video-uuid"`
	Title        string  `json:"title" example:"Release Demo"`
	ProjectSlug  string  `json:"projectSlug" example:"project-alpha"`
	ProjectName  string  `json:"projectName" example:"Project Alpha"`
	State        string  `json:"state" example:"processing"`
	CreatedAt    string  `json:"createdAt" example:"2025-01-01T00:00:00Z"`
	ThumbnailURL *string `json:"thumbnailUrl" example:"https://example.com/thumb.jpg"`
	Views        int64   `json:"views" example:"0"`
	Comments     int64   `json:"comments" example:"0"`
	Shares       int64   `json:"shares" example:"0"`
	Sources      struct {
		StreamURL   string `json:"streamUrl" example:"${API_BASE_URL}/share/abc/videos/vid/stream"`
		DownloadURL string `json:"downloadUrl" example:"${API_BASE_URL}/share/abc/videos/vid/download"`
	} `json:"sources"`
}

type CreateVideoRequest struct {
	Title       string  `json:"title" example:"Release Demo"`
	ProjectSlug string  `json:"projectSlug" example:"project-alpha"`
	Description *string `json:"description" example:"Walkthrough of new release"`
}

type CreateVideoResponse struct {
	ID     string `json:"id" example:"video-uuid"`
	State  string `json:"state" example:"processing"`
	Upload struct {
		Type        string `json:"type" example:"multipart"`
		InitiateURL string `json:"initiateUrl" example:"/api/videos/video-uuid/uploads/multipart/initiate"`
	} `json:"upload"`
}

type VideoDetail struct {
	ID           string  `json:"id"`
	Title        string  `json:"title"`
	Description  *string `json:"description"`
	ProjectSlug  string  `json:"projectSlug"`
	State        string  `json:"state"`
	CreatedAt    string  `json:"createdAt"`
	UpdatedAt    string  `json:"updatedAt"`
	ThumbnailURL string  `json:"thumbnailUrl"`
	Views        int64   `json:"views"`
	Comments     int64   `json:"comments"`
	Shares       int64   `json:"shares"`
	Metrics      struct {
		Views    int64 `json:"views"`
		Comments int64 `json:"comments"`
		Shares   int64 `json:"shares"`
	} `json:"metrics"`
	Sources struct {
		StreamURL   string `json:"streamUrl"`
		DownloadURL string `json:"downloadUrl"`
	} `json:"sources"`
}

type CommentRequest struct {
	Text string `json:"text" example:"Great video!"`
}

type Comment struct {
	ID        string `json:"id"`
	Text      string `json:"text"`
	CreatedAt string `json:"createdAt"`
	User      struct {
		ID string `json:"id"`
	} `json:"user"`
}

type CaptionTrack struct {
	ID    string  `json:"id"`
	Lang  string  `json:"lang"`
	Label *string `json:"label"`
	URL   string  `json:"url"`
}

type Transcript struct {
	Text     string        `json:"text"`
	Segments []interface{} `json:"segments"`
}

type ShareLink struct {
	ID           string  `json:"id" example:"share-uuid"`
	ResourceType string  `json:"resourceType" example:"video"`
	ResourceID   string  `json:"resourceId" example:"video-uuid"`
	TeamID       string  `json:"teamId" example:"team-uuid"`
	ProjectSlug  *string `json:"projectSlug,omitempty" example:"project-alpha"`
	CreatedBy    *string `json:"createdBy" example:"user-uuid"`
	CreatedAt    string  `json:"createdAt" example:"2025-01-01T00:00:00Z"`
	RevokedAt    *string `json:"revokedAt,omitempty" example:"2025-01-02T00:00:00Z"`
	ViewCount    int64   `json:"viewCount" example:"42"`
	LastViewedAt *string `json:"lastViewedAt,omitempty" example:"2025-01-05T10:30:00Z"`
}

// Projects
type CreateProjectRequest struct {
	Name        string  `json:"name" example:"Project Alpha"`
	Description *string `json:"description" example:"My project"`
}
type UpdateProjectRequest struct {
	Name         *string `json:"name"`
	Description  *string `json:"description"`
	Icon         *string `json:"icon"`
	ThumbnailURL *string `json:"thumbnailUrl"`
}

// Share Links
type CreateShareLinkResponse ShareLink

// Uploads / multipart
type InitiateMultipartResponse struct {
	UploadID string `json:"uploadId" example:"upload-uuid-123"`
}
type MultipartPartsRequest struct {
	UploadID string `json:"uploadId" example:"upload-uuid-123"`
	Parts    []int  `json:"parts" example:"1,2,3"`
}
type MultipartPart struct {
	PartNumber int               `json:"partNumber" example:"1"`
	URL        string            `json:"url" example:"https://storage.example.com/upload?partNumber=1&uploadId=upload-uuid-123"`
	Headers    map[string]string `json:"headers,omitempty"`
}
type MultipartPartsResponse struct {
	Parts []MultipartPart `json:"parts"`
}
type CompleteMultipartRequest struct {
	UploadID string `json:"uploadId" example:"upload-uuid-123"`
	Parts    []struct {
		PartNumber int    `json:"partNumber" example:"1"`
		ETag       string `json:"eTag" example:"etag-123"`
	} `json:"parts"`
}
type CompleteMultipartResponse struct {
	ID    string `json:"id" example:"video-uuid"`
	State string `json:"state" example:"processing"`
}

// Status
type VideoStatus struct {
	ID       string  `json:"id" example:"video-uuid"`
	State    string  `json:"state" example:"processing"`
	Progress float64 `json:"progress" example:"45.5"`
	Stage    string  `json:"stage" example:"transcoding"`
}

// Views ack
type Ack struct {
	Ack bool `json:"ack" example:"true"`
}

// Activity heatmap
type ActivityHeatmapDayData struct {
	Uploads int `json:"uploads" example:"2"`
	Views   int `json:"views" example:"5"`
}

type ActivityHeatmapUser struct {
	UserID     string                            `json:"userId" example:"user-uuid"`
	Name       string                            `json:"name" example:"Hatsune Miku"`
	Email      string                            `json:"email" example:"miku@example.com"`
	AvatarURL  *string                           `json:"avatarUrl,omitempty" example:"https://cdn.example.com/avatar.png"`
	LastSeenAt *string                           `json:"lastSeenAt,omitempty" example:"2025-01-01T12:30:00Z"`
	DayData    map[string]ActivityHeatmapDayData `json:"dayData"`
}

type ActivityHeatmapResponse struct {
	Year  int                   `json:"year" example:"2025"`
	Month int                   `json:"month" example:"11"`
	Users []ActivityHeatmapUser `json:"users"`
}

// Teams
type CreateTeamRequest struct {
	Name string `json:"name" example:"My Team"`
	Icon string `json:"icon" example:"briefcase"`
	Type string `json:"type" example:"company"`
}
type CreateTeamResponse Team
type UpdateTeamRequest struct {
	Name *string `json:"name"`
	Icon *string `json:"icon"`
	Type *string `json:"type"`
	// LogoURL is accepted for clearing the logo (send "") or replacing it with
	// an externally hosted image URL. New uploads should go through POST
	// /teams/{teamId}/logo instead.
	LogoURL *string `json:"logoUrl"`
}
type InviteTeamMembersRequest struct {
	UserIds []string `json:"userIds" example:"[\"user-1\",\"user-2\"]"`
	Role    string   `json:"role" example:"member"`
}
type SwitchTeamRequest struct {
	TeamID string `json:"teamId" example:"team-uuid"`
}
type SwitchTeamResponse Team

type ListMyTeamsItem Team
type JoinTeamRequest struct {
	Token string `json:"token"`
}
type JoinTeamResponse Team

// Team represents a team with thumbnail icon and type
type Team struct {
	ID   string `json:"id" example:"team-uuid"`
	Name string `json:"name" example:"Marketing"`
	Icon string `json:"icon" example:"briefcase"`
	Type string `json:"type" example:"company"`
	// LogoURL is the URL the frontend loads to display the team logo.
	// Empty when no logo has been uploaded.
	LogoURL   string `json:"logoUrl,omitempty" example:"/api/teams/team-uuid/logo"`
	CreatedAt string `json:"createdAt" example:"2025-01-01T00:00:00Z"`
	UpdatedAt string `json:"updatedAt" example:"2025-01-01T00:00:00Z"`
}

// TeamMemberItem represents a team member in list responses
type TeamMemberItem struct {
	UserID             string   `json:"userId" example:"user-uuid"`
	Email              string   `json:"email" example:"user@example.com"`
	Name               string   `json:"name" example:"John Doe"`
	Role               string   `json:"role" example:"member"`
	WorkMode           *string  `json:"workMode,omitempty" example:"part_time"`
	BasePayoutOverride *float64 `json:"basePayoutOverride,omitempty" example:"1800"`
	ServiceTier        *string  `json:"serviceTier,omitempty" example:"T4"`
	MonthlyRate        *float64 `json:"monthlyRate,omitempty" example:"3000"`
	PaySchedule        *string  `json:"paySchedule,omitempty" example:"biweekly"`
	AvatarURL          *string  `json:"avatarUrl,omitempty" example:"https://www.gravatar.com/avatar/205e460b479e2e5b48aec07710c08d50"`
	VideoCount         int      `json:"videoCount" example:"15"`
	LastSeenAt         *string  `json:"lastSeenAt,omitempty" example:"2025-01-01T12:30:00Z"`
}

// ListTeamMembersResponse represents the response for listing team members
type ListTeamMembersResponse []TeamMemberItem

// AddTeamMembersItem represents a successfully added team member
type AddTeamMembersItem struct {
	UserID string `json:"userId" example:"user-uuid"`
	Role   string `json:"role" example:"member"`
}

// SkippedTeamMemberItem represents a skipped team member with reason
type SkippedTeamMemberItem struct {
	UserID string `json:"userId" example:"user-uuid"`
	Reason string `json:"reason" example:"already_member"`
}

// AddTeamMembersResponse represents the response for adding team members
type AddTeamMembersResponse struct {
	Added   []AddTeamMembersItem    `json:"added"`
	Skipped []SkippedTeamMemberItem `json:"skipped"`
}

// GetTeamInviteCodeResponse represents the response for getting/generating a team invite code
type GetTeamInviteCodeResponse struct {
	Code string `json:"code" example:"invite-code-123"`
}

// TeamInfoResponse represents public team information for invite preview
type TeamInfoResponse struct {
	Name string `json:"name" example:"Marketing"`
	Icon string `json:"icon" example:"briefcase"`
	Type string `json:"type" example:"company"`
}

// ProjectInfoResponse represents project ownership and membership info
type ProjectInfoResponse struct {
	TeamID      string `json:"teamId" example:"team-uuid"`
	ProjectSlug string `json:"projectSlug,omitempty" example:"my-project"`
	ProjectName string `json:"projectName,omitempty" example:"My Project"`
	IsMember    bool   `json:"isMember" example:"true"`
}

// ProjectMemberAddedItem represents a successfully added project member
type ProjectMemberAddedItem struct {
	UserID string `json:"userId" example:"user-uuid"`
	Email  string `json:"email" example:"user@example.com"`
}

// ProjectMemberSkippedItem represents a skipped project member with reason
type ProjectMemberSkippedItem struct {
	UserID string `json:"userId,omitempty" example:"user-uuid"`
	Email  string `json:"email,omitempty" example:"user@example.com"`
	Reason string `json:"reason" example:"already_member"`
}

// AddProjectMembersResponseTyped represents the typed response for adding project members
type AddProjectMembersResponseTyped struct {
	Added   []ProjectMemberAddedItem   `json:"added"`
	Skipped []ProjectMemberSkippedItem `json:"skipped"`
}

// UploadProjectThumbnailResponse represents the response after uploading a project thumbnail
type UploadProjectThumbnailResponse struct {
	ThumbnailURL string `json:"thumbnailUrl" example:"data:image/jpeg;base64,/9j/4AAQ..."`
}

// GetProjectThumbnailResponse represents the response for getting a project thumbnail
type GetProjectThumbnailResponse struct {
	ThumbnailURL string `json:"thumbnailUrl" example:"data:image/jpeg;base64,/9j/4AAQ..."`
}

// VideoDetailResponse represents a complete video with metrics and sources
type VideoDetailResponse struct {
	ID                 string  `json:"id" example:"video-uuid"`
	Title              string  `json:"title" example:"Release Demo"`
	Description        *string `json:"description,omitempty" example:"Walkthrough of new release"`
	Summary            *string `json:"summary,omitempty" example:"• Key point one\n• Key point two\n\nThe video covers..."`
	SummaryProvider    *string `json:"summaryProvider,omitempty" example:"openai"`
	SummaryGeneratedAt *string `json:"summaryGeneratedAt,omitempty" example:"2025-01-01T00:00:00Z"`
	ProjectSlug        string  `json:"projectSlug" example:"project-alpha"`
	ProjectName        string  `json:"projectName" example:"Project Alpha"`
	State              string  `json:"state" example:"ready"`
	CreatedAt          string  `json:"createdAt" example:"2025-01-01T00:00:00Z"`
	UpdatedAt          string  `json:"updatedAt" example:"2025-01-01T00:00:00Z"`
	ThumbnailURL       string  `json:"thumbnailUrl" example:"https://example.com/thumb.jpg"`
	Duration           *string `json:"duration,omitempty" example:"00:05:30"`
	Views              int64   `json:"views" example:"42"`
	Comments           int64   `json:"comments" example:"5"`
	Shares             int64   `json:"shares" example:"3"`
	UploadedByID       *string `json:"uploadedById,omitempty" example:"user-uuid"`
	UploadedBy         *string `json:"uploadedBy,omitempty" example:"John Doe"`
	UploadedByAvatar   *string `json:"uploadedByAvatar,omitempty" example:"https://gravatar.com/avatar/..."`
	Processing         bool    `json:"processing" example:"false"`
	StreamURL          string  `json:"streamUrl" example:"https://example.com/stream"`
	DownloadURL        string  `json:"downloadUrl" example:"https://example.com/download"`
	Metrics            struct {
		TotalViews    int64 `json:"totalViews" example:"42"`
		UniqueViewers int64 `json:"uniqueViewers" example:"35"`
		RecentViews   int64 `json:"recentViews" example:"5"`
		WeeklyViews   int64 `json:"weeklyViews" example:"20"`
	} `json:"metrics"`
	Sources struct {
		StreamURL       string  `json:"streamUrl" example:"https://example.com/stream"`
		DownloadURL     string  `json:"downloadUrl" example:"https://example.com/download"`
		HLSManifestURL  *string `json:"hlsManifestUrl,omitempty" example:"https://example.com/master.m3u8"`
		DASHManifestURL *string `json:"dashManifestUrl,omitempty" example:"https://example.com/stream.mpd"`
	} `json:"sources"`
	// Available quality versions with their stream URLs (e.g., "1080p", "720p", "480p", "original")
	AvailableQualities map[string]VideoQualityInfo `json:"availableQualities,omitempty"`
}

// VideoQualityInfo represents information about a specific video quality
type VideoQualityInfo struct {
	StreamURL     string `json:"streamUrl" example:"https://example.com/stream/1080p"`
	DownloadURL   string `json:"downloadUrl" example:"https://example.com/download/1080p"`
	Resolution    string `json:"resolution" example:"1080p"`
	Codec         string `json:"codec,omitempty" example:"h264"`
	Width         int    `json:"width" example:"1920"`
	Height        int    `json:"height" example:"1080"`
	Bitrate       int    `json:"bitrate" example:"5000"`
	FileSizeBytes int64  `json:"fileSizeBytes" example:"104857600"`
}

// VideoMetricsResponse represents detailed metrics for a video
type VideoMetricsResponse struct {
	TotalViews    int64 `json:"totalViews" example:"42"`
	UniqueViewers int64 `json:"uniqueViewers" example:"35"`
	RecentViews   int64 `json:"recentViews" example:"5"`
	WeeklyViews   int64 `json:"weeklyViews" example:"20"`
}

// CommentAuthor represents the author of a comment
type CommentAuthor struct {
	ID        string  `json:"id" example:"user-uuid"`
	Name      string  `json:"name" example:"John Doe"`
	AvatarURL *string `json:"avatarUrl,omitempty" example:"https://gravatar.com/avatar/..."`
}

// CommentItem represents a comment with author information
type CommentItem struct {
	ID              string               `json:"id" example:"comment-uuid"`
	Text            string               `json:"text" example:"Great video!"`
	LinkPreviews    []models.LinkPreview `json:"linkPreviews,omitempty"`
	CreatedAt       string               `json:"createdAt" example:"2025-01-01T00:00:00Z"`
	TimestampSec    *float64             `json:"timestampSec,omitempty" example:"42.5"`
	ParentCommentID *string              `json:"parentCommentId,omitempty" example:"parent-comment-uuid"`
	Author          CommentAuthor        `json:"author"`
	Replies         []CommentItem        `json:"replies,omitempty"`
}

// ListCommentsResponse represents the list of comments
type ListCommentsResponse []CommentItem

// CreateCommentResponse represents a newly created comment
type CreateCommentResponse CommentItem

// TranscriptSegment represents a single segment in a transcript
type TranscriptSegment struct {
	Start string `json:"start" example:"00:00:00.000"`
	End   string `json:"end" example:"00:00:05.000"`
	Text  string `json:"text" example:"Hello and welcome to this video."`
}

// TranscriptResponse represents a video transcript with segments
type TranscriptResponse struct {
	Text     string              `json:"text" example:"Hello and welcome to this video. In this tutorial..."`
	Segments []TranscriptSegment `json:"segments"`
}

// UploadPartResponse represents the response after uploading a multipart part
type UploadPartResponse struct {
	Message string `json:"message" example:"part uploaded"`
}

// SharedVideoDetailResponse represents a video accessed via share link
type SharedVideoDetailResponse struct {
	ID                 string  `json:"id" example:"video-uuid"`
	Title              string  `json:"title" example:"Release Demo"`
	Description        *string `json:"description,omitempty" example:"Walkthrough of new release"`
	Summary            *string `json:"summary,omitempty" example:"• Highlights\n• Decisions\n\nFinal notes."`
	SummaryProvider    *string `json:"summaryProvider,omitempty" example:"openai"`
	SummaryGeneratedAt *string `json:"summaryGeneratedAt,omitempty" example:"2025-01-01T00:00:00Z"`
	ProjectSlug        string  `json:"projectSlug" example:"project-alpha"`
	ProjectName        string  `json:"projectName" example:"Project Alpha"`
	TeamName           string  `json:"teamName" example:"My Team"`
	UploaderName       string  `json:"uploadedBy" example:"John Doe"`
	UploaderAvatar     *string `json:"uploadedByAvatar,omitempty" example:"https://gravatar.com/avatar/..."`
	State              string  `json:"state" example:"ready"`
	CreatedAt          string  `json:"createdAt" example:"2025-01-01T00:00:00Z"`
	Duration           *string `json:"duration,omitempty" example:"00:05:30"`
	Views              int64   `json:"views" example:"42"`
	Comments           int64   `json:"comments" example:"5"`
	Shares             int64   `json:"shares" example:"3"`
	Metrics            struct {
		Views int64 `json:"views" example:"42"`
	} `json:"metrics"`
	Sources struct {
		ThumbnailURL    string  `json:"thumbnailUrl" example:"https://example.com/thumb.jpg"`
		StreamURL       string  `json:"streamUrl" example:"https://example.com/stream"`
		DownloadURL     string  `json:"downloadUrl" example:"https://example.com/download"`
		HLSManifestURL  *string `json:"hlsManifestUrl,omitempty" example:"https://example.com/master.m3u8"`
		DASHManifestURL *string `json:"dashManifestUrl,omitempty" example:"https://example.com/stream.mpd"`
	} `json:"sources"`
}

// SharedProjectVideosResponse represents a list of videos accessed via project share link
type SharedProjectVideosResponse []struct {
	ID          string  `json:"id" example:"video-uuid"`
	Title       string  `json:"title" example:"Release Demo"`
	ProjectSlug string  `json:"projectSlug" example:"project-alpha"`
	ProjectName string  `json:"projectName" example:"Project Alpha"`
	State       string  `json:"state" example:"ready"`
	CreatedAt   string  `json:"createdAt" example:"2025-01-01T00:00:00Z"`
	Duration    *string `json:"duration,omitempty" example:"00:05:30"`
	Views       int64   `json:"views" example:"42"`
	Comments    int64   `json:"comments" example:"5"`
	Shares      int64   `json:"shares" example:"3"`
	Sources     struct {
		ThumbnailURL string `json:"thumbnailUrl" example:"https://example.com/thumb.jpg"`
		StreamURL    string `json:"streamUrl" example:"https://example.com/stream"`
		DownloadURL  string `json:"downloadUrl" example:"https://example.com/download"`
	} `json:"sources"`
}

// ListMyProjectsItem represents a project with owner information
type ListMyProjectsItem struct {
	Slug         string  `json:"slug" example:"project-alpha"`
	Name         string  `json:"name" example:"Project Alpha"`
	Description  *string `json:"description,omitempty" example:"Project description"`
	Icon         *string `json:"icon,omitempty" example:"folder"`
	ThumbnailURL *string `json:"thumbnailUrl,omitempty" example:"https://example.com/thumb.jpg"`
	VideosCount  int64   `json:"videosCount" example:"42"`
	CreatedAt    string  `json:"createdAt" example:"2025-01-01T00:00:00Z"`
	UpdatedAt    string  `json:"updatedAt" example:"2025-01-02T00:00:00Z"`
	OwnerID      string  `json:"ownerId" example:"user-uuid"`
	OwnerName    string  `json:"ownerName" example:"John Doe"`
}

// ListMyProjectsResponse represents the list of projects
type ListMyProjectsResponse []ListMyProjectsItem

// Calls
type CreateCallRequest struct {
	ProjectSlug string `json:"projectSlug" example:"project-alpha"`
	Title       string `json:"title" binding:"required" example:"Team Standup"`
}

type JoinCallRequest struct {
	DisplayName string `json:"displayName" example:"John Doe"`
}

type JoinCallResponse struct {
	Token     string `json:"token" example:"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."`
	ServerUrl string `json:"serverUrl" example:"ws://livekit.example.com"`
	RoomName  string `json:"roomName" example:"room-uuid"`
	CallId    string `json:"callId" example:"call-uuid"`
}

// StartRecordingRequest holds optional parameters for starting a recording
// Currently, there are no configurable options; this is a placeholder
// to allow future extension without breaking the API.
type StartRecordingRequest struct{}

type UploadRecordingRequest struct {
	ProjectSlug string  `json:"projectSlug" binding:"required" example:"project-alpha"`
	Title       string  `json:"title" binding:"required" example:"Team Standup Recording"`
	Description *string `json:"description" example:"Recording of our team standup meeting"`
}

// CallAttendee represents an attendee in a call
type CallAttendee struct {
	ID         string  `json:"id" example:"user-uuid"`
	Email      string  `json:"email" example:"user@example.com"`
	Name       string  `json:"name" example:"John Doe"`
	Avatar     *string `json:"avatar,omitempty" example:"https://example.com/avatar.jpg"`
	RsvpStatus *string `json:"rsvpStatus,omitempty" example:"accepted"`
	Role       *string `json:"role,omitempty" example:"organizer"`
}

// ScheduledCallResponse represents a scheduled call with enriched data
type ScheduledCallResponse struct {
	ID                   string         `json:"id" example:"call-uuid"`
	Title                string         `json:"title" example:"Team Standup"`
	Description          *string        `json:"description,omitempty" example:"Daily standup meeting"`
	ProjectSlug          string         `json:"projectSlug" example:"project-alpha"`
	ScheduledStartTime   *string        `json:"scheduledStartTime,omitempty" example:"2025-01-01T10:00:00Z"`
	ScheduledEndTime     *string        `json:"scheduledEndTime,omitempty" example:"2025-01-01T11:00:00Z"`
	Timezone             *string        `json:"timezone,omitempty" example:"America/New_York"`
	MeetingCode          string         `json:"meetingCode" example:"ABC-123-XYZ"`
	CreatedAt            string         `json:"createdAt" example:"2025-01-01T00:00:00Z"`
	CreatedBy            *string        `json:"createdBy,omitempty" example:"user-uuid"`
	Location             *string        `json:"location,omitempty" example:"Conference Room A"`
	MeetingType          *string        `json:"meetingType,omitempty" example:"standup"`
	RecurrenceRule       *string        `json:"recurrenceRule,omitempty" example:"FREQ=DAILY"`
	RecurrenceEndDate    *string        `json:"recurrenceEndDate,omitempty" example:"2025-12-31T00:00:00Z"`
	RecurrenceExceptions []string       `json:"recurrenceExceptions,omitempty"`
	Attendees            []CallAttendee `json:"attendees,omitempty"`
	OrganizerName        *string        `json:"organizerName,omitempty" example:"Jane Smith"`
}
