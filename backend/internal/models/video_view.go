package models

import (
	"time"
)

type VideoView struct {
	ID        string    `gorm:"type:char(36);primaryKey" json:"id"`
	VideoID   string    `gorm:"type:char(36);index;not null;index:idx_video_views_video" json:"videoId"`
	UserID    *string   `gorm:"type:char(36);index:idx_video_views_user" json:"userId"`   // nullable for anonymous views
	ShareID   *string   `gorm:"type:char(36);index:idx_video_views_share" json:"shareId"` // if viewed via share link
	
	// Guest tracking (for views before signup)
	GuestID   *string   `gorm:"type:char(36);index" json:"guestId,omitempty"`
	
	IPAddress string    `gorm:"type:varchar(45)" json:"-"`                                // for analytics/dedup
	UserAgent string    `gorm:"type:text" json:"-"`
	CreatedAt time.Time `gorm:"not null;index:idx_video_views_created" json:"createdAt"`

	Video *Video     `gorm:"foreignKey:VideoID;constraint:OnDelete:CASCADE" json:"-"`
	User  *User      `gorm:"foreignKey:UserID;constraint:OnDelete:SET NULL" json:"-"`
	Share *ShareLink `gorm:"foreignKey:ShareID;constraint:OnDelete:SET NULL" json:"-"`
}

func (VideoView) TableName() string {
	return "video_views"
}
