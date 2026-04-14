package middleware

import (
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/auth"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// OrAuthMiddleware tries API key first, then Hanko cookie.
// This allows routes to be accessed by both MCP/service clients and web browsers.
func OrAuthMiddleware(validator auth.SessionValidator, db *gorm.DB) gin.HandlerFunc {
	apiKeyMW := APIKeyAuthMiddleware(db)
	hankoMW := auth.Middleware(validator)

	return func(c *gin.Context) {
		// Try API key first (check for Authorization header)
		if authHeader := c.GetHeader("Authorization"); authHeader != "" {
			apiKeyMW(c)
			if !c.IsAborted() {
				return // API key succeeded
			}
			// Reset abort for next attempt
			c.Errors = c.Errors[:0]
			c.Writer = &responseWriterWrapper{c.Writer, false}
		}

		// Try Hanko cookie
		hankoMW(c)
	}
}

// Wrapper to prevent premature writes from failed auth attempts
type responseWriterWrapper struct {
	gin.ResponseWriter
	written bool
}

func (w *responseWriterWrapper) WriteHeader(code int) {
	if !w.written {
		w.ResponseWriter.WriteHeader(code)
		w.written = true
	}
}

func (w *responseWriterWrapper) Write(data []byte) (int, error) {
	w.written = true
	return w.ResponseWriter.Write(data)
}
