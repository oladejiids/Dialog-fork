package handlers

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func (h *Handler) GetProjectSpec(c *gin.Context) {
	slug := strings.TrimSpace(c.Param("slug"))
	if _, ok := h.ensureProjectPermission(c, slug, false); !ok {
		return
	}

	var spec models.ProjectSpec
	if err := h.DB.First(&spec, "project_slug = ? AND team_id = ?", slug, c.GetString("team.id")).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			c.JSON(http.StatusOK, gin.H{
				"projectSlug": slug,
				"content": gin.H{
					"goals":        "",
					"features":     "",
					"systems":      "",
					"assets":       "",
					"testing":      "",
					"releaseNotes": "",
				},
				"lastVersion": 0,
				"versions":    []any{},
			})
			return
		}
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	c.JSON(http.StatusOK, spec)
}

func (h *Handler) UpsertProjectSpec(c *gin.Context) {
	slug := strings.TrimSpace(c.Param("slug"))
	project, ok := h.ensureProjectPermission(c, slug, false)
	if !ok {
		return
	}

	var req struct {
		Content map[string]any `json:"content"`
		Summary *string        `json:"summary"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.Content == nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	raw, err := json.Marshal(req.Content)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid content")
		return
	}
	userID := currentUserID(c)

	var out models.ProjectSpec
	err = h.DB.Transaction(func(tx *gorm.DB) error {
		var spec models.ProjectSpec
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&spec, "project_slug = ? AND team_id = ?", slug, project.TeamID).Error; err != nil {
			if err != gorm.ErrRecordNotFound {
				return err
			}
			spec = models.ProjectSpec{
				ID:            uuid.NewString(),
				TeamID:        project.TeamID,
				ProjectSlug:   slug,
				Content:       datatypes.JSON(raw),
				LastVersion:   1,
				LastUpdatedBy: &userID,
				LastSummary:   req.Summary,
			}
			if err := tx.Create(&spec).Error; err != nil {
				return err
			}
			version := models.ProjectSpecVersion{
				ID:        uuid.NewString(),
				SpecID:    spec.ID,
				Version:   1,
				Content:   datatypes.JSON(raw),
				Summary:   req.Summary,
				ChangedBy: &userID,
			}
			if err := tx.Create(&version).Error; err != nil {
				return err
			}
			out = spec
			return nil
		}

		nextVersion := spec.LastVersion + 1
		spec.Content = datatypes.JSON(raw)
		spec.LastVersion = nextVersion
		spec.LastUpdatedBy = &userID
		spec.LastSummary = req.Summary
		if err := tx.Save(&spec).Error; err != nil {
			return err
		}
		version := models.ProjectSpecVersion{
			ID:        uuid.NewString(),
			SpecID:    spec.ID,
			Version:   nextVersion,
			Content:   datatypes.JSON(raw),
			Summary:   req.Summary,
			ChangedBy: &userID,
		}
		if err := tx.Create(&version).Error; err != nil {
			return err
		}
		out = spec
		return nil
	})
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to save spec")
		return
	}
	c.JSON(http.StatusOK, out)
}

func (h *Handler) ListProjectSpecVersions(c *gin.Context) {
	slug := strings.TrimSpace(c.Param("slug"))
	if _, ok := h.ensureProjectPermission(c, slug, false); !ok {
		return
	}

	var spec models.ProjectSpec
	if err := h.DB.First(&spec, "project_slug = ? AND team_id = ?", slug, c.GetString("team.id")).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			c.JSON(http.StatusOK, gin.H{"items": []any{}})
			return
		}
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	var versions []models.ProjectSpecVersion
	if err := h.DB.Where("spec_id = ?", spec.ID).Order("version DESC").Find(&versions).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": versions})
}

func (h *Handler) RestoreProjectSpecVersion(c *gin.Context) {
	slug := strings.TrimSpace(c.Param("slug"))
	if _, ok := h.ensureProjectPermission(c, slug, false); !ok {
		return
	}
	versionID := strings.TrimSpace(c.Param("versionId"))
	userID := currentUserID(c)

	var out models.ProjectSpec
	err := h.DB.Transaction(func(tx *gorm.DB) error {
		var spec models.ProjectSpec
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&spec, "project_slug = ? AND team_id = ?", slug, c.GetString("team.id")).Error; err != nil {
			return err
		}

		var version models.ProjectSpecVersion
		if err := tx.First(&version, "id = ? AND spec_id = ?", versionID, spec.ID).Error; err != nil {
			return err
		}

		nextVersion := spec.LastVersion + 1
		spec.Content = version.Content
		spec.LastVersion = nextVersion
		spec.LastUpdatedBy = &userID
		restoreSummary := "restored from version " + strconv.FormatInt(version.Version, 10)
		spec.LastSummary = &restoreSummary
		if err := tx.Save(&spec).Error; err != nil {
			return err
		}

		newVersion := models.ProjectSpecVersion{
			ID:        uuid.NewString(),
			SpecID:    spec.ID,
			Version:   nextVersion,
			Content:   version.Content,
			Summary:   &restoreSummary,
			ChangedBy: &userID,
		}
		if err := tx.Create(&newVersion).Error; err != nil {
			return err
		}
		out = spec
		return nil
	})
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "spec or version not found")
			return
		}
		respondError(c, http.StatusInternalServerError, "failed to restore version")
		return
	}

	c.JSON(http.StatusOK, out)
}
