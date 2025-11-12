package router

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"gorm.io/gorm"
)

// TestAPIPerformance measures response times for common API endpoints
// This test helps validate that database optimizations (composite indexes) are working
func TestAPIPerformance(t *testing.T) {
	r, db := setupRouter(t)

	// Seed test data for realistic performance testing
	t.Log("Seeding test data...")
	seedPerformanceData(t, db)

	tests := []struct {
		name         string
		method       string
		path         string
		body         map[string]any
		maxDuration  time.Duration // expected max duration after optimization
		warnDuration time.Duration // warn if slower than this
	}{
		{
			name:         "List videos (with team filter)",
			method:       http.MethodGet,
			path:         "/api/v1/videos",
			maxDuration:  100 * time.Millisecond,
			warnDuration: 50 * time.Millisecond,
		},
		{
			name:         "List projects",
			method:       http.MethodGet,
			path:         "/api/v1/projects",
			maxDuration:  100 * time.Millisecond,
			warnDuration: 50 * time.Millisecond,
		},
		{
			name:         "Get quota (aggregation query)",
			method:       http.MethodGet,
			path:         "/api/v1/me/quota",
			maxDuration:  100 * time.Millisecond,
			warnDuration: 50 * time.Millisecond,
		},
		{
			name:         "List team members",
			method:       http.MethodGet,
			path:         "/api/v1/teams/team-1/members",
			maxDuration:  100 * time.Millisecond,
			warnDuration: 50 * time.Millisecond,
		},
		{
			name:         "Get video details",
			method:       http.MethodGet,
			path:         "/api/v1/videos/perf-video-1",
			maxDuration:  100 * time.Millisecond,
			warnDuration: 50 * time.Millisecond,
		},
	}

	t.Log("\n" + strings.Repeat("=", 80))
	t.Log("API Performance Benchmarks")
	t.Log("Expected: <50ms (optimal), <100ms (acceptable)")
	t.Log(strings.Repeat("=", 80))

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			// Warm up (first query might be slower due to cache misses)
			_ = doJSON(t, r, tt.method, tt.path, tt.body)

			// Measure multiple runs for accuracy
			var totalDuration time.Duration
			runs := 5
			for i := 0; i < runs; i++ {
				start := time.Now()
				w := doJSON(t, r, tt.method, tt.path, tt.body)
				duration := time.Since(start)
				totalDuration += duration

				if w.Code >= 400 {
					t.Fatalf("Request failed with status %d: %s", w.Code, w.Body.String())
				}
			}

			avgDuration := totalDuration / time.Duration(runs)

			// Log results with color coding
			status := "✅ EXCELLENT"
			if avgDuration > tt.warnDuration {
				status = "⚠️  ACCEPTABLE"
			}
			if avgDuration > tt.maxDuration {
				status = "❌ SLOW"
				t.Errorf("Response time exceeded maximum: %v > %v", avgDuration, tt.maxDuration)
			}

			t.Logf("  %s | %s | Avg: %v (max: %v)",
				status,
				tt.name,
				avgDuration.Round(time.Microsecond),
				tt.maxDuration,
			)
		})
	}

	t.Log(strings.Repeat("=", 80))
}

// TestAPIPerformanceWithLoad tests performance under heavier data load
func TestAPIPerformanceWithLoad(t *testing.T) {
	if testing.Short() {
		t.Skip("Skipping load test in short mode")
	}

	r, db := setupRouter(t)

	// Seed more data for load testing
	t.Log("Seeding large dataset...")
	seedLargeDataset(t, db)

	tests := []struct {
		name        string
		method      string
		path        string
		maxDuration time.Duration
	}{
		{
			name:        "List videos with 100+ records",
			method:      http.MethodGet,
			path:        "/api/v1/videos?limit=50",
			maxDuration: 150 * time.Millisecond,
		},
		{
			name:        "Get video with watch segments",
			method:      http.MethodGet,
			path:        "/api/v1/videos/load-video-1",
			maxDuration: 150 * time.Millisecond,
		},
	}

	t.Log("\n" + strings.Repeat("=", 80))
	t.Log("API Performance Under Load")
	t.Log(strings.Repeat("=", 80))

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			start := time.Now()
			w := doJSON(t, r, tt.method, tt.path, nil)
			duration := time.Since(start)

			if w.Code >= 400 {
				t.Fatalf("Request failed with status %d: %s", w.Code, w.Body.String())
			}

			status := "✅"
			if duration > tt.maxDuration {
				status = "❌"
				t.Errorf("Response time exceeded maximum: %v > %v", duration, tt.maxDuration)
			}

			t.Logf("  %s | %s | Duration: %v", status, tt.name, duration.Round(time.Microsecond))
		})
	}

	t.Log(strings.Repeat("=", 80))
}

