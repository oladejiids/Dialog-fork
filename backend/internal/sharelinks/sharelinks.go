package sharelinks

import (
	"context"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

type CreateOptions struct {
	ExpiresAt *time.Time
	Password  *string
}

func Create(ctx context.Context, db *gorm.DB, teamID, rtype, rid string, createdBy *string) (*models.ShareLink, error) {
	return CreateWithOptions(ctx, db, teamID, rtype, rid, createdBy, nil)
}

func CreateWithOptions(ctx context.Context, db *gorm.DB, teamID, rtype, rid string, createdBy *string, opts *CreateOptions) (*models.ShareLink, error) {
	sl := &models.ShareLink{
		ID:           uuid.NewString(),
		TeamID:       teamID,
		ResourceType: rtype,
		ResourceID:   rid,
		CreatedBy:    createdBy,
		CreatedAt:    time.Now().UTC(),
	}

	if opts != nil {
		sl.ExpiresAt = opts.ExpiresAt
		if opts.Password != nil && *opts.Password != "" {
			hash, err := bcrypt.GenerateFromPassword([]byte(*opts.Password), bcrypt.DefaultCost)
			if err != nil {
				return nil, err
			}
			hashStr := string(hash)
			sl.Password = &hashStr
		}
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
	// Check expiration
	if sl.ExpiresAt != nil && time.Now().UTC().After(*sl.ExpiresAt) {
		return nil, gorm.ErrRecordNotFound
	}
	return &sl, nil
}

func VerifyPassword(sl *models.ShareLink, password string) bool {
	if sl.Password == nil || *sl.Password == "" {
		return true // No password required
	}
	err := bcrypt.CompareHashAndPassword([]byte(*sl.Password), []byte(password))
	return err == nil
}

func IncrementViewCount(ctx context.Context, db *gorm.DB, id string) error {
	now := time.Now().UTC()
	return db.WithContext(ctx).Model(&models.ShareLink{}).Where("id = ?", id).Updates(map[string]interface{}{
		"view_count":     gorm.Expr("view_count + 1"),
		"last_viewed_at": &now,
	}).Error
}
