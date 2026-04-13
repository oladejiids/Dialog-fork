package config

import (
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
)

// ValidationError represents a configuration validation error
type ValidationError struct {
	Field   string
	Message string
}

func (e ValidationError) Error() string {
	return fmt.Sprintf("%s: %s", e.Field, e.Message)
}

// ValidationErrors represents multiple configuration validation errors
type ValidationErrors []ValidationError

func (e ValidationErrors) Error() string {
	if len(e) == 0 {
		return "no validation errors"
	}
	var sb strings.Builder
	sb.WriteString("configuration validation failed:\n")
	for _, err := range e {
		sb.WriteString(fmt.Sprintf("  - %s\n", err.Error()))
	}
	return sb.String()
}

// ValidateConfig validates all required environment variables on startup
func ValidateConfig() error {
	var errs ValidationErrors

	// Validate storage configuration
	storageProvider := strings.ToLower(strings.TrimSpace(os.Getenv("STORAGE_PROVIDER")))
	if storageProvider == "" {
		storageProvider = "local" // default
	}

	switch storageProvider {
	case "local":
		// Local storage is always valid (will use defaults if not set)
	case "s3":
		if bucket := strings.TrimSpace(os.Getenv("S3_BUCKET")); bucket == "" {
			errs = append(errs, ValidationError{"S3_BUCKET", "required when STORAGE_PROVIDER=s3"})
		}
		if ak := strings.TrimSpace(os.Getenv("S3_ACCESS_KEY_ID")); ak == "" {
			errs = append(errs, ValidationError{"S3_ACCESS_KEY_ID", "required when STORAGE_PROVIDER=s3"})
		}
		if sk := strings.TrimSpace(os.Getenv("S3_SECRET_ACCESS_KEY")); sk == "" {
			errs = append(errs, ValidationError{"S3_SECRET_ACCESS_KEY", "required when STORAGE_PROVIDER=s3"})
		}
	case "gcp":
		if bucket := strings.TrimSpace(os.Getenv("GCP_BUCKET")); bucket == "" {
			if bucket = strings.TrimSpace(os.Getenv("S3_BUCKET")); bucket == "" {
				errs = append(errs, ValidationError{"GCP_BUCKET", "required when STORAGE_PROVIDER=gcp (or set S3_BUCKET as fallback)"})
			}
		}
		credsFile := strings.TrimSpace(os.Getenv("GCP_CREDENTIALS_FILE"))
		if credsFile == "" {
			credsFile = strings.TrimSpace(os.Getenv("GOOGLE_APPLICATION_CREDENTIALS"))
		}
		if credsFile == "" {
			errs = append(errs, ValidationError{"GCP_CREDENTIALS_FILE", "required when STORAGE_PROVIDER=gcp (or set GOOGLE_APPLICATION_CREDENTIALS)"})
		} else if _, err := os.Stat(credsFile); os.IsNotExist(err) {
			errs = append(errs, ValidationError{"GCP_CREDENTIALS_FILE", fmt.Sprintf("file does not exist: %s", credsFile)})
		} else if err == nil {
			// Validate JSON structure
			data, err := os.ReadFile(credsFile)
			if err != nil {
				errs = append(errs, ValidationError{"GCP_CREDENTIALS_FILE", fmt.Sprintf("cannot read file: %v", err)})
			} else {
				var creds map[string]interface{}
				if err := json.Unmarshal(data, &creds); err != nil {
					errs = append(errs, ValidationError{"GCP_CREDENTIALS_FILE", "invalid JSON format"})
				} else if _, ok := creds["project_id"]; !ok {
					errs = append(errs, ValidationError{"GCP_CREDENTIALS_FILE", "missing project_id in credentials"})
				}
			}
		}
	default:
		errs = append(errs, ValidationError{"STORAGE_PROVIDER", fmt.Sprintf("invalid value '%s' (must be: local, s3, or gcp)", storageProvider)})
	}

	// Validate transcript provider
	transcriptProvider := strings.ToLower(strings.TrimSpace(os.Getenv("TRANSCRIPT_PROVIDER")))
	if transcriptProvider == "" {
		transcriptProvider = "openai" // default
	}

	switch transcriptProvider {
	case "openai":
		if apiKey := strings.TrimSpace(os.Getenv("OPENAI_API_KEY")); apiKey == "" {
			errs = append(errs, ValidationError{"OPENAI_API_KEY", "required when TRANSCRIPT_PROVIDER=openai (or empty for default)"})
		}
	case "google":
		credsFile := strings.TrimSpace(os.Getenv("GOOGLE_APPLICATION_CREDENTIALS"))
		if credsFile == "" {
			credsFile = strings.TrimSpace(os.Getenv("GCP_CREDENTIALS_FILE"))
		}
		if credsFile == "" {
			errs = append(errs, ValidationError{"GOOGLE_APPLICATION_CREDENTIALS", "required when TRANSCRIPT_PROVIDER=google"})
		} else if _, err := os.Stat(credsFile); os.IsNotExist(err) {
			errs = append(errs, ValidationError{"GOOGLE_APPLICATION_CREDENTIALS", fmt.Sprintf("file does not exist: %s", credsFile)})
		}
	case "skip":
		// Skip is valid for testing
	default:
		errs = append(errs, ValidationError{"TRANSCRIPT_PROVIDER", fmt.Sprintf("invalid value '%s' (must be: openai, google, or skip)", transcriptProvider)})
	}

	// Validate summary provider
	summaryProvider := strings.ToLower(strings.TrimSpace(os.Getenv("SUMMARY_PROVIDER")))
	if summaryProvider == "" {
		summaryProvider = "openai" // default
	}

	switch summaryProvider {
	case "openai":
		if apiKey := strings.TrimSpace(os.Getenv("OPENAI_API_KEY")); apiKey == "" {
			errs = append(errs, ValidationError{"OPENAI_API_KEY", "required when SUMMARY_PROVIDER=openai (or empty for default)"})
		}
	case "skip":
		// Skip is valid for testing
	default:
		errs = append(errs, ValidationError{"SUMMARY_PROVIDER", fmt.Sprintf("invalid value '%s' (must be: openai or skip)", summaryProvider)})
	}

	// Validate optional OpenAI-compatible base URL.
	// Used to route transcript/summary requests to a self-hosted gateway.
	if baseURL := strings.TrimSpace(os.Getenv("OPENAI_BASE_URL")); baseURL != "" {
		parsed, err := url.Parse(baseURL)
		if err != nil || !parsed.IsAbs() {
			errs = append(errs, ValidationError{
				"OPENAI_BASE_URL",
				"must be a valid absolute URL (e.g., https://api.openai.com/v1 or http://ai-gateway:8080/v1)",
			})
		}
	}

	// Validate transcode provider
	transcodeProvider := strings.ToLower(strings.TrimSpace(os.Getenv("TRANSCODE_PROVIDER")))
	if transcodeProvider == "" {
		transcodeProvider = "ffmpeg" // default
	}

	switch transcodeProvider {
	case "ffmpeg":
		// FFmpeg should be available in PATH
		// We don't validate this here as it will fail at runtime with clear error
	case "gcp":
		// Validate GCP transcoder requirements
		credsFile := strings.TrimSpace(os.Getenv("GCP_CREDENTIALS_FILE"))
		if credsFile == "" {
			credsFile = strings.TrimSpace(os.Getenv("GOOGLE_APPLICATION_CREDENTIALS"))
		}
		if credsFile == "" {
			errs = append(errs, ValidationError{"GCP_CREDENTIALS_FILE", "required when TRANSCODE_PROVIDER=gcp (or set GOOGLE_APPLICATION_CREDENTIALS)"})
		} else if _, err := os.Stat(credsFile); os.IsNotExist(err) {
			errs = append(errs, ValidationError{"GCP_CREDENTIALS_FILE", fmt.Sprintf("file does not exist: %s", credsFile)})
		} else if err == nil {
			// Validate JSON structure and project_id
			data, err := os.ReadFile(credsFile)
			if err != nil {
				errs = append(errs, ValidationError{"GCP_CREDENTIALS_FILE", fmt.Sprintf("cannot read file: %v", err)})
			} else {
				var creds map[string]interface{}
				if err := json.Unmarshal(data, &creds); err != nil {
					errs = append(errs, ValidationError{"GCP_CREDENTIALS_FILE", "invalid JSON format"})
				} else if projectID, ok := creds["project_id"].(string); !ok || projectID == "" {
					errs = append(errs, ValidationError{"GCP_CREDENTIALS_FILE", "missing or invalid project_id in credentials (required for GCP Transcoder API)"})
				}
			}
		}

		// Validate GCP bucket is configured
		gcpBucket := strings.TrimSpace(os.Getenv("GCP_BUCKET"))
		if gcpBucket == "" {
			gcpBucket = strings.TrimSpace(os.Getenv("S3_BUCKET"))
		}
		if gcpBucket == "" {
			errs = append(errs, ValidationError{"GCP_BUCKET", "required when TRANSCODE_PROVIDER=gcp (or set S3_BUCKET as fallback)"})
		}
	case "skip":
		// Skip is valid for testing
	default:
		errs = append(errs, ValidationError{"TRANSCODE_PROVIDER", fmt.Sprintf("invalid value '%s' (must be: ffmpeg, gcp, or skip)", transcodeProvider)})
	}

	// Validate numeric environment variables
	if val := strings.TrimSpace(os.Getenv("MAX_CONCURRENT_VIDEO_PROCESSING")); val != "" {
		if parsed, err := strconv.Atoi(val); err != nil || parsed < 1 {
			errs = append(errs, ValidationError{"MAX_CONCURRENT_VIDEO_PROCESSING", "must be a positive integer"})
		}
	}

	if val := strings.TrimSpace(os.Getenv("MAX_CONCURRENT_TRANSCODES")); val != "" {
		if parsed, err := strconv.Atoi(val); err != nil || parsed < 1 {
			errs = append(errs, ValidationError{"MAX_CONCURRENT_TRANSCODES", "must be a positive integer"})
		}
	}

	if val := strings.TrimSpace(os.Getenv("PORT")); val != "" {
		if parsed, err := strconv.Atoi(val); err != nil || parsed < 1 || parsed > 65535 {
			errs = append(errs, ValidationError{"PORT", "must be a valid port number (1-65535)"})
		}
	}

	// Validate database URL
	if dbURL := strings.TrimSpace(os.Getenv("DATABASE_URL")); dbURL == "" {
		errs = append(errs, ValidationError{"DATABASE_URL", "required (e.g., sqlite://data/app.db or postgresql://...)"})
	}

	// Validate Hanko authentication URL
	if hankoURL := strings.TrimSpace(os.Getenv("HANKO_API_URL")); hankoURL == "" {
		errs = append(errs, ValidationError{"HANKO_API_URL", "required for authentication"})
	}

	if len(errs) > 0 {
		return errs
	}

	return nil
}
