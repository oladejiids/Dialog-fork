package models

import (
	"time"
)

// VideoWatchSegment tracks individual segments of video playback with detailed information
type VideoWatchSegment struct {
	ID                string    `gorm:"type:char(36);primaryKey" json:"id"`
	VideoID           string    `gorm:"type:char(36);index:idx_watch_segments_video_created,priority:1;index:idx_watch_segments_video_user,priority:1;index:idx_watch_segments_video_session,priority:1;not null" json:"videoId"`
	UserID            *string   `gorm:"type:char(36);index:idx_watch_segments_video_user,priority:2" json:"userId"`                // nullable for anonymous
	AnonymousViewerID *string   `gorm:"type:varchar(255)" json:"anonymousViewerId"`                                                // IP-based identifier for anonymous viewers
	ShareLinkID       *string   `gorm:"type:char(36)" json:"shareLinkId"`                                                          // Share link used for access (if any)
	SessionID         string    `gorm:"type:char(36);index:idx_watch_segments_video_session,priority:2;not null" json:"sessionId"` // Groups segments from same viewing session
	StartTime         float64   `gorm:"not null" json:"startTime"`                                                                 // Video position in seconds when playback started
	EndTime           float64   `gorm:"not null" json:"endTime"`                                                                   // Video position in seconds when playback stopped
	PlaybackSpeed     float64   `gorm:"default:1.0;not null" json:"playbackSpeed"`                                                 // Playback rate (0.5, 1.0, 1.5, 2.0, etc.)
	Duration          float64   `gorm:"not null" json:"duration"`                                                                  // Actual time spent watching (endTime - startTime) / playbackSpeed
	CreatedAt         time.Time `gorm:"not null;index:idx_watch_segments_video_created,priority:2" json:"createdAt"`

	Video *Video `gorm:"foreignKey:VideoID;constraint:OnDelete:CASCADE" json:"-"`
	User  *User  `gorm:"foreignKey:UserID;constraint:OnDelete:SET NULL" json:"-"`
}

func (VideoWatchSegment) TableName() string {
	return "video_watch_segments"
}
