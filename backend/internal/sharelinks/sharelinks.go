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

// List returns all active share links for a given resource.
// Share links are global - all team members with access to the resource can see
// all share links for that resource, regardless of who created them.
func List(ctx context.Context, db *gorm.DB, teamID, rtype, rid string) ([]models.ShareLink, error) {
	var out []models.ShareLink
	if err := db.WithContext(ctx).Where("team_id = ? AND resource_type = ? AND resource_id = ? AND revoked_at IS NULL", teamID, rtype, rid).Order("created_at DESC").Find(&out).Error; err != nil {
		return nil, err
	}
	return out, nil
}

func RevokeByID(ctx context.Context, db *gorm.DB, id, teamID string) error {
	now := time.Now().UTC()
	return db.WithContext(ctx).Model(&models.ShareLink{}).Where("id = ? AND team_id = ? AND revoked_at IS NULL", id, teamID).Update("revoked_at", &now).Error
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

func IncrementViewCount(ctx context.Context, db *gorm.DB, id string) error {
	now := time.Now().UTC()
	return db.WithContext(ctx).Model(&models.ShareLink{}).Where("id = ?", id).Updates(map[string]interface{}{
		"view_count":     gorm.Expr("view_count + 1"),
		"last_viewed_at": &now,
	}).Error
}
