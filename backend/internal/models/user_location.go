package models

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// UserLocation keeps a deduped list of locations a user has entered for meetings.
type UserLocation struct {
	ID        uuid.UUID `gorm:"type:char(36);primary_key" json:"id"`
	UserID    uuid.UUID `gorm:"type:char(36);not null;index;uniqueIndex:idx_user_location_value" json:"userId"`
	Value     string    `gorm:"size:255;not null;uniqueIndex:idx_user_location_value" json:"value"`
	CreatedAt time.Time `gorm:"autoCreateTime" json:"createdAt"`
}

// BeforeCreate hook to generate UUID for new records.
func (l *UserLocation) BeforeCreate(tx *gorm.DB) error {
	if l.ID == uuid.Nil {
		l.ID = uuid.New()
	}
	return nil
}
