package buckets

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

func TestLocalStoreGetOK(t *testing.T) {
	dir := t.TempDir()
	// create thumbnails/vid1.jpg
	sub := filepath.Join(dir, "thumbnails")
	if err := os.MkdirAll(sub, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	fp := filepath.Join(sub, "vid1.jpg")
	if err := os.WriteFile(fp, []byte{0xFF, 0xD8, 0xFF, 0xD9}, 0o644); err != nil { // minimal JPEG markers
		t.Fatalf("write: %v", err)
	}
	ls := &LocalStore{Root: dir}
	rc, sz, last, err := ls.Get(context.Background(), "thumbnails/vid1.jpg")
	if err != nil {
		t.Fatalf("get: %v", err)
	}
	defer rc.Close()
	if sz != 4 {
		t.Fatalf("size: got %d want 4", sz)
	}
	if last == "" {
		t.Fatalf("expected last-modified string")
	}
}

func TestLocalStoreGetNotFound(t *testing.T) {
	dir := t.TempDir()
	ls := &LocalStore{Root: dir}
	if _, _, _, err := ls.Get(context.Background(), "missing/file"); err == nil {
		t.Fatalf("expected error for missing file")
	}
}

func TestNewFromEnvLocalDefault(t *testing.T) {
	t.Setenv("STORAGE_PROVIDER", "")
	t.Setenv("LOCAL_STORAGE_DIR", "")
	s := NewFromEnv()
	if _, ok := s.(*LocalStore); !ok {
		t.Fatalf("expected LocalStore by default")
	}
}

func TestNewFromEnvS3ConfiguredFallsBackWhenMissingCreds(t *testing.T) {
	t.Setenv("STORAGE_PROVIDER", "s3")
	t.Setenv("S3_BUCKET", "my-b")
	t.Setenv("S3_ENDPOINT", "https://s3.amazonaws.com")
	t.Setenv("S3_REGION", "us-east-1")
	// no credentials -> should fallback to local
	t.Setenv("S3_ACCESS_KEY_ID", "")
	t.Setenv("S3_SECRET_ACCESS_KEY", "")
	s := NewFromEnv()
	if _, ok := s.(*LocalStore); !ok {
		t.Fatalf("expected fallback to LocalStore when creds missing")
	}
}

func TestNewFromEnvGCPFallsBackWhenMisconfigured(t *testing.T) {
	t.Setenv("STORAGE_PROVIDER", "gcp")
	t.Setenv("GCP_BUCKET", "gcs-bucket")
	t.Setenv("GCP_CREDENTIALS_FILE", "")
	t.Setenv("GOOGLE_APPLICATION_CREDENTIALS", "")
	s := NewFromEnv()
	if _, ok := s.(*LocalStore); !ok {
		t.Fatalf("expected LocalStore when GCP credentials missing")
	}
}
