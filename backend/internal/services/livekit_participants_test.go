package services

import "testing"

func TestIsAutomatedParticipantIdentity(t *testing.T) {
	tests := []struct {
		name     string
		identity string
		want     bool
	}{
		{
			name:     "recording bot",
			identity: "recording-bot-123",
			want:     true,
		},
		{
			name:     "legacy bot prefix",
			identity: "bot-xyz",
			want:     true,
		},
		{
			name:     "transcription agent legacy prefix",
			identity: "transcription-agent-room-1",
			want:     true,
		},
		{
			name:     "new livekit agent prefix",
			identity: "agent-AJ_abcdef",
			want:     true,
		},
		{
			name:     "generic agent prefix",
			identity: "agent-something",
			want:     true,
		},
		{
			name:     "human uuid identity",
			identity: "b4ae8f3f-2d9f-4a92-b3b7-85de8f8348aa",
			want:     false,
		},
		{
			name:     "blank identity",
			identity: "",
			want:     false,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := IsAutomatedParticipantIdentity(tt.identity)
			if got != tt.want {
				t.Fatalf("IsAutomatedParticipantIdentity(%q) = %v, want %v", tt.identity, got, tt.want)
			}
		})
	}
}
