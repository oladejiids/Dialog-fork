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
	url := os.Getenv("LIVEKIT_API_URL")

	if apiKey == "" {
		return nil, errors.New("LIVEKIT_API_KEY environment variable is required")
	}
	if apiSecret == "" {
		return nil, errors.New("LIVEKIT_API_SECRET environment variable is required")
	}
	if url == "" {
		return nil, errors.New("LIVEKIT_API_URL environment variable is required")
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
	canUpdateOwnMetadata := true

	grant := &auth.VideoGrant{
		RoomJoin:             true,
		Room:                 roomName,
		CanPublish:           &canPublish,
		CanSubscribe:         &canSubscribe,
		CanPublishData:       &canPublishData,
		CanUpdateOwnMetadata: &canUpdateOwnMetadata,
	}

	at.AddGrant(grant).
		SetIdentity(participantID).
		SetName(displayName).
		SetValidFor(24 * time.Hour)

	return at.ToJWT()
}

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

	canPublish := false
	canSubscribe := true
	canPublishData := false
	hidden := true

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

// StartRecording starts a recording for the specified room
func (s *LiveKitService) StartRecording(roomName string, recordingType string, callID string, teamID string, videoID string) (string, error) {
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
		return s.startWebRecording(roomName, callID, teamID, videoID)
	case RecordingTypeRoomComposite:
		fallthrough
	default:
		return s.startRoomCompositeRecording(roomName, teamID, videoID)
	}
}

func (s *LiveKitService) startRoomCompositeRecording(roomName string, teamID string, videoID string) (string, error) {
	layout := "grid-light"
	return s.startRoomCompositeEgress(roomName, layout, teamID, videoID)
}

func (s *LiveKitService) startWebRecording(roomName string, callID string, teamID string, videoID string) (string, error) {
	if callID == "" {
		return "", errors.New("call ID is required for web recording")
	}

	frontendUrl := strings.TrimSpace(os.Getenv("LIVEKIT_BOT_URL"))
	if frontendUrl == "" {
		// Fallback for local development
		frontendUrl = "http://localhost:5173"
		slog.Warn("LIVEKIT_BOT_URL not set, using default", "default", frontendUrl)
	} else {
		// Ensure no trailing slash
		frontendUrl = strings.TrimSuffix(frontendUrl, "/")
	}

	webURL := fmt.Sprintf("%s/live-call/%s?recordingBot=true", frontendUrl, callID)

	return s.startWebEgress(webURL, roomName, teamID, videoID)
}

