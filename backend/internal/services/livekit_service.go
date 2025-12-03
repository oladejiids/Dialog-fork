package services

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/livekit/protocol/auth"
	"github.com/livekit/protocol/livekit"
	lksdk "github.com/livekit/server-sdk-go/v2"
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

func (s *LiveKitService) StartRecording(roomName string) (string, error) {
	if roomName == "" {
		return "", errors.New("room name is required")
	}

	// Check for dedicated LiveKit recording bucket first
	bucketName := strings.TrimSpace(os.Getenv("LIVEKIT_RECORDING_BUCKET"))
	if bucketName == "" {
		bucketName = strings.TrimSpace(os.Getenv("GCP_BUCKET"))
	}
	if bucketName == "" {
		bucketName = strings.TrimSpace(os.Getenv("S3_BUCKET"))
	}
	if bucketName == "" {
		bucketName = strings.TrimSpace(os.Getenv("GCS_BUCKET_NAME"))
	}
	if bucketName == "" {
		return "", errors.New("LIVEKIT_RECORDING_BUCKET or GCP_BUCKET environment variable is required for recording")
	}

	egressClient := lksdk.NewEgressClient(s.url, s.apiKey, s.apiSecret)

	outputPath := fmt.Sprintf("recordings/calls/%s/%s.mp4",
		roomName,
		time.Now().Format("2006-01-02_15-04-05"),
	)

	request := &livekit.RoomCompositeEgressRequest{
		RoomName: roomName,
		Layout:   "grid",
		Output: &livekit.RoomCompositeEgressRequest_File{
			File: &livekit.EncodedFileOutput{
				FileType: livekit.EncodedFileType_MP4,
				Filepath: outputPath,
				Output: &livekit.EncodedFileOutput_Gcp{
					Gcp: &livekit.GCPUpload{
						Bucket: bucketName,
					},
				},
			},
		},
	}

	info, err := egressClient.StartRoomCompositeEgress(context.Background(), request)
	if err != nil {
		return "", fmt.Errorf("failed to start recording: %w", err)
	}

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

func (s *LiveKitService) GetServerURL() string {
	return s.url
}
