package services

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"strings"
	"time"

	"github.com/livekit/protocol/auth"
	"github.com/livekit/protocol/livekit"
	lksdk "github.com/livekit/server-sdk-go/v2"
)

const (
	RecordingTypeRoomComposite = "room_composite"
	RecordingTypeWeb           = "web"
)

type LiveKitService struct {
	apiKey    string
	apiSecret string
	url       string
}

func NewLiveKitService() (*LiveKitService, error) {
	apiKey := os.Getenv("LIVEKIT_API_KEY")
	apiSecret := os.Getenv("LIVEKIT_API_SECRET")
	url := os.Getenv("LIVEKIT_URL")

	if apiKey == "" {
		return nil, errors.New("LIVEKIT_API_KEY environment variable is required")
	}
	if apiSecret == "" {
		return nil, errors.New("LIVEKIT_API_SECRET environment variable is required")
	}
	if url == "" {
		return nil, errors.New("LIVEKIT_URL environment variable is required")
	}

	return &LiveKitService{
		apiKey:    apiKey,
		apiSecret: apiSecret,
		url:       url,
	}, nil
}

func (s *LiveKitService) GenerateToken(roomName, participantID, displayName string) (string, error) {
	if roomName == "" {
		return "", errors.New("room name is required")
	}
	if participantID == "" {
		return "", errors.New("participant ID is required")
	}
	if displayName == "" {
		return "", errors.New("display name is required")
	}

	at := auth.NewAccessToken(s.apiKey, s.apiSecret)

	canPublish := true
	canSubscribe := true
	canPublishData := true

	grant := &auth.VideoGrant{
		RoomJoin:       true,
		Room:           roomName,
		CanPublish:     &canPublish,
		CanSubscribe:   &canSubscribe,
		CanPublishData: &canPublishData,
	}

	at.AddGrant(grant).
		SetIdentity(participantID).
		SetName(displayName).
		SetValidFor(24 * time.Hour)

	return at.ToJWT()
}

// GenerateRecordingBotToken generates a LiveKit token for recording bot (headless browser)
// Recording bot has read-only permissions: can subscribe but cannot publish
// Recording bot is hidden from participant list
func (s *LiveKitService) GenerateRecordingBotToken(roomName, participantID, displayName string) (string, error) {
	if roomName == "" {
		return "", errors.New("room name is required")
	}
	if participantID == "" {
		return "", errors.New("participant ID is required")
	}
	if displayName == "" {
		return "", errors.New("display name is required")
	}

	at := auth.NewAccessToken(s.apiKey, s.apiSecret)

	// Recording bot: subscribe only, no publish, no data publish
	canPublish := false
	canSubscribe := true
	canPublishData := false
	hidden := true // Hide from participant list

	grant := &auth.VideoGrant{
		RoomJoin:       true,
		Room:           roomName,
		CanPublish:     &canPublish,
		CanSubscribe:   &canSubscribe,
		CanPublishData: &canPublishData,
		Hidden:         hidden,
	}

	at.AddGrant(grant).
		SetIdentity(participantID).
		SetName(displayName).
		SetValidFor(24 * time.Hour)

	return at.ToJWT()
}

func (s *LiveKitService) StartRecording(roomName string, recordingType string, callID string) (string, error) {
	if roomName == "" {
		return "", errors.New("room name is required")
	}

	if recordingType == "" {
		recordingType = strings.TrimSpace(os.Getenv("LIVEKIT_RECORDING_TYPE"))
		if recordingType == "" {
			recordingType = RecordingTypeRoomComposite
		}
	}

	if recordingType != RecordingTypeRoomComposite && recordingType != RecordingTypeWeb {
		return "", fmt.Errorf("invalid recording type: %s (must be %s or %s)", recordingType, RecordingTypeRoomComposite, RecordingTypeWeb)
	}

	switch recordingType {
	case RecordingTypeWeb:
		return s.startWebRecording(roomName, callID)
	case RecordingTypeRoomComposite:
		fallthrough
	default:
		return s.startRoomCompositeRecording(roomName)
	}
}

func (s *LiveKitService) startRoomCompositeRecording(roomName string) (string, error) {
	bucketName := strings.TrimSpace(os.Getenv("LIVEKIT_RECORDING_BUCKET"))
	if bucketName == "" {
		return "", errors.New("LIVEKIT_RECORDING_BUCKET environment variable is required for recording")
	}

	egressClient := lksdk.NewEgressClient(s.url, s.apiKey, s.apiSecret)

	outputPath := fmt.Sprintf("recordings/calls/%s/%s.mp4",
		roomName,
		time.Now().Format("2006-01-02_15-04-05"),
	)

	credentialsJSON, err := s.loadGCSCredentials()
	if err != nil {
		return "", fmt.Errorf("failed to load GCS credentials: %w", err)
	}

	request := &livekit.RoomCompositeEgressRequest{
		RoomName: roomName,
		Layout:   "grid",
		Output: &livekit.RoomCompositeEgressRequest_File{
			File: &livekit.EncodedFileOutput{
				FileType: livekit.EncodedFileType_MP4,
				Filepath: outputPath,
				Output: &livekit.EncodedFileOutput_Gcp{
					Gcp: &livekit.GCPUpload{
						Bucket:      bucketName,
						Credentials: credentialsJSON,
					},
				},
			},
		},
	}

	slog.Info("Starting LiveKit Room Composite recording", "room", roomName, "bucket", bucketName, "output_path", outputPath, "livekit_url", s.url)

	info, err := egressClient.StartRoomCompositeEgress(context.Background(), request)
	if err != nil {
		slog.Error("Failed to start LiveKit Room Composite recording", "error", err, "room", roomName, "bucket", bucketName, "output_path", outputPath)
		return "", fmt.Errorf("failed to start recording: %w", err)
	}

	slog.Info("LiveKit Room Composite recording started successfully", "egress_id", info.EgressId, "room", roomName, "bucket", bucketName, "output_path", outputPath)

	return info.EgressId, nil
}

