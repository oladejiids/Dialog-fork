package workers

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

const (
	placeholderSummaryNoTranscript = "## 📌 Session Overview\nA transcript could not be generated for this video, so an AI summary is currently unavailable."
	placeholderSummaryNoAudio      = "## 📌 Session Overview\nNo spoken audio was detected in this video, so there is no transcript to summarize."
	noAudioCaptionLanguage         = "zxx"
	noAudioCaptionLabel            = "No Audio"
	noAudioCaptionPlainText        = "[No spoken audio detected in this video.]"
	noAudioCaptionPlaceholderVTT   = "WEBVTT\n\n1\n00:00:00.000 --> 00:00:02.000\n[No spoken audio detected in this video.]\n"
)

func (w *VideoWorker) ensureNoAudioCaptionPlaceholder(ctx context.Context, videoID, teamID string) error {
	if strings.TrimSpace(videoID) == "" || strings.TrimSpace(teamID) == "" {
		return fmt.Errorf("video_id and team_id are required for no-audio placeholder caption")
	}

	var count int64
	if err := w.db.Model(&models.Video{}).
		Where("id = ? AND team_id = ?", videoID, teamID).
		Count(&count).Error; err != nil {
		return fmt.Errorf("failed to verify video exists before creating no-audio placeholder: %w", err)
	}
	if count == 0 {
		slog.Info("Video deleted before no-audio placeholder creation; skipping", "video_id", videoID, "team_id", teamID)
		return nil
	}

	vttKey := fmt.Sprintf("captions/%s/%s.vtt", teamID, videoID)
	if err := w.store.Put(ctx, vttKey, strings.NewReader(noAudioCaptionPlaceholderVTT), int64(len(noAudioCaptionPlaceholderVTT)), "text/vtt"); err != nil {
		return fmt.Errorf("failed to upload no-audio placeholder VTT: %w", err)
	}

	var existing models.CaptionTrack
	err := w.db.Where("video_id = ? AND lang = ?", videoID, noAudioCaptionLanguage).First(&existing).Error
	if err == nil {
		label := noAudioCaptionLabel
		updates := map[string]any{
			"label": label,
			"url":   fmt.Sprintf("/api/v1/videos/%s/captions/%s/file", videoID, existing.ID),
		}
		if existing.FileUUID == nil || strings.TrimSpace(*existing.FileUUID) == "" {
			idCopy := existing.ID
			updates["file_uuid"] = idCopy
		}
		if updateErr := w.db.Model(&models.CaptionTrack{}).Where("id = ?", existing.ID).Updates(updates).Error; updateErr != nil {
			return fmt.Errorf("failed to update no-audio placeholder caption track: %w", updateErr)
		}
		return nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return fmt.Errorf("failed to query caption tracks for no-audio placeholder: %w", err)
	}

	captionID := uuid.New().String()
	label := noAudioCaptionLabel
	caption := models.CaptionTrack{
		ID:       captionID,
		VideoID:  videoID,
		Lang:     noAudioCaptionLanguage,
		Label:    &label,
		URL:      fmt.Sprintf("/api/v1/videos/%s/captions/%s/file", videoID, captionID),
		FileUUID: &captionID,
	}
	if err := w.db.Create(&caption).Error; err != nil {
		return fmt.Errorf("failed to create no-audio placeholder caption track: %w", err)
	}

	return nil
}

func (w *VideoWorker) persistSummaryPlaceholder(videoID, teamID, summary string) error {
	placeholder := strings.TrimSpace(summary)
	if placeholder == "" {
		return fmt.Errorf("placeholder summary text cannot be empty")
	}

	now := time.Now().UTC()
	query := `
		UPDATE videos
		SET summary = ?, summary_provider = ?, summary_generated_at = ?
		WHERE id = ? AND team_id = ? AND (summary IS NULL OR TRIM(summary) = '')
	`
	if err := w.db.Exec(query, placeholder, "placeholder", now, videoID, teamID).Error; err != nil {
		return fmt.Errorf("failed to persist placeholder summary: %w", err)
	}

	return nil
}

func transcriptLooksLikeNoAudioPlaceholder(transcript string) bool {
	normalized := strings.ToLower(strings.TrimSpace(transcript))
	if normalized == "" {
		return false
	}
	return strings.Contains(normalized, strings.ToLower(noAudioCaptionPlainText))
}
