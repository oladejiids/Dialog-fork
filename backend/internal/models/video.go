package models

import (
	"time"

	"github.com/google/uuid"
)

type VideoState string

const (
	VideoStateRecording   VideoState = "recording"
	VideoStateProcessing  VideoState = "processing"
	VideoStateTranscoding VideoState = "transcoding"
	VideoStateReady       VideoState = "ready"
	VideoStateFailed      VideoState = "failed"
)

type VideoSource string

const (
	VideoSourceUpload    VideoSource = "upload"
	VideoSourceRecording VideoSource = "recording"
)

// TranscodedVersion represents a single transcoded video quality
type TranscodedVersion struct {
	Key           string `json:"key"`             // Storage key/path for this version (progressive MP4 download)
	Resolution    string `json:"resolution"`      // e.g., "1080p", "720p", "480p"
	Codec         string `json:"codec,omitempty"` // e.g., "h264", "av1", "vp9"
	Width         int    `json:"width"`           // Video width in pixels
	Height        int    `json:"height"`          // Video height in pixels
	Bitrate       int    `json:"bitrate"`         // Video bitrate in kbps
	FileSizeBytes int64  `json:"fileSizeBytes"`   // File size in bytes
	CreatedAt     string `json:"createdAt"`       // ISO timestamp when transcode completed
}

type StreamManifests struct {
	BaseKey string             `json:"baseKey"`
	HLS     *ManifestReference `json:"hls,omitempty"`
	DASH    *ManifestReference `json:"dash,omitempty"`
}

type ManifestReference struct {
	Key       string `json:"key"`
	CreatedAt string `json:"createdAt"`
}

type Video struct {
	TeamID      string      `gorm:"type:char(36);index:idx_videos_team_created,priority:1;index:idx_videos_team_project,priority:1;index:idx_videos_team_state,priority:1;index:idx_videos_team_uploader,priority:1;not null" json:"teamId"`
	Team        Team        `gorm:"foreignKey:TeamID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
	ID          string      `gorm:"type:char(36);primaryKey" json:"id"`
	Title       string      `gorm:"size:255;not null" json:"title"`
	Description *string     `gorm:"type:text" json:"description,omitempty"`
	Source      VideoSource `gorm:"size:16;default:'upload';not null" json:"source"`
	ProjectSlug string      `gorm:"size:255;index:idx_videos_team_project,priority:2;not null" json:"projectSlug"`
	// Project relation to enable FK and cascade when a project is deleted
	Project       Project    `gorm:"foreignKey:TeamID,ProjectSlug;references:TeamID,Slug;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
	UploadedByID  *string    `gorm:"type:char(36);index:idx_videos_team_uploader,priority:2" json:"uploadedById,omitempty"`
	UploadedBy    *User      `gorm:"foreignKey:UploadedByID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:SET NULL;" json:"-"`
	State         VideoState `gorm:"size:16;index:idx_videos_team_state,priority:2;not null" json:"state"`
	FileSizeBytes *int64     `json:"fileSizeBytes,omitempty"`
	DurationSec   *float64   `json:"durationSeconds,omitempty"`
	// Map of transcoded versions: resolution -> version details (e.g., "1080p", "720p", "480p")
	// Original upload is stored at videos/{teamID}/{videoID}, transcoded versions at the keys specified in this map
	TranscodedVersions map[string]TranscodedVersion `gorm:"type:json;serializer:json" json:"transcodedVersions,omitempty"`
	TranscodedBytes    *int64                       `json:"transcodedBytes,omitempty"`
	StreamManifests    *StreamManifests             `gorm:"type:json;serializer:json" json:"streamManifests,omitempty"`
	ThumbnailURL       *string                      `gorm:"size:1024" json:"thumbnailUrl,omitempty"`
	Summary            *string                      `gorm:"type:text" json:"summary,omitempty"`
	SummaryProvider    *string                      `gorm:"size:32" json:"summaryProvider,omitempty"`
	SummaryGeneratedAt *time.Time                   `json:"summaryGeneratedAt,omitempty"`
	Views              int64                        `gorm:"not null;default:0" json:"views"`
	CommentsN          int64                        `gorm:"not null;default:0" json:"comments"`
	Shares             int64                        `gorm:"not null;default:0" json:"shares"`
	CreatedAt          time.Time                    `gorm:"index:idx_videos_team_created,priority:2" json:"createdAt"`
	UpdatedAt          time.Time                    `json:"updatedAt"`
	// Has-many associations for cascade delete
	Comments      []Comment      `gorm:"foreignKey:VideoID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
	CaptionTracks []CaptionTrack `gorm:"foreignKey:VideoID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
}

type Comment struct {
	ID                  string             `gorm:"type:char(36);primaryKey" json:"id"`
	VideoID             string             `gorm:"type:char(36);index;not null" json:"videoId"`
	Video               Video              `gorm:"foreignKey:VideoID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
	AuthorID            string             `gorm:"type:char(36);index;not null" json:"authorId"`
	Author              User               `gorm:"foreignKey:AuthorID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"author"`
	Text                string             `gorm:"type:text;not null" json:"text"`
	LinkPreviews        LinkPreviews       `gorm:"type:json" json:"linkPreviews,omitempty"`
	TimestampSec        *float64           `gorm:"type:decimal(10,3)" json:"timestampSec,omitempty"`
	ParentCommentID     *string            `gorm:"type:char(36);index" json:"parentCommentId,omitempty"`
	ParentComment       *Comment           `gorm:"foreignKey:ParentCommentID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
	CommentType         string             `gorm:"size:32;default:'user';index:idx_comments_type_video" json:"commentType"`
	TranscriptSegmentID *uuid.UUID         `gorm:"type:char(36);index" json:"transcriptSegmentId,omitempty"`
	TranscriptSegment   *TranscriptSegment `gorm:"foreignKey:TranscriptSegmentID;references:ID;constraint:OnDelete:SET NULL;" json:"transcriptSegment,omitempty"`
	CreatedAt           time.Time          `json:"createdAt"`
}

type CaptionTrack struct {
	ID       string  `gorm:"type:char(36);primaryKey" json:"id"`
	VideoID  string  `gorm:"type:char(36);index;not null" json:"-"`
	Video    Video   `gorm:"foreignKey:VideoID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
	Lang     string  `gorm:"size:16;not null" json:"lang"`
	Label    *string `gorm:"size:64" json:"label,omitempty"`
	URL      string  `gorm:"size:1024;not null" json:"url"`
	FileUUID *string `gorm:"type:char(36);index" json:"fileUuid,omitempty"` // UUID for stored caption file in bucket
}
