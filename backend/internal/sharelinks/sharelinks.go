package sharelinks

import (
	"context"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

func Create(ctx context.Context, db *gorm.DB, teamID, rtype, rid string, createdBy *string) (*models.ShareLink, error) {
	sl := &models.ShareLink{
		ID:           uuid.NewString(),
		TeamID:       teamID,
		ResourceType: rtype,
		ResourceID:   rid,
		CreatedBy:    createdBy,
		CreatedAt:    time.Now().UTC(),
	}
	if err := db.WithContext(ctx).Create(sl).Error; err != nil {
		return nil, err
	}
	return sl, nil
}

func List(ctx context.Context, db *gorm.DB, teamID, rtype, rid string) ([]models.ShareLink, error) {
	var out []models.ShareLink
	if err := db.WithContext(ctx).Where("team_id = ? AND resource_type = ? AND resource_id = ? AND revoked_at IS NULL", teamID, rtype, rid).Order("created_at DESC").Find(&out).Error; err != nil {
		return nil, err
	}
	return out, nil
}

func Revoke(ctx context.Context, db *gorm.DB, id string) error {
	now := time.Now().UTC()
	return db.WithContext(ctx).Model(&models.ShareLink{}).Where("id = ? AND revoked_at IS NULL", id).Update("revoked_at", &now).Error
}

func Resolve(ctx context.Context, db *gorm.DB, id string) (*models.ShareLink, error) {
	var sl models.ShareLink
	if err := db.WithContext(ctx).First(&sl, "id = ?", id).Error; err != nil {
		return nil, err
	}
	if sl.RevokedAt != nil {
		return nil, gorm.ErrRecordNotFound
	}
	return &sl, nil
}
