package config

import (
	"os"
	"strings"
)

func GetCORSOrigins() []string {
	defaultOrigins := []string{
		"https://dialog.ascents.ai",
		"http://localhost:5173",
		"http://localhost:3000",
	}

	corsOriginsEnv := os.Getenv("CORS_ORIGINS")
	if corsOriginsEnv == "" {
		return defaultOrigins
	}

	envOrigins := parseCORSOrigins(corsOriginsEnv)
	allOrigins := append(defaultOrigins, envOrigins...)

	return removeDuplicates(allOrigins)
}

func parseCORSOrigins(originsStr string) []string {
	if originsStr == "" {
		return []string{}
	}

	origins := strings.Split(originsStr, ",")
	var parsed []string

	for _, origin := range origins {
		trimmed := strings.TrimSpace(origin)
		if trimmed != "" {
			parsed = append(parsed, trimmed)
		}
	}

	return parsed
}

func removeDuplicates(slice []string) []string {
	seen := make(map[string]bool)
	var result []string

	for _, item := range slice {
		if !seen[item] {
			seen[item] = true
			result = append(result, item)
		}
	}

	return result
}
