package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/livekit/protocol/auth"
	"github.com/livekit/protocol/webhook"
	"gorm.io/gorm"
)

type LiveKitEgressWebhook struct {
	Event       string              `json:"event"`
	EgressInfo  *LiveKitEgressInfo  `json:"egressInfo"`
	Room        *LiveKitRoom        `json:"room,omitempty"`
	Participant *WebhookParticipant `json:"participant,omitempty"`
	Track       *WebhookTrack       `json:"track,omitempty"`
}

type WebhookParticipant struct {
	Identity string `json:"identity"`
	Name     string `json:"name"`
}

type WebhookTrack struct {
	SID      string `json:"sid"`
	Type     string `json:"type"`     // May not be present in all webhooks
	MimeType string `json:"mimeType"` // Used to determine audio vs video
	Name     string `json:"name"`
	Source   string `json:"source"` // Values like "MICROPHONE", "CAMERA", "SCREEN_SHARE"
}

type LiveKitEgressInfo struct {
	EgressID  string                 `json:"egressId"`
	RoomID    string                 `json:"roomId"`
	Status    string                 `json:"status"`
	File      *LiveKitEgressFile     `json:"file,omitempty"`
	Stream    *LiveKitEgressStream   `json:"stream,omitempty"`
	Segments  []LiveKitEgressSegment `json:"segments,omitempty"`
	Error     string                 `json:"error,omitempty"`
	StartedAt int64                  `json:"startedAt,string"`
	EndedAt   int64                  `json:"endedAt,string"`
}

type LiveKitRoom struct {
	Name string `json:"name"`
	SID  string `json:"sid"`
}

type LiveKitEgressFile struct {
	Location string `json:"location"`
	Size     int64  `json:"size,string"`
}

type LiveKitEgressStream struct {
	URL string `json:"url"`
}

type LiveKitEgressSegment struct {
	Location string `json:"location"`
	Size     int64  `json:"size,string"`
}

