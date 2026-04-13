package config

import (
	"os"
	"strings"
	"testing"
)

func TestValidateConfig_GCPTranscoderMissingCredentials(t *testing.T) {
	// Save original env and restore after test
	origProvider := os.Getenv("TRANSCODE_PROVIDER")
	origCredsFile := os.Getenv("GCP_CREDENTIALS_FILE")
	origGoogleCreds := os.Getenv("GOOGLE_APPLICATION_CREDENTIALS")
	origBucket := os.Getenv("GCP_BUCKET")
	origDBURL := os.Getenv("DATABASE_URL")
	origHanko := os.Getenv("HANKO_API_URL")
	defer func() {
		os.Setenv("TRANSCODE_PROVIDER", origProvider)
		os.Setenv("GCP_CREDENTIALS_FILE", origCredsFile)
		os.Setenv("GOOGLE_APPLICATION_CREDENTIALS", origGoogleCreds)
		os.Setenv("GCP_BUCKET", origBucket)
		os.Setenv("DATABASE_URL", origDBURL)
		os.Setenv("HANKO_API_URL", origHanko)
	}()

	// Set up test scenario: GCP transcoder without credentials
	os.Setenv("TRANSCODE_PROVIDER", "gcp")
	os.Setenv("GCP_CREDENTIALS_FILE", "")
	os.Setenv("GOOGLE_APPLICATION_CREDENTIALS", "")
	os.Setenv("GCP_BUCKET", "test-bucket")
	os.Setenv("DATABASE_URL", "postgres://user:pass@localhost:5432/testdb")
	os.Setenv("HANKO_API_URL", "https://test.hanko.io")
	os.Setenv("STORAGE_PROVIDER", "local")
	os.Setenv("TRANSCRIPT_PROVIDER", "skip")
	os.Setenv("SUMMARY_PROVIDER", "skip")

	err := ValidateConfig()
	if err == nil {
		t.Fatal("expected validation error for missing GCP credentials, got nil")
	}

	errMsg := err.Error()
	if !strings.Contains(errMsg, "GCP_CREDENTIALS_FILE") {
		t.Errorf("expected error to mention GCP_CREDENTIALS_FILE, got: %s", errMsg)
	}
}

func TestValidateConfig_FFmpegTranscoder(t *testing.T) {
	// Save original env
	origProvider := os.Getenv("TRANSCODE_PROVIDER")
	origTranscript := os.Getenv("TRANSCRIPT_PROVIDER")
	origSummary := os.Getenv("SUMMARY_PROVIDER")
	origDBURL := os.Getenv("DATABASE_URL")
	origHanko := os.Getenv("HANKO_API_URL")
	origStorage := os.Getenv("STORAGE_PROVIDER")
	defer func() {
		os.Setenv("TRANSCODE_PROVIDER", origProvider)
		os.Setenv("TRANSCRIPT_PROVIDER", origTranscript)
		os.Setenv("SUMMARY_PROVIDER", origSummary)
		os.Setenv("DATABASE_URL", origDBURL)
		os.Setenv("HANKO_API_URL", origHanko)
		os.Setenv("STORAGE_PROVIDER", origStorage)
	}()

	// FFmpeg should not require GCP credentials
	os.Setenv("TRANSCODE_PROVIDER", "ffmpeg")
	os.Setenv("TRANSCRIPT_PROVIDER", "skip")
	os.Setenv("SUMMARY_PROVIDER", "skip")
	os.Setenv("DATABASE_URL", "sqlite://test.db")
	os.Setenv("HANKO_API_URL", "https://test.hanko.io")
	os.Setenv("STORAGE_PROVIDER", "local")

	err := ValidateConfig()
	if err != nil {
		t.Errorf("expected no validation error with ffmpeg transcoder, got: %v", err)
	}
}

func TestValidateConfig_InvalidOpenAIBaseURL(t *testing.T) {
	origProvider := os.Getenv("TRANSCODE_PROVIDER")
	origTranscript := os.Getenv("TRANSCRIPT_PROVIDER")
	origSummary := os.Getenv("SUMMARY_PROVIDER")
	origDBURL := os.Getenv("DATABASE_URL")
	origHanko := os.Getenv("HANKO_API_URL")
	origStorage := os.Getenv("STORAGE_PROVIDER")
	origOpenAIKey := os.Getenv("OPENAI_API_KEY")
	origOpenAIBaseURL := os.Getenv("OPENAI_BASE_URL")
	defer func() {
		os.Setenv("TRANSCODE_PROVIDER", origProvider)
		os.Setenv("TRANSCRIPT_PROVIDER", origTranscript)
		os.Setenv("SUMMARY_PROVIDER", origSummary)
		os.Setenv("DATABASE_URL", origDBURL)
		os.Setenv("HANKO_API_URL", origHanko)
		os.Setenv("STORAGE_PROVIDER", origStorage)
		os.Setenv("OPENAI_API_KEY", origOpenAIKey)
		os.Setenv("OPENAI_BASE_URL", origOpenAIBaseURL)
	}()

	os.Setenv("TRANSCODE_PROVIDER", "ffmpeg")
	os.Setenv("TRANSCRIPT_PROVIDER", "openai")
	os.Setenv("SUMMARY_PROVIDER", "openai")
	os.Setenv("OPENAI_API_KEY", "dummy-key")
	os.Setenv("OPENAI_BASE_URL", "not-a-valid-url")
	os.Setenv("DATABASE_URL", "sqlite://test.db")
	os.Setenv("HANKO_API_URL", "https://test.hanko.io")
	os.Setenv("STORAGE_PROVIDER", "local")

	err := ValidateConfig()
	if err == nil {
		t.Fatal("expected validation error for invalid OPENAI_BASE_URL, got nil")
	}

	if !strings.Contains(err.Error(), "OPENAI_BASE_URL") {
		t.Fatalf("expected error to mention OPENAI_BASE_URL, got: %v", err)
	}
}
