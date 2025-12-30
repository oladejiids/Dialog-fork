package handlers

import (
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// resolveCallID resolves a call identifier to a Call model.
// Accepts either a meeting code or UUID (tries UUID first, then meeting code).
func resolveCallID(db *gorm.DB, identifier string) (*models.Call, error) {
	var call models.Call

	if callUUID, err := uuid.Parse(identifier); err == nil {
		if err := db.Where("id = ?", callUUID).First(&call).Error; err == nil {
			return &call, nil
		}
		if err != gorm.ErrRecordNotFound {
			return nil, err
		}
	}

	if err := db.Where("meeting_code = ?", identifier).First(&call).Error; err != nil {
		return nil, err
	}

	return &call, nil
}