func (h *Handler) HandleLiveKitWebhook(c *gin.Context) {

	body, err := io.ReadAll(c.Request.Body)
	if err != nil {
		slog.Error("Failed to read webhook body", "error", err)
		respondError(c, http.StatusBadRequest, "Failed to read request body")
		return
	}
	c.Request.Body = io.NopCloser(bytes.NewBuffer(body))

	authHeader := c.GetHeader("Authorization")

	apiKey := os.Getenv("LIVEKIT_API_KEY")
	apiSecret := os.Getenv("LIVEKIT_API_SECRET")

	if apiKey == "" || apiSecret == "" {
		slog.Error("LIVEKIT_API_KEY or LIVEKIT_API_SECRET not configured")
		respondError(c, http.StatusInternalServerError, "Server configuration error")
		return
	}

	authProvider := auth.NewSimpleKeyProvider(apiKey, apiSecret)
	_, err = webhook.ReceiveWebhookEvent(c.Request, authProvider)
	if err != nil {
		slog.Warn("Webhook authentication failed",
			"error", err,
			"ip", c.ClientIP(),
			"auth_header_prefix", authHeader[:min(30, len(authHeader))])
		respondError(c, http.StatusUnauthorized, "Unauthorized")
		return
	}

	var webhookData LiveKitEgressWebhook
	if err := json.Unmarshal(body, &webhookData); err != nil {
		slog.Error("Failed to parse webhook payload", "error", err)
		respondError(c, http.StatusBadRequest, "Invalid webhook payload")
		return
	}

	// Log webhook event with safe nil checks
	logFields := []interface{}{
		"event", webhookData.Event,
	}
	if webhookData.Room != nil {
		logFields = append(logFields, "room", webhookData.Room.Name)
	}
	if webhookData.Participant != nil {
		logFields = append(logFields, "participant", webhookData.Participant.Identity)
	}
	slog.Info("Received LiveKit webhook", logFields...)

	// Extract Egress info if present (used for recording events)
	egressID := ""
	status := ""

	if webhookData.EgressInfo != nil {
		egressID = webhookData.EgressInfo.EgressID
		status = webhookData.EgressInfo.Status
	}

	switch webhookData.Event {
	case "participant_joined", "participant_left":
		if webhookData.Room == nil {
			slog.Error("Received participant event but Room is nil")
			respondError(c, http.StatusBadRequest, "Missing room info")
			return
		}

		// Find the call
		var call models.Call
		if err := h.DB.Where("room_name = ? AND status = 'active'", webhookData.Room.Name).First(&call).Error; err != nil {
			c.JSON(http.StatusOK, gin.H{"message": "No active call found, ignoring event"})
			return
		}

		// Update participant count from LiveKit API (Authoritative source)
		// This handles the "bot" check automatically by filtering them out
		participants, err := h.LiveKit.ListParticipants(webhookData.Room.Name)
		if err != nil {
			slog.Error("Failed to list participants from LiveKit", "error", err, "room", webhookData.Room.Name)
			// Fallback: don't error out the hook, but we can't be sure about count
			c.JSON(http.StatusOK, gin.H{"message": "Participant event processed (failed to verify count)"})
			return
		}

		// Count human participants
		humanCount := 0
		var identities []string
		for _, p := range participants {
			isAutomated := services.IsAutomatedParticipantIdentity(p.Identity)
			identities = append(identities, fmt.Sprintf("%s(automated=%v)", p.Identity, isAutomated))
			if !isAutomated {
				humanCount++
			}
		}

		slog.Info("Processed participant event",
			"event", webhookData.Event,
			"room", webhookData.Room.Name,
			"humans", humanCount,
			"total_lk", len(participants),
			"identities", identities,
		)

		// Update DB with authoritative count
		updates := map[string]interface{}{
			"active_participant_count": humanCount,
		}

		if humanCount == 0 {
			now := time.Now()
			updates["last_empty_at"] = &now

			slog.Info("Room is empty of humans, scheduling graceful call termination",
				"room", webhookData.Room.Name,
				"call_id", call.ID,
				"event", webhookData.Event)

			// End immediately when the last human leaves.
			// We still keep MeetingMonitorJob as a safety fallback for missed webhooks.
			if webhookData.Event == "participant_left" {
				callID := call.ID
				roomName := webhookData.Room.Name
				go h.endCallWhenRoomIsEmpty(callID, roomName)
			}
		} else {
			// Not empty, ensure last_empty_at is nil
			updates["last_empty_at"] = nil

			// Check for transcription agent and dispatch if missing (only on participant_joined)
			if webhookData.Event == "participant_joined" {
				slog.Info("Checking for transcription agent",
					"room", webhookData.Room.Name,
					"human_count", humanCount,
					"total_participants", len(participants))

				// Count existing agents to prevent multiple dispatches
				agentCount := 0
				for _, p := range participants {
					if strings.HasPrefix(p.Identity, "agent-AJ_") {
						agentCount++
					}
				}

				slog.Info("Agent count check",
					"room", webhookData.Room.Name,
					"agent_count", agentCount,
					"total_participants", len(participants))

				if agentCount == 0 {
					// Double-check using the service method
					hasAgent, err := h.LiveKit.HasTranscriptionAgent(webhookData.Room.Name)
					if err != nil {
						slog.Warn("Failed to check transcription agent presence",
							"error", err,
							"room", webhookData.Room.Name)
					} else if !hasAgent {
						slog.Info("No agent found, attempting to dispatch",
							"room", webhookData.Room.Name,
							"agent_count_from_check", 0)

						// Throttle dispatches - don't dispatch if we already did recently
						h.DispatchMu.Lock()
						lastDispatch, exists := h.PendingDispatches[webhookData.Room.Name]
						if exists && time.Since(lastDispatch) < 30*time.Second {
							h.DispatchMu.Unlock()
							slog.Info("Throttling transcription agent dispatch, already dispatched recently",
								"room", webhookData.Room.Name,
								"last_dispatch", lastDispatch)
						} else {
							h.PendingDispatches[webhookData.Room.Name] = time.Now()
							h.DispatchMu.Unlock()

							if err := h.LiveKit.DispatchTranscriptionAgent(webhookData.Room.Name); err != nil {
								slog.Error("Failed to dispatch transcription agent",
									"error", err,
									"room", webhookData.Room.Name)
								// Clear from pending if it failed immediately
								h.DispatchMu.Lock()
								delete(h.PendingDispatches, webhookData.Room.Name)
								h.DispatchMu.Unlock()
							} else {
								slog.Info("Successfully dispatched transcription agent after participant joined",
									"room", webhookData.Room.Name)
							}
						}
					} else {
						slog.Info("Transcription agent found via service check, skipping dispatch",
							"room", webhookData.Room.Name)
					}
				} else {
					slog.Info("Transcription agent(s) already present, skipping dispatch",
						"room", webhookData.Room.Name,
						"agent_count", agentCount)
				}
			}
		}

		h.DB.Model(&call).Updates(updates)

		// Handle specific Join/Leave events for CallParticipants table
		if webhookData.Participant != nil {
			identity := webhookData.Participant.Identity

			userID, err := extractUUID(identity)
			if err != nil {
				slog.Warn("Participant identity is not a valid UUID, skipping activity tracking", "identity", identity)
			} else {
				switch webhookData.Event {
				case "participant_joined":
					if err := h.ActivityService.LogJoin(call.ID, userID); err != nil {
						slog.Error("Failed to log participant join activity", "err", err, "identity", identity)
					}

					// Upsert CallParticipant with user_id to ensure mapping exists
					var participant models.CallParticipant
					result := h.DB.Where("call_id = ? AND participant_identity = ?", call.ID, identity).
						First(&participant)

					if result.Error == gorm.ErrRecordNotFound {
						// Create new participant record if it doesn't exist
						participant = models.CallParticipant{
							CallID:              call.ID,
							ParticipantIdentity: identity,
							UserID:              &userID,
							DisplayName:         webhookData.Participant.Name,
						}
						if err := h.DB.Create(&participant).Error; err != nil {
							slog.Error("Failed to create CallParticipant from webhook", "err", err, "identity", identity, "call_id", call.ID)
						} else {
							slog.Info("Created CallParticipant from webhook", "identity", identity, "user_id", userID, "call_id", call.ID)
						}
					} else if result.Error == nil && participant.UserID == nil {
						// Update existing participant with user_id if missing
						participant.UserID = &userID
						if err := h.DB.Save(&participant).Error; err != nil {
							slog.Error("Failed to update CallParticipant user_id", "err", err, "identity", identity, "call_id", call.ID)
						} else {
							slog.Info("Updated CallParticipant with user_id from webhook", "identity", identity, "user_id", userID, "call_id", call.ID)
						}
					}

				case "participant_left":
					if err := h.ActivityService.LogLeave(call.ID, userID); err != nil {
						slog.Error("Failed to log participant leave activity", "err", err, "identity", identity)
					}
				}
			}

			if webhookData.Event == "participant_left" {
				now := time.Now()
				// Update all active sessions for this identity in this call (should be one)
				if err := h.DB.Model(&models.CallParticipant{}).
					Where("call_id = ? AND participant_identity = ? AND left_at IS NULL", call.ID, identity).
					Update("left_at", now).Error; err != nil {
					slog.Error("failed to update participant left_at", "err", err, "identity", identity)
				}
			}
		}

		c.JSON(http.StatusOK, gin.H{"message": "Participant event processed"})

	case "track_published", "track_unpublished":
		if webhookData.Track == nil || webhookData.Room == nil || webhookData.Participant == nil {
			slog.Warn("Incomplete track event data", "event", webhookData.Event)
			c.JSON(http.StatusOK, gin.H{"message": "Track event processed (incomplete data)"})
			return
		}

		track := webhookData.Track

		var call models.Call
		if err := h.DB.Where("room_name = ? AND status = 'active'", webhookData.Room.Name).First(&call).Error; err != nil {
			c.JSON(http.StatusOK, gin.H{"message": "No active call found, ignoring track event"})
			return
		}

		userID, err := extractUUID(webhookData.Participant.Identity)
		if err != nil {
			c.JSON(http.StatusOK, gin.H{"message": "Track event processed (invalid identity)"})
			return
		}

		trackSID := track.SID
		trackName := track.Name
		trackSource := strings.ToUpper(track.Source) // Normalize to uppercase

		// Determine track type from mimeType if type is not provided
		trackType := strings.ToLower(track.Type) // Normalize to lowercase for consistent comparison
		if trackType == "" && track.MimeType != "" {
			if strings.HasPrefix(strings.ToLower(track.MimeType), "audio/") {
				trackType = "audio"
			} else if strings.HasPrefix(strings.ToLower(track.MimeType), "video/") {
				trackType = "video"
			}
		}

		if trackType == "" {
			c.JSON(http.StatusOK, gin.H{"message": "Unknown track type"})
			return
		}

		var deviceType models.DeviceType
		switch trackType {
		case "audio":
			deviceType = models.DeviceTypeMicrophone
		case "video":
			if trackSource == "SCREEN_SHARE" || trackSource == "SCREEN_SHARE_AUDIO" {
				// Handle screen share separately
				var activityType models.ActivityType
				if webhookData.Event == "track_published" {
					activityType = models.ActivityTypeScreenShareStart
				} else {
					activityType = models.ActivityTypeScreenShareStop
				}

				if err := h.ActivityService.LogActivity(call.ID, userID, activityType, nil); err != nil {
					slog.Error("Failed to log screen share", "err", err, "type", activityType)
				}
				c.JSON(http.StatusOK, gin.H{"message": "Screen share event processed"})
				return
			}
			deviceType = models.DeviceTypeCamera
		default:
			c.JSON(http.StatusOK, gin.H{"message": "Unsupported track type"})
			return
		}

		action := models.ToggleActionEnable
		if webhookData.Event == "track_unpublished" {
			action = models.ToggleActionDisable
		}

		req := models.DeviceToggleRequest{
			CallID:     call.ID,
			UserID:     userID,
			DeviceType: deviceType,
			Action:     action,
			Device: models.Device{
				ID:   trackSID,
				Name: trackName,
			},
		}

		if err := h.ActivityService.LogDeviceToggle(req); err != nil {
			slog.Error("Failed to log device toggle", "err", err)
		}

		c.JSON(http.StatusOK, gin.H{"message": "Track event processed"})

	case "egress_ended":
		if webhookData.EgressInfo == nil {
			slog.Error("Received egress_ended but EgressInfo is nil")
			respondError(c, http.StatusBadRequest, "Missing egressInfo")
			return
		}

		var recording models.CallRecording
		if err := h.DB.Where("egress_id = ?", egressID).First(&recording).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				slog.Warn("Recording not found in DB", "egress_id", egressID)
				c.JSON(http.StatusOK, gin.H{"message": "Recording not found"})
				return
			}
			slog.Error("DB error fetching recording", "error", err, "egress_id", egressID)
			respondError(c, http.StatusInternalServerError, "Failed to fetch recording")
			return
		}
		slog.Info("Recording found", "recording_id", recording.ID, "video_id", recording.VideoID)

		switch status {
		case "EGRESS_COMPLETE":
			storagePath := ""
			info := webhookData.EgressInfo

			if info.File != nil && info.File.Location != "" {
				originalLocation := info.File.Location
				storagePath = extractPathFromGCSURI(originalLocation)
				slog.Info("Extracted storage path from webhook",
					"original_location", originalLocation,
					"extracted_path", storagePath,
					"recording_id", recording.ID)
			} else if len(info.Segments) > 0 && info.Segments[0].Location != "" {
				originalLocation := info.Segments[0].Location
				storagePath = extractPathFromGCSURI(originalLocation)
				slog.Info("Extracted storage path from webhook segment",
					"original_location", originalLocation,
					"extracted_path", storagePath,
					"recording_id", recording.ID)
			} else {
				slog.Warn("No file/segment location found in webhook")
			}

			if storagePath == "" {
				slog.Error("Create failed: No storage path derived")
				recording.Status = "failed"
				h.DB.Save(&recording)
				c.JSON(http.StatusOK, gin.H{"message": "No storage path found"})
				return
			}

			now := time.Now()
			recording.Status = "completed"
			recording.StoragePath = storagePath
			recording.CompletedAt = &now

			if err := h.DB.Save(&recording).Error; err != nil {
				slog.Error("Failed to update recording status", "error", err)
				respondError(c, http.StatusInternalServerError, "Failed to update recording")
				return
			}

			// Zero-copy flow: process video if VideoID is linked
			if recording.VideoID != nil && *recording.VideoID != "" {
				var video models.Video
				if err := h.DB.First(&video, "id = ?", *recording.VideoID).Error; err != nil {
					slog.Error("Failed to find video record", "error", err, "video_id", *recording.VideoID)
				} else {
					// Update video metadata but keep state as "recording" until file is confirmed to exist
					if info.File != nil {
						size := info.File.Size
						video.FileSizeBytes = &size
					}

					if info.EndedAt > info.StartedAt {
						durationNs := info.EndedAt - info.StartedAt
						duration := float64(durationNs) / 1e9
						video.DurationSec = &duration
					}

					if err := h.DB.Save(&video).Error; err != nil {
						slog.Error("Failed to update video metadata", "error", err)
					} else {
						fileSize := int64(0)
						if info.File != nil {
							fileSize = info.File.Size
						}

						// Check file existence immediately - if exists, process immediately (no delay)
						// If not exists, calculate delay and retry
						startedAt := info.StartedAt
						endedAt := info.EndedAt
						go func(videoID, teamID, storagePath string, fileSize int64, startedAt, endedAt int64) {
							startTime := time.Now()
							ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
							defer cancel()

							slog.Info("Checking if video file is available before processing",
								"video_id", videoID,
								"file_size_mb", float64(fileSize)/(1024*1024),
								"storage_path", storagePath)

							exists, err := h.Store.FileExists(ctx, storagePath)
							if err != nil {
								slog.Warn("Failed to check file existence, will wait and retry",
									"error", err,
									"video_id", videoID,
									"storage_path", storagePath)
								exists = false
							}

							if exists {
								// File exists - process immediately (no delay)
								slog.Info("File already available, updating state to processing and starting immediately",
									"video_id", videoID,
									"elapsed_seconds", time.Since(startTime).Seconds())

								// Update state to "processing" and start processing immediately
								if err := h.DB.Model(&models.Video{}).
									Where("id = ?", videoID).
									Update("state", models.VideoStateProcessing).Error; err != nil {
									slog.Error("Failed to update video state to processing", "error", err, "video_id", videoID)
									return
								}

								h.VideoWorker.ProcessVideo(videoID, teamID)
								return
							}

							// File doesn't exist - calculate delay and wait
							processingDelay := calculateProcessingDelay(fileSize, startedAt, endedAt)
							slog.Info("File not yet available, waiting for LiveKit upload",
								"video_id", videoID,
								"delay_seconds", processingDelay.Seconds(),
								"storage_path", storagePath)

							time.Sleep(processingDelay)

							// After delay, check again with retries
							exists, err = h.waitForFileExists(ctx, storagePath, 5*time.Minute)
							if err != nil {
								slog.Error("File not found after delay and retries",
									"error", err,
									"video_id", videoID,
									"storage_path", storagePath,
									"delay_seconds", processingDelay.Seconds(),
									"total_elapsed_seconds", time.Since(startTime).Seconds())

								h.DB.Model(&models.Video{}).
									Where("id = ?", videoID).
									Update("state", models.VideoStateFailed)
								return
							}

							if !exists {
								slog.Error("File does not exist after delay",
									"video_id", videoID,
									"storage_path", storagePath,
									"total_elapsed_seconds", time.Since(startTime).Seconds())

								h.DB.Model(&models.Video{}).
									Where("id = ?", videoID).
									Update("state", models.VideoStateFailed)
								return
							}

							// File became available after delay
							slog.Info("File became available after delay, updating state to processing",
								"video_id", videoID,
								"total_elapsed_seconds", time.Since(startTime).Seconds())

							// Update state to "processing" and start processing
							if err := h.DB.Model(&models.Video{}).
								Where("id = ?", videoID).
								Update("state", models.VideoStateProcessing).Error; err != nil {
								slog.Error("Failed to update video state to processing", "error", err, "video_id", videoID)
								return
							}

							h.VideoWorker.ProcessVideo(videoID, teamID)
						}(video.ID, recording.TeamID, storagePath, fileSize, startedAt, endedAt)
					}
				}
			}

			c.JSON(http.StatusOK, gin.H{"message": "Webhook processed"})
		case "EGRESS_FAILED", "EGRESS_ABORTED":
			slog.Error("Webhook reported FAILURE", "status", status, "error", webhookData.EgressInfo.Error)
			recording.Status = "failed"
			h.DB.Save(&recording)
			c.JSON(http.StatusOK, gin.H{"message": "Recording failed"})
		default:
			slog.Info("Unhandled status", "status", status)
			c.JSON(http.StatusOK, gin.H{"message": "Unknown status"})
		}

	default:
		slog.Info("Ignoring webhook event", "event", webhookData.Event)
		c.JSON(http.StatusOK, gin.H{"message": "Event ignored"})
	}
}

