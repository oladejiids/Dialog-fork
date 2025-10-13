package handlers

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
	ID           string  `json:"id" example:"video-uuid"`
	Title        string  `json:"title" example:"Release Demo"`
	ProjectSlug  string  `json:"projectSlug" example:"project-alpha"`
	ProjectName  string  `json:"projectName" example:"Project Alpha"`
	State        string  `json:"state" example:"processing"`
	CreatedAt    string  `json:"createdAt" example:"2025-01-01T00:00:00Z"`
	ThumbnailURL *string `json:"thumbnailUrl" example:"data:image/png;base64,..."`
	Views        int64   `json:"views" example:"0"`
	Comments     int64   `json:"comments" example:"0"`
	Shares       int64   `json:"shares" example:"0"`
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
	CreatedBy    *string `json:"createdBy" example:"user-uuid"`
	CreatedAt    string  `json:"createdAt" example:"2025-01-01T00:00:00Z"`
	RevokedAt    *string `json:"revokedAt,omitempty" example:"2025-01-02T00:00:00Z"`
	ExpiresAt    *string `json:"expiresAt,omitempty" example:"2025-12-31T23:59:59Z"`
	ViewCount    int64   `json:"viewCount" example:"42"`
	LastViewedAt *string `json:"lastViewedAt,omitempty" example:"2025-01-05T10:30:00Z"`
}

type CreateShareLinkRequest struct {
	ExpiresAt *string `json:"expiresAt,omitempty" example:"2025-12-31T23:59:59Z"`
	Password  *string `json:"password,omitempty" example:"secret123"`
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
}
type InviteTeamMembersRequest struct {
	Emails []string `json:"emails" example:"[\"a@example.com\",\"b@example.com\"]"`
	Role   string   `json:"role" example:"member"`
}
type SwitchTeamRequest struct {
	TeamID string `json:"teamId" example:"team-uuid"`
}
type SwitchTeamResponse Team

type ListMyTeamsItem Team
type InviteTeamMembersResponse struct {
	Added []struct {
		Email     string `json:"email"`
		Token     string `json:"token"`
		ExpiresAt string `json:"expiresAt"`
	} `json:"added"`
	Skipped []struct {
		Email  string `json:"email"`
		Reason string `json:"reason"`
	} `json:"skipped"`
}
type JoinTeamRequest struct {
	Token string `json:"token"`
}
type JoinTeamResponse Team

// Team represents a team with thumbnail icon and type
type Team struct {
	ID        string `json:"id" example:"team-uuid"`
	Name      string `json:"name" example:"Marketing"`
	Icon      string `json:"icon" example:"briefcase"`
	Type      string `json:"type" example:"company"`
	CreatedAt string `json:"createdAt" example:"2025-01-01T00:00:00Z"`
	UpdatedAt string `json:"updatedAt" example:"2025-01-01T00:00:00Z"`
}
