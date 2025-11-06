package config

import (
	"os"
	"strings"
)

// APIBasePath returns the normalized API base path derived from the
// API_BASE_URL environment variable. The returned value always starts with a
// leading slash, has no trailing slash (unless it is just "/"), and defaults to
// "/api/v1" when the variable is unset.
func APIBasePath() string {
	raw := strings.TrimSpace(os.Getenv("API_BASE_URL"))
	if raw == "" {
		raw = "/api/v1/"
	}
	normalized := "/" + strings.Trim(raw, "/")
	if normalized == "" {
		return "/"
	}
	if len(normalized) > 1 && strings.HasSuffix(normalized, "/") {
		normalized = strings.TrimRight(normalized, "/")
	}
	return normalized
}

// JoinAPIPath joins the provided suffix with the API base path while ensuring
// there is exactly one slash between segments. The suffix may be empty or omit a
// leading slash.
func JoinAPIPath(base, suffix string) string {
	if suffix == "" {
		return base
	}
	if !strings.HasPrefix(suffix, "/") {
		suffix = "/" + suffix
	}
	if base == "/" {
		return suffix
	}
	return base + suffix
}

// APIPath is a convenience helper that joins the provided suffix with the
// current API base path resolved from the environment.
func APIPath(suffix string) string {
	return JoinAPIPath(APIBasePath(), suffix)
}

// SuperAdminUserID returns the user ID that should have super admin privileges.
// Returns empty string if SUPER_ADMIN_USER_ID is not set.
func SuperAdminUserID() string {
	return strings.TrimSpace(os.Getenv("SUPER_ADMIN_USER_ID"))
}

// IsSuperAdmin checks if the given user ID is the super admin.
func IsSuperAdmin(userID string) bool {
	superAdminID := SuperAdminUserID()
	return superAdminID != "" && userID == superAdminID
}