func extractPathFromGCSURI(uri string) string {
	if strings.HasPrefix(uri, "gs://") {
		parts := strings.SplitN(strings.TrimPrefix(uri, "gs://"), "/", 2)
		if len(parts) == 2 {
			return parts[1]
		}
	}
	if strings.HasPrefix(uri, "s3://") {
		parts := strings.SplitN(strings.TrimPrefix(uri, "s3://"), "/", 2)
		if len(parts) == 2 {
			return parts[1]
		}
	}
	if strings.HasPrefix(uri, "https://") || strings.HasPrefix(uri, "http://") {
		parsedURL, err := url.Parse(uri)
		if err == nil {
			path := strings.TrimPrefix(parsedURL.Path, "/")
			if path != "" {
				return path
			}
		}
	}
	return uri
}

func calculateProcessingDelay(fileSize int64, startedAt, endedAt int64) time.Duration {
	baseDelay := 30 * time.Second
	if envDelay := os.Getenv("RECORDING_PROCESSING_DELAY_SECONDS"); envDelay != "" {
		if parsed, err := strconv.Atoi(envDelay); err == nil && parsed > 0 {
			baseDelay = time.Duration(parsed) * time.Second
		}
	}

	if fileSize > 0 && endedAt > startedAt {
		recordingDuration := float64(endedAt-startedAt) / 1e9
		sizeBasedDelay := time.Duration(recordingDuration) * time.Second
		if sizeBasedDelay > baseDelay {
			baseDelay = sizeBasedDelay
		}
	}

	return baseDelay
}

