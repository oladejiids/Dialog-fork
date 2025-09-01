package buckets

import (
	"context"
	"io"
	"net/url"
	"os"
	"path"
	"strings"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

// ObjectStore abstracts video/thumbnail storage (e.g., S3, GCS, local FS).
type ObjectStore interface {
	Get(ctx context.Context, key string) (io.ReadCloser, int64, string, error)
}

// LocalStore implements ObjectStore against the local filesystem root.
type LocalStore struct{ Root string }

func (l *LocalStore) Get(ctx context.Context, key string) (io.ReadCloser, int64, string, error) {
	// ignore ctx in local impl
	f, err := os.Open(path.Join(l.Root, key))
	if err != nil {
		return nil, 0, "", err
	}
	fi, err := f.Stat()
	if err != nil {
		f.Close()
		return nil, 0, "", err
	}
	return f, fi.Size(), fi.ModTime().UTC().Format(httpTime), nil
}

// s3Store implements ObjectStore using an S3-compatible API via minio-go.
type s3Store struct {
	client *minio.Client
	bucket string
}

func (s *s3Store) Get(ctx context.Context, key string) (io.ReadCloser, int64, string, error) {
	obj, err := s.client.GetObject(ctx, s.bucket, key, minio.GetObjectOptions{})
	if err != nil {
		return nil, 0, "", err
	}
	info, err := obj.Stat()
	if err != nil {
		obj.Close()
		return nil, 0, "", err
	}
	last := info.LastModified.UTC().Format(httpTime)
	return obj, info.Size, last, nil
}

// NewFromEnv constructs an ObjectStore based on environment variables.
// Defaults to Local store with LOCAL_STORAGE_DIR or ./data/storage.
// When STORAGE_PROVIDER=s3, expects S3_BUCKET, optional S3_ENDPOINT (default https://s3.amazonaws.com),
// S3_REGION (recommended), S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_FORCE_PATH_STYLE.
func NewFromEnv() ObjectStore {
	provider := strings.ToLower(strings.TrimSpace(os.Getenv("STORAGE_PROVIDER")))
	if provider == "s3" {
		bucket := strings.TrimSpace(os.Getenv("S3_BUCKET"))
		if bucket == "" {
			// fall back to local if misconfigured
			return newLocalFromEnv()
		}
		endpoint := strings.TrimSpace(os.Getenv("S3_ENDPOINT"))
		if endpoint == "" {
			endpoint = "https://s3.amazonaws.com"
		}
		u, err := url.Parse(endpoint)
		secure := true
		host := endpoint
		if err == nil && u.Host != "" {
			host = u.Host
			secure = (u.Scheme == "https")
		}
		ak := os.Getenv("S3_ACCESS_KEY_ID")
		sk := os.Getenv("S3_SECRET_ACCESS_KEY")
		forcePath := strings.EqualFold(strings.TrimSpace(os.Getenv("S3_FORCE_PATH_STYLE")), "true")
		region := strings.TrimSpace(os.Getenv("S3_REGION"))
		if ak == "" || sk == "" {
			// credentials missing -> fallback to local to avoid surprising anonymous access
			return newLocalFromEnv()
		}
		creds := credentials.NewStaticV4(ak, sk, "")
		// Configure bucket lookup style per env
		lookup := minio.BucketLookupAuto
		if forcePath {
			lookup = minio.BucketLookupPath
		}
		cli, err := minio.New(host, &minio.Options{Creds: creds, Secure: secure, Region: region, BucketLookup: lookup})
		if err != nil {
			// fall back to local if client cannot be created
			return newLocalFromEnv()
		}
		cli.SetAppInfo("ascents-dialog", "")
		return &s3Store{client: cli, bucket: bucket}
	}
	return newLocalFromEnv()
}

func newLocalFromEnv() ObjectStore {
	root := strings.TrimSpace(os.Getenv("LOCAL_STORAGE_DIR"))
	if root == "" {
		// backward compat: STORAGE_LOCAL_ROOT supported
		root = strings.TrimSpace(os.Getenv("STORAGE_LOCAL_ROOT"))
	}
	if root == "" {
		root = "./data/storage"
	}
	return &LocalStore{Root: root}
}

const httpTime = "Mon, 02 Jan 2006 15:04:05 GMT"
