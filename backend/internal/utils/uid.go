package utils

import (
	"crypto/rand"
	"fmt"
	"github.com/google/uuid"
	"math/big"
)

// GenerateMeetingCode creates a 9-digit numeric code formatted as xxx-xxx-xxx
// We use crypto/rand for secure random number generation to avoid collisions.
func GenerateMeetingCode() string {
	// Helper to generate random block [100, 999]
	max := big.NewInt(900)

	generatePart := func() int64 {
		n, err := rand.Int(rand.Reader, max)
		if err != nil {
			return 100 // Safe fallback on entropy failure
		}
		return n.Int64() + 100
	}

	return fmt.Sprintf("%d-%d-%d", generatePart(), generatePart(), generatePart())
}

// UUIDPtrToString safely converts a *uuid.UUID to string or empty string if nil
func UUIDPtrToString(u *uuid.UUID) string {
	if u == nil {
		return ""
	}
	return u.String()
}
