package services

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

type TranscriptService struct {
	db *gorm.DB
}

func NewTranscriptService(db *gorm.DB) *TranscriptService {
	return &TranscriptService{db: db}
}

func (s *TranscriptService) lookupUserIDFromParticipant(callID uuid.UUID, participantIdentity *string) *uuid.UUID {
	if participantIdentity == nil || *participantIdentity == "" {
		return nil
	}

	var participant models.CallParticipant
	if err := s.db.Where("call_id = ? AND participant_identity = ?", callID, *participantIdentity).
		First(&participant).Error; err != nil {
		slog.Debug("CallParticipant not found for transcript segment",
			"participant_identity", *participantIdentity,
			"call_id", callID)
		return nil
	}

	return participant.UserID
}

func (s *TranscriptService) StartTranscript(callID uuid.UUID, language string) (*models.Transcript, error) {
	return s.StartTranscriptWithID(callID, uuid.Nil, language)
}

func (s *TranscriptService) StartTranscriptWithID(callID uuid.UUID, transcriptID uuid.UUID, language string) (*models.Transcript, error) {
	transcript := &models.Transcript{
		CallID:   callID,
		Status:   "active",
		Language: language,
	}

	// Use provided transcript ID if valid
	if transcriptID != uuid.Nil {
		transcript.ID = transcriptID
	}

	if err := s.db.Create(transcript).Error; err != nil {
		return nil, fmt.Errorf("failed to create transcript: %w", err)
	}

	if err := s.db.Model(&models.Call{}).
		Where("id = ?", callID).
		Update("transcript_id", transcript.ID).Error; err != nil {
		slog.Error("Failed to update call with transcript_id", "error", err)
	}

	return transcript, nil
}

func (s *TranscriptService) AddSegment(ctx context.Context, segment *models.TranscriptSegment) error {
	// Lookup user_id from CallParticipant if not already set
	if segment.UserID == nil && segment.ParticipantIdentity != nil {
		segment.UserID = s.lookupUserIDFromParticipant(segment.CallID, segment.ParticipantIdentity)
	}

	// Deduplication: check if a similar segment already exists
	// We check for same CallID, SpeakerID (or ParticipantIdentity), and StartTimeMs
	var existing models.TranscriptSegment
	query := s.db.Where("call_id = ? AND start_time_ms = ?", segment.CallID, segment.StartTimeMs)
	if segment.SpeakerID != nil && *segment.SpeakerID != "" {
		query = query.Where("speaker_id = ?", *segment.SpeakerID)
	} else if segment.ParticipantIdentity != nil && *segment.ParticipantIdentity != "" {
		query = query.Where("participant_identity = ?", *segment.ParticipantIdentity)
	}

	if err := query.First(&existing).Error; err == nil {
		slog.Info("Skipping duplicate transcript segment",
			"call_id", segment.CallID,
			"speaker", segment.SpeakerName,
			"start_time", segment.StartTimeMs,
			"text", segment.Text[:min(20, len(segment.Text))])
		return nil
	}

	tx := s.db.WithContext(ctx).Begin()
	defer func() {
		if r := recover(); r != nil {
			tx.Rollback()
		}
	}()

	if err := tx.Create(segment).Error; err != nil {
		tx.Rollback()
		return fmt.Errorf("failed to create segment: %w", err)
	}

	if err := tx.Model(&models.Transcript{}).
		Where("id = ?", segment.TranscriptID).
		Updates(map[string]interface{}{
			"total_segments": gorm.Expr("total_segments + 1"),
			"updated_at":     time.Now(),
		}).Error; err != nil {
		tx.Rollback()
		return fmt.Errorf("failed to update transcript stats: %w", err)
	}

	if segment.SpeakerID != nil && *segment.SpeakerID != "" {
		if err := s.updateSpeakerStats(tx, segment); err != nil {
			tx.Rollback()
			return fmt.Errorf("failed to update speaker stats: %w", err)
		}
	}

	return tx.Commit().Error
}

func (s *TranscriptService) AddSegmentsBatch(ctx context.Context, segments []models.TranscriptSegment) error {
	if len(segments) == 0 {
		return nil
	}

	// Lookup user_id for all segments that need it
	callID := segments[0].CallID
	uniqueSegments := make([]models.TranscriptSegment, 0, len(segments))
	for i := range segments {
		if segments[i].UserID == nil && segments[i].ParticipantIdentity != nil {
			segments[i].UserID = s.lookupUserIDFromParticipant(callID, segments[i].ParticipantIdentity)
		}

		// Quick deduplication for batch (within the batch itself + against DB)
		var existing models.TranscriptSegment
		query := s.db.Where("call_id = ? AND start_time_ms = ?", callID, segments[i].StartTimeMs)
		if segments[i].SpeakerID != nil && *segments[i].SpeakerID != "" {
			query = query.Where("speaker_id = ?", *segments[i].SpeakerID)
		} else if segments[i].ParticipantIdentity != nil && *segments[i].ParticipantIdentity != "" {
			query = query.Where("participant_identity = ?", *segments[i].ParticipantIdentity)
		}

		if err := query.First(&existing).Error; err != nil {
			// No existing found, add to batch
			uniqueSegments = append(uniqueSegments, segments[i])
		}
	}

	if len(uniqueSegments) == 0 {
		return nil
	}
	segments = uniqueSegments

	tx := s.db.WithContext(ctx).Begin()
	defer func() {
		if r := recover(); r != nil {
			tx.Rollback()
		}
	}()

	if err := tx.CreateInBatches(segments, 100).Error; err != nil {
		tx.Rollback()
		return fmt.Errorf("failed to create segments batch: %w", err)
	}

	transcriptID := segments[0].TranscriptID
	if err := tx.Model(&models.Transcript{}).
		Where("id = ?", transcriptID).
		Updates(map[string]interface{}{
			"total_segments": gorm.Expr("total_segments + ?", len(segments)),
			"updated_at":     time.Now(),
		}).Error; err != nil {
		tx.Rollback()
		return fmt.Errorf("failed to update transcript stats: %w", err)
	}

	return tx.Commit().Error
}

