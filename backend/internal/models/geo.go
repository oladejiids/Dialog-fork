package models

import (
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// LocationPoint represents a physical location with coordinates and a name.
type LocationPoint struct {
	ID        uuid.UUID `gorm:"type:char(36);primary_key" json:"id"`
	Name      string    `gorm:"size:255;not null" json:"name"`
	Lat       float64   `gorm:"type:decimal(10,8);not null" json:"lat"`
	Lng       float64   `gorm:"type:decimal(11,8);not null" json:"lng"`
	CreatedAt int64     `gorm:"autoCreateTime" json:"createdAt"`
}

// BeforeCreate hook to generate UUID for new records.
func (l *LocationPoint) BeforeCreate(tx *gorm.DB) error {
	if l.ID == uuid.Nil {
		l.ID = uuid.New()
	}
	return nil
}
