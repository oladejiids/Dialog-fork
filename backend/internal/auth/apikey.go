package auth

import (
	"crypto/sha256"
	"encoding/hex"
)

// HashAPIKey produces a hex-encoded SHA-256 hash of the raw key.
func HashAPIKey(rawKey string) string {
	h := sha256.Sum256([]byte(rawKey))
	return hex.EncodeToString(h[:])
}
