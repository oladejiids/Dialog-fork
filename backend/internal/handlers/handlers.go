package handlers

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type Handler struct {
	DB *gorm.DB
}

func New(db *gorm.DB) *Handler { return &Handler{DB: db} }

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
	// TODO: read from JWT claims context set by auth middleware
	return "00000000-0000-0000-0000-000000000000"
}