func (s *LiveKitService) startRoomCompositeEgress(roomName string, layout string, teamID string, videoID string) (string, error) {
	bucketName := strings.TrimSpace(os.Getenv("GCP_BUCKET"))
	if bucketName == "" {
		return "", errors.New("GCP_BUCKET env var is not set")
	}

	credentialsJSON, err := s.loadGCSCredentials()
	if err != nil {
		slog.Warn("Could not load GCP credentials file for Egress request, assuming Egress service has implicit permissions", "err", err)
	}

	outputPath := fmt.Sprintf("videos/%s/%s.mp4", teamID, videoID)

	request := &livekit.RoomCompositeEgressRequest{
		RoomName:  roomName,
		Layout:    layout,
		AudioOnly: false,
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

	egressClient := lksdk.NewEgressClient(s.url, s.apiKey, s.apiSecret)

	info, err := egressClient.StartRoomCompositeEgress(context.Background(), request)
	if err != nil {
		slog.Error("Failed to start LiveKit Room Composite recording", "error", err, "room", roomName, "bucket", bucketName, "output_path", outputPath)
		return "", fmt.Errorf("failed to start recording: %w", err)
	}

	return info.EgressId, nil
}

func (s *LiveKitService) startWebEgress(url string, _ string, teamID string, videoID string) (string, error) {
	bucketName := strings.TrimSpace(os.Getenv("GCP_BUCKET"))
	if bucketName == "" {
		return "", errors.New("GCP_BUCKET env var is not set")
	}

	credentialsJSON, err := s.loadGCSCredentials()
	if err != nil {
		slog.Warn("Could not load GCP credentials file for Egress request", "err", err)
	}

	outputPath := fmt.Sprintf("videos/%s/%s.mp4", teamID, videoID)

	request := &livekit.WebEgressRequest{
		Url:       url,
		AudioOnly: false,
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

	egressClient := lksdk.NewEgressClient(s.url, s.apiKey, s.apiSecret)

	info, err := egressClient.StartWebEgress(context.Background(), request)
	if err != nil {
		slog.Error("Failed to start LiveKit Web recording", "error", err, "url", url)
		return "", err
	}

	return info.EgressId, nil
}

func (s *LiveKitService) StopRecording(egressID string) error {
	if egressID == "" {
		return errors.New("egress ID is required")
	}

	egressClient := lksdk.NewEgressClient(s.url, s.apiKey, s.apiSecret)

	var err error
	for i := 0; i < 3; i++ {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)

		_, err = egressClient.StopEgress(ctx, &livekit.StopEgressRequest{
			EgressId: egressID,
		})
		cancel()

		if err == nil {
			return nil
		}

		errStr := strings.ToLower(err.Error())
		if !strings.Contains(errStr, "deadline") && !strings.Contains(errStr, "timeout") && !strings.Contains(errStr, "unavailable") {
			break
		}

		slog.Warn("StopRecording failed, retrying...", "attempt", i+1, "error", err)
		time.Sleep(1 * time.Second)
	}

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

func (s *LiveKitService) DeleteRoom(roomName string) error {
	if roomName == "" {
		return errors.New("room name is required")
	}

	roomClient := lksdk.NewRoomServiceClient(s.url, s.apiKey, s.apiSecret)
	_, err := roomClient.DeleteRoom(context.Background(), &livekit.DeleteRoomRequest{
		Room: roomName,
	})
	if err != nil {
		return fmt.Errorf("failed to delete room: %w", err)
	}

	return nil
}

func (s *LiveKitService) GetServerURL() string {
	return s.url
}

func (s *LiveKitService) loadGCSCredentials() (string, error) {
	credsFile := strings.TrimSpace(os.Getenv("LIVEKIT_GCS_CREDENTIALS_FILE"))
	if credsFile == "" {
		credsFile = strings.TrimSpace(os.Getenv("GCP_CREDENTIALS_FILE"))
	}
	if credsFile == "" {
		credsFile = strings.TrimSpace(os.Getenv("GOOGLE_APPLICATION_CREDENTIALS"))
	}
	if credsFile == "" {
		return "", errors.New("LIVEKIT_GCS_CREDENTIALS_FILE or GCP_CREDENTIALS_FILE environment variable is required")
	}

	data, err := os.ReadFile(credsFile)
	if err != nil {
		return "", fmt.Errorf("failed to read credentials file: %w", err)
	}

	var creds map[string]interface{}
	if err := json.Unmarshal(data, &creds); err != nil {
		return "", fmt.Errorf("credentials file is not valid JSON: %w", err)
	}

	return string(data), nil
}

func (s *LiveKitService) ListParticipants(roomName string) ([]*livekit.ParticipantInfo, error) {
	if roomName == "" {
		return nil, errors.New("room name is required")
	}

	client := lksdk.NewRoomServiceClient(s.url, s.apiKey, s.apiSecret)
	resp, err := client.ListParticipants(context.Background(), &livekit.ListParticipantsRequest{
		Room: roomName,
	})
	if err != nil {
		return nil, fmt.Errorf("failed to list participants: %w", err)
	}

	return resp.Participants, nil
}

func (s *LiveKitService) PublishData(room string, data []byte) error {
	client := lksdk.NewRoomServiceClient(s.url, s.apiKey, s.apiSecret)
	_, err := client.SendData(context.Background(), &livekit.SendDataRequest{
		Room: room,
		Data: data,
		Kind: livekit.DataPacket_RELIABLE,
	})
	return err
}

func (s *LiveKitService) RemoveParticipant(roomName, identity string) error {
	client := lksdk.NewRoomServiceClient(s.url, s.apiKey, s.apiSecret)
	_, err := client.RemoveParticipant(context.Background(), &livekit.RoomParticipantIdentity{
		Room:     roomName,
		Identity: identity,
	})
	if err != nil {
		return fmt.Errorf("failed to remove participant: %w", err)
	}
	return nil
}

// HasTranscriptionAgent checks if a transcription agent is present in the room
func (s *LiveKitService) HasTranscriptionAgent(roomName string) (bool, error) {
	if roomName == "" {
		return false, errors.New("room name is required")
	}

	slog.Debug("Checking for transcription agent",
		"room", roomName)

	participants, err := s.ListParticipants(roomName)
	if err != nil {
		slog.Error("Failed to list participants for agent check",
			"error", err,
			"room", roomName)
		return false, fmt.Errorf("failed to list participants: %w", err)
	}

	expectedIdentityPrefix := fmt.Sprintf("transcription-agent-%s", roomName)
	var participantIdentities []string
	for _, p := range participants {
		participantIdentities = append(participantIdentities, p.Identity)
		// Check for transcription agents - LiveKit assigns identities like "agent-AJ_..." for agents
		// Also check for old pattern "transcription-agent-..." for backwards compatibility
		isTranscriptionAgent := strings.HasPrefix(p.Identity, "agent-AJ_") ||
			strings.HasPrefix(p.Identity, "transcription-agent-") ||
			p.Identity == expectedIdentityPrefix
		
		if isTranscriptionAgent {
			slog.Info("Found transcription agent",
				"room", roomName,
				"agent_identity", p.Identity,
				"expected_prefix", expectedIdentityPrefix)
			return true, nil
		}
	}

	slog.Info("No transcription agent found",
		"room", roomName,
		"expected_prefix", expectedIdentityPrefix,
		"participant_count", len(participants),
		"participant_identities", participantIdentities)
	return false, nil
}

// DispatchTranscriptionAgent dispatches a transcription agent to join the specified room
func (s *LiveKitService) DispatchTranscriptionAgent(roomName string) error {
	if roomName == "" {
		return errors.New("room name is required")
	}

	agentName := strings.TrimSpace(os.Getenv("TRANSCRIPTION_AGENT_NAME"))
	if agentName == "" {
		agentName = "transcription-agent"
		slog.Warn("TRANSCRIPTION_AGENT_NAME not set, using default",
			"default_agent_name", agentName)
	}

	slog.Info("Dispatching transcription agent",
		"room", roomName,
		"agent_name", agentName,
		"livekit_url", s.url)

	dispatchClient := lksdk.NewAgentDispatchServiceClient(s.url, s.apiKey, s.apiSecret)

	req := &livekit.CreateAgentDispatchRequest{
		Room:      roomName,
		AgentName: agentName,
		Metadata:  "",
	}

	slog.Debug("Creating agent dispatch request",
		"room", req.Room,
		"agent_name", req.AgentName)

	dispatch, err := dispatchClient.CreateDispatch(context.Background(), req)
	if err != nil {
		slog.Error("Failed to create agent dispatch",
			"error", err,
			"room", roomName,
			"agent_name", agentName,
			"livekit_url", s.url)
		return fmt.Errorf("failed to dispatch transcription agent: %w", err)
	}

	slog.Info("Successfully dispatched transcription agent",
		"room", roomName,
		"agent_name", agentName,
		"dispatch_id", dispatch.Id,
		"dispatch_state", dispatch.State)

	return nil
}