// Helper functions

func seedPerformanceData(t *testing.T, db *gorm.DB) {
	t.Helper()

	// Create additional projects
	projects := []models.Project{
		{TeamID: "team-1", Slug: "perf-project-1", Name: "Performance Test 1"},
		{TeamID: "team-1", Slug: "perf-project-2", Name: "Performance Test 2"},
	}
	for _, p := range projects {
		if err := db.Create(&p).Error; err != nil {
			t.Fatalf("seed project: %v", err)
		}
	}

	// Create test videos with various states
	uploaderID := "u-1"
	videos := []models.Video{
		{ID: "perf-video-1", TeamID: "team-1", ProjectSlug: "perf-project-1", Title: "Test Video 1", UploadedByID: &uploaderID, State: models.VideoStateReady, FileSizeBytes: int64Ptr(1024 * 1024 * 100)},
		{ID: "perf-video-2", TeamID: "team-1", ProjectSlug: "perf-project-1", Title: "Test Video 2", UploadedByID: &uploaderID, State: models.VideoStateReady, FileSizeBytes: int64Ptr(1024 * 1024 * 200)},
		{ID: "perf-video-3", TeamID: "team-1", ProjectSlug: "perf-project-2", Title: "Test Video 3", UploadedByID: &uploaderID, State: models.VideoStateProcessing},
	}
	for _, v := range videos {
		if err := db.Create(&v).Error; err != nil {
			t.Fatalf("seed video: %v", err)
		}
	}

	// Create some watch segments for analytics queries
	segments := []models.VideoWatchSegment{
		{ID: "seg-1", VideoID: "perf-video-1", UserID: &uploaderID, SessionID: "session-1", StartTime: 0, EndTime: 10, Duration: 10, PlaybackSpeed: 1.0},
		{ID: "seg-2", VideoID: "perf-video-1", UserID: &uploaderID, SessionID: "session-1", StartTime: 10, EndTime: 20, Duration: 10, PlaybackSpeed: 1.0},
	}
	for _, s := range segments {
		if err := db.Create(&s).Error; err != nil {
			t.Fatalf("seed segment: %v", err)
		}
	}
}

func seedLargeDataset(t *testing.T, db *gorm.DB) {
	t.Helper()

	uploaderID := "u-1"

	// Create many videos to test index performance
	for i := 1; i <= 100; i++ {
		projectSlug := fmt.Sprintf("load-project-%d", (i%5)+1)
		
		// Create project if it doesn't exist
		if i <= 5 {
			project := models.Project{
				TeamID: "team-1",
				Slug:   projectSlug,
				Name:   fmt.Sprintf("Load Project %d", i),
			}
			_ = db.Create(&project).Error // Ignore duplicate errors
		}

		video := models.Video{
			ID:            fmt.Sprintf("load-video-%d", i),
			TeamID:        "team-1",
			ProjectSlug:   projectSlug,
			Title:         fmt.Sprintf("Load Test Video %d", i),
			UploadedByID:  &uploaderID,
			State:         models.VideoStateReady,
			FileSizeBytes: int64Ptr(int64(1024 * 1024 * (50 + i))),
		}
		if err := db.Create(&video).Error; err != nil {
			t.Logf("Warning: failed to create video %d: %v", i, err)
		}

		// Add watch segments for first 10 videos
		if i <= 10 {
			for j := 0; j < 5; j++ {
				segment := models.VideoWatchSegment{
					ID:            fmt.Sprintf("load-seg-%d-%d", i, j),
					VideoID:       video.ID,
					UserID:        &uploaderID,
					SessionID:     fmt.Sprintf("load-session-%d", i),
					StartTime:     float64(j * 10),
					EndTime:       float64((j + 1) * 10),
					Duration:      10,
					PlaybackSpeed: 1.0,
				}
				_ = db.Create(&segment).Error
			}
		}
	}

	t.Logf("Seeded %d videos and watch segments", 100)
}

func int64Ptr(v int64) *int64 {
	return &v
}