func (h *Handler) waitForFileExists(ctx context.Context, storagePath string, maxWait time.Duration) (bool, error) {
	startTime := time.Now()
	retryDelay := 5 * time.Second
	maxRetries := 10

	for attempt := 1; attempt <= maxRetries; attempt++ {
		if time.Since(startTime) > maxWait {
			return false, fmt.Errorf("file not found after %v", maxWait)
		}

		exists, err := h.Store.FileExists(ctx, storagePath)
		if err != nil {
			slog.Warn("Failed to check file existence", "error", err, "path", storagePath, "attempt", attempt)
		} else if exists {
			slog.Info("File exists in storage", "path", storagePath, "attempt", attempt, "elapsed", time.Since(startTime))
			return true, nil
		}

		if attempt < maxRetries {
			select {
			case <-ctx.Done():
				return false, ctx.Err()
			case <-time.After(retryDelay):
				retryDelay = time.Duration(float64(retryDelay) * 1.5)
			}
		}
	}

	return false, fmt.Errorf("file not found after %d attempts", maxRetries)
}

func (h *Handler) endCallWhenRoomIsEmpty(callID uuid.UUID, roomName string) {
	var call models.Call
	if err := h.DB.Where("id = ? AND status = ?", callID, "active").First(&call).Error; err != nil {
		if err != gorm.ErrRecordNotFound {
			slog.Error("Failed to fetch active call for empty-room termination",
				"call_id", callID,
				"room", roomName,
				"error", err)
		}
		return
	}

	if h.LiveKit != nil {
		participants, err := h.LiveKit.ListParticipants(call.RoomName)
		if err == nil {
			humanCount := 0
			for _, p := range participants {
				if !services.IsAutomatedParticipantIdentity(p.Identity) {
					humanCount++
				}
			}

			// A user rejoined before shutdown started, so keep the call alive.
			if humanCount > 0 {
				slog.Info("Skipping empty-room termination because humans rejoined",
					"call_id", call.ID,
					"room", call.RoomName,
					"human_count", humanCount)
				h.DB.Model(&call).Updates(map[string]interface{}{
					"active_participant_count": humanCount,
					"last_empty_at":            nil,
				})
				return
			}
		} else {
			// If the room is already gone, proceed with DB cleanup.
			isRoomNotFound := strings.Contains(err.Error(), "room not found") ||
				strings.Contains(err.Error(), "Room could not be found") ||
				strings.Contains(err.Error(), "requested room does not exist")

			if !isRoomNotFound {
				slog.Warn("Failed to re-verify room emptiness before termination; skipping",
					"call_id", call.ID,
					"room", call.RoomName,
					"error", err)
				return
			}
		}

		// Stop active recordings before ending the call so final output is flushed.
		var activeRecordings []models.CallRecording
		if err := h.DB.Where("call_id = ? AND status = ?", call.ID, "processing").Find(&activeRecordings).Error; err != nil {
			slog.Error("Failed to fetch active recordings for empty-room termination",
				"call_id", call.ID,
				"error", err)
		} else {
			stoppedAny := false
			for _, recording := range activeRecordings {
				if strings.TrimSpace(recording.EgressID) == "" {
					continue
				}
				if err := h.LiveKit.StopRecording(recording.EgressID); err != nil {
					slog.Error("Failed to stop recording during empty-room termination",
						"call_id", call.ID,
						"egress_id", recording.EgressID,
						"error", err)
				} else {
					stoppedAny = true
				}
			}

			if stoppedAny {
				time.Sleep(2 * time.Second)
			}
		}
	}

	if err := h.terminateCall(&call, "", "", "all_participants_left"); err != nil {
		slog.Error("Failed to terminate call after room became empty",
			"call_id", call.ID,
			"room", call.RoomName,
			"error", err)
		return
	}

	slog.Info("Terminated call after last participant left",
		"call_id", call.ID,
		"room", call.RoomName)
}
