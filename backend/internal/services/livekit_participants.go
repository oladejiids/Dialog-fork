package services

import "strings"

// IsAutomatedParticipantIdentity returns true for non-human identities
// such as recording bots and transcription agents.
func IsAutomatedParticipantIdentity(identity string) bool {
	normalized := strings.ToLower(strings.TrimSpace(identity))
	if normalized == "" {
		return false
	}

	return strings.HasPrefix(normalized, "recording-bot-") ||
		strings.HasPrefix(normalized, "bot-") ||
		strings.HasPrefix(normalized, "transcription-agent-") ||
		strings.HasPrefix(normalized, "agent-aj_") ||
		strings.HasPrefix(normalized, "agent-")
}