func (s *LiveKitService) startWebRecording(roomName string, callID string) (string, error) {
	if callID == "" {
		return "", errors.New("call ID is required for web recording")
	}

	bucketName := strings.TrimSpace(os.Getenv("LIVEKIT_RECORDING_BUCKET"))
	if bucketName == "" {
		return "", errors.New("LIVEKIT_RECORDING_BUCKET environment variable is required for recording")
	}

	frontendBaseURL := strings.TrimSpace(os.Getenv("FRONTEND_BASE_URL"))
	if frontendBaseURL == "" {
		frontendBaseURL = "http://localhost:5173"
		slog.Warn("FRONTEND_BASE_URL not set, using default", "default", frontendBaseURL)
	}

	egressClient := lksdk.NewEgressClient(s.url, s.apiKey, s.apiSecret)

	outputPath := fmt.Sprintf("recordings/calls/%s/%s.mp4",
		roomName,
		time.Now().Format("2006-01-02_15-04-05"),
	)

	credentialsJSON, err := s.loadGCSCredentials()
	if err != nil {
		return "", fmt.Errorf("failed to load GCS credentials: %w", err)
	}

	// Add recordingBot parameter to identify headless browser
	// This allows frontend to bypass auth and use special recording bot identity
	webURL := fmt.Sprintf("%s/live-call/%s?recordingBot=true", strings.TrimSuffix(frontendBaseURL, "/"), callID)

	request := &livekit.WebEgressRequest{
		Url: webURL,
		Output: &livekit.WebEgressRequest_File{
			File: &livekit.EncodedFileOutput{
				FileType: livekit.EncodedFileType_MP4,
				Filepath: outputPath,
				Output: &livekit.EncodedFileOutput_Gcp{
					Gcp: &livekit.GCPUpload{
						Bucket:      bucketName,
						Credentials: credentialsJSON,
					},
				},
			},
		},
	}

	slog.Info("Starting LiveKit Web recording", "room", roomName, "call_id", callID, "web_url", webURL, "bucket", bucketName, "output_path", outputPath, "livekit_url", s.url)

	info, err := egressClient.StartWebEgress(context.Background(), request)
	if err != nil {
		slog.Error("Failed to start LiveKit Web recording", "error", err, "room", roomName, "call_id", callID, "web_url", webURL, "bucket", bucketName, "output_path", outputPath)
		return "", fmt.Errorf("failed to start web recording: %w", err)
	}

	slog.Info("LiveKit Web recording started successfully", "egress_id", info.EgressId, "room", roomName, "call_id", callID, "web_url", webURL, "bucket", bucketName, "output_path", outputPath)

	return info.EgressId, nil
}

func (s *LiveKitService) StopRecording(egressID string) error {
	if egressID == "" {
		return errors.New("egress ID is required")
	}

	egressClient := lksdk.NewEgressClient(s.url, s.apiKey, s.apiSecret)

	_, err := egressClient.StopEgress(context.Background(), &livekit.StopEgressRequest{
		EgressId: egressID,
	})

	if err != nil {
		return fmt.Errorf("failed to stop recording: %w", err)
	}

	return nil
}

func (s *LiveKitService) GetEgressStatus(egressID string) (*livekit.EgressInfo, error) {
	if egressID == "" {
		return nil, errors.New("egress ID is required")
	}

	egressClient := lksdk.NewEgressClient(s.url, s.apiKey, s.apiSecret)

	listResp, err := egressClient.ListEgress(context.Background(), &livekit.ListEgressRequest{
		EgressId: egressID,
	})
	if err != nil {
		return nil, fmt.Errorf("failed to get egress status: %w", err)
	}

	if len(listResp.Items) == 0 {
		return nil, errors.New("egress not found")
	}

	return listResp.Items[0], nil
}

func (s *LiveKitService) GetServerURL() string {
	return s.url
}

func (s *LiveKitService) loadGCSCredentials() (string, error) {
	// Check for LiveKit-specific credentials file first
	credsFile := strings.TrimSpace(os.Getenv("LIVEKIT_GCS_CREDENTIALS_FILE"))
	if credsFile == "" {
		// Fall back to standard GCP credentials
		credsFile = strings.TrimSpace(os.Getenv("GCP_CREDENTIALS_FILE"))
	}
	if credsFile == "" {
		credsFile = strings.TrimSpace(os.Getenv("GOOGLE_APPLICATION_CREDENTIALS"))
	}
	if credsFile == "" {
		return "", errors.New("LIVEKIT_GCS_CREDENTIALS_FILE or GCP_CREDENTIALS_FILE environment variable is required")
	}

	// Read credentials file
	data, err := os.ReadFile(credsFile)
	if err != nil {
		return "", fmt.Errorf("failed to read credentials file: %w", err)
	}

	// Validate it's valid JSON
	var creds map[string]interface{}
	if err := json.Unmarshal(data, &creds); err != nil {
		return "", fmt.Errorf("credentials file is not valid JSON: %w", err)
	}

	// Return as JSON string (LiveKit expects the full JSON as a string)
	return string(data), nil
}
