package handlers

import (
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/buckets"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/tcache"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type Handler struct {
	DB          *gorm.DB
	ThumbCache  *tcache.Cache
	Store       buckets.ObjectStore
	ThumbMaxAge string
}

func New(db *gorm.DB) *Handler {
	h := &Handler{DB: db}
	// Defaults: local storage at ./data and 32MB cache with 5m TTL
	maxBytes := 32 * 1024 * 1024
	if v := strings.TrimSpace(os.Getenv("THUMBNAIL_CACHE_MAX_BYTES")); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			maxBytes = n
		}
	}
	ttl := 5 * time.Minute
	if v := strings.TrimSpace(os.Getenv("THUMBNAIL_CACHE_TTL")); v != "" {
		if d, err := time.ParseDuration(v); err == nil {
			ttl = d
		}
	}
	h.ThumbMaxAge = strings.TrimSpace(os.Getenv("THUMBNAIL_CACHE_CONTROL"))
	if h.ThumbMaxAge == "" {
		h.ThumbMaxAge = "public, max-age=300"
	}
	h.ThumbCache = tcache.New(maxBytes, ttl)

	h.Store = buckets.NewFromEnv()
	return h
}

func respondError(c *gin.Context, code int, msg string) {
	c.JSON(code, gin.H{"error": gin.H{"code": http.StatusText(code), "message": msg}})
}

func parseLimit(c *gin.Context, def, max int) int {
	s := c.Query("limit")
	if s == "" {
		return def
	}
	n, err := strconv.Atoi(s)
	if err != nil || n <= 0 {
		return def
	}
	if n > max {
		return max
	}
	return n
}

func parseTime(c *gin.Context, key string) *time.Time {
	v := strings.TrimSpace(c.Query(key))
	if v == "" {
		return nil
	}
	t, err := time.Parse(time.RFC3339, v)
	if err != nil {
		return nil
	}
	return &t
}

func slugify(s string) string {
	s = strings.TrimSpace(strings.ToLower(s))
	s = strings.ReplaceAll(s, " ", "-")
	// keep only [a-z0-9-]
	out := make([]rune, 0, len(s))
	for _, r := range s {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9', r == '-':
			out = append(out, r)
		default:
			// skip
		}
	}
	return strings.Trim(strings.ReplaceAll(string(out), "--", "-"), "-")
}

// currentUserID mocks extracting the user id from auth; replace with real auth.
func currentUserID(c *gin.Context) string {
	if v, ok := c.Get("user.subject"); ok {
		if s, ok2 := v.(string); ok2 && s != "" {
			return s
		}
	}
	return "00000000-0000-0000-0000-000000000000"
}