func (s *TranscriptService) updateSpeakerStats(tx *gorm.DB, segment *models.TranscriptSegment) error {
	speaker := &models.TranscriptSpeaker{}

	result := tx.Where("transcript_id = ? AND speaker_id = ?", segment.TranscriptID, *segment.SpeakerID).
		First(speaker)

	if result.Error == gorm.ErrRecordNotFound {
		speaker = &models.TranscriptSpeaker{
			TranscriptID:        segment.TranscriptID,
			SpeakerID:           *segment.SpeakerID,
			ParticipantIdentity: segment.ParticipantIdentity,
			ParticipantName:     segment.SpeakerName,
			TotalSegments:       1,
			TotalDurationMs:     segment.DurationMs,
			FirstSpokeAtMs:      &segment.StartTimeMs,
			LastSpokeAtMs:       &segment.EndTimeMs,
			MappingConfidence:   0.0,
		}
		return tx.Create(speaker).Error
	}

	updates := map[string]interface{}{
		"total_segments":    gorm.Expr("total_segments + 1"),
		"total_duration_ms": gorm.Expr("total_duration_ms + ?", segment.DurationMs),
		"last_spoke_at_ms":  segment.EndTimeMs,
		"updated_at":        time.Now(),
	}

	if segment.ParticipantIdentity != nil && speaker.ParticipantIdentity == nil {
		updates["participant_identity"] = segment.ParticipantIdentity
		updates["participant_name"] = segment.SpeakerName
	}

	return tx.Model(speaker).Where("id = ?", speaker.ID).Updates(updates).Error
}

func (s *TranscriptService) CompleteTranscript(transcriptID uuid.UUID) error {
	now := time.Now()
	return s.db.Model(&models.Transcript{}).
		Where("id = ?", transcriptID).
		Updates(map[string]interface{}{
			"status":       "completed",
			"completed_at": now,
			"updated_at":   now,
		}).Error
}

func (s *TranscriptService) GetTranscript(transcriptID uuid.UUID) (*models.Transcript, error) {
	var transcript models.Transcript

	if err := s.db.
		Preload("Segments", func(db *gorm.DB) *gorm.DB {
			return db.Order("sequence_number ASC")
		}).
		Preload("Speakers").
		First(&transcript, "id = ?", transcriptID).Error; err != nil {
		return nil, err
	}

	return &transcript, nil
}

func (s *TranscriptService) GetCallTranscript(callID uuid.UUID) (*models.Transcript, error) {
	var transcript models.Transcript

	if err := s.db.
		Preload("Segments", func(db *gorm.DB) *gorm.DB {
			return db.Order("sequence_number ASC")
		}).
		Preload("Speakers").
		Where("call_id = ?", callID).
		First(&transcript).Error; err != nil {
		return nil, err
	}

	return &transcript, nil
}

func (s *TranscriptService) ExportAsText(transcriptID uuid.UUID) (string, error) {
	transcript, err := s.GetTranscript(transcriptID)
	if err != nil {
		return "", err
	}

	var output string
	for _, segment := range transcript.Segments {
		speakerName := "Unknown"
		if segment.SpeakerName != nil {
			speakerName = *segment.SpeakerName
		} else if segment.ParticipantIdentity != nil {
			speakerName = *segment.ParticipantIdentity
		}

		timestamp := formatTimestamp(segment.StartTimeMs)
		output += fmt.Sprintf("[%s] %s: %s\n", timestamp, speakerName, segment.Text)
	}

	return output, nil
}

func (s *TranscriptService) ExportAsSRT(transcriptID uuid.UUID) (string, error) {
	transcript, err := s.GetTranscript(transcriptID)
	if err != nil {
		return "", err
	}

	var output string
	for i, segment := range transcript.Segments {
		startTime := formatSRTTimestamp(segment.StartTimeMs)
		endTime := formatSRTTimestamp(segment.EndTimeMs)

		speakerPrefix := ""
		if segment.SpeakerName != nil {
			speakerPrefix = *segment.SpeakerName + ": "
		}

		output += fmt.Sprintf("%d\n%s --> %s\n%s%s\n\n",
			i+1, startTime, endTime, speakerPrefix, segment.Text)
	}

	return output, nil
}

func formatTimestamp(ms int64) string {
	seconds := ms / 1000
	minutes := seconds / 60
	hours := minutes / 60
	return fmt.Sprintf("%02d:%02d:%02d", hours, minutes%60, seconds%60)
}

func formatSRTTimestamp(ms int64) string {
	seconds := ms / 1000
	minutes := seconds / 60
	hours := minutes / 60
	milliseconds := ms % 1000
	return fmt.Sprintf("%02d:%02d:%02d,%03d",
		hours, minutes%60, seconds%60, milliseconds)
}
func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
