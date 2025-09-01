package router

import (
	"net/http"

	"log/slog"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// New creates a Gin engine with all routes registered.
func New(db *gorm.DB) *gin.Engine {
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(func(c *gin.Context) {
		start := time.Now()
		c.Next()
		dur := time.Since(start)
		slog.Info("http",
			"method", c.Request.Method,
			"path", c.Request.URL.Path,
			"status", c.Writer.Status(),
			"dur", dur.String(),
			"ip", c.ClientIP(),
		)
	})

	api := r.Group("/api")

	// Auth
	api.POST("/auth/exchange-google-token", notImplemented)
	api.GET("/auth/me", notImplemented)
	api.POST("/auth/logout", func(c *gin.Context) { c.Status(http.StatusNoContent) })

	// Me
	api.GET("/me/quota", notImplemented)
	api.GET("/me/projects", notImplemented)

	// Projects
	api.GET("/projects", notImplemented)
	api.POST("/projects", notImplemented)
	api.GET("/projects/:slug", notImplemented)
	api.PATCH("/projects/:slug", notImplemented)
	api.DELETE("/projects/:slug", func(c *gin.Context) { c.Status(http.StatusNoContent) })

	// Project members
	api.GET("/projects/:slug/members", notImplemented)
	api.POST("/projects/:slug/members", notImplemented)
	api.DELETE("/projects/:slug/members/:userId", func(c *gin.Context) { c.Status(http.StatusNoContent) })

	// Videos
	api.GET("/projects/:slug/videos", notImplemented)
	api.GET("/videos", notImplemented)
	api.POST("/videos", notImplemented)
	api.GET("/videos/:id", notImplemented)
	api.PATCH("/videos/:id", notImplemented)
	api.DELETE("/videos/:id", func(c *gin.Context) { c.Status(http.StatusNoContent) })

	// Uploads
	api.POST("/videos/:id/uploads/multipart/initiate", notImplemented)
	api.POST("/videos/:id/uploads/multipart/parts", notImplemented)
	api.POST("/videos/:id/uploads/multipart/complete", notImplemented)
	api.POST("/videos/:id/uploads/multipart/abort", func(c *gin.Context) { c.Status(http.StatusNoContent) })

	// Status
	api.GET("/videos/:id/status", notImplemented)

	// Streaming and download
	api.GET("/videos/:id/stream", func(c *gin.Context) { c.Status(http.StatusOK) })
	api.HEAD("/videos/:id/stream", func(c *gin.Context) { c.Status(http.StatusOK) })
	api.GET("/videos/:id/download", func(c *gin.Context) { c.Status(http.StatusOK) })
	api.GET("/videos/:id/thumbnail", func(c *gin.Context) { c.Status(http.StatusOK) })

	// Interactions
	api.POST("/videos/:id/views", func(c *gin.Context) { c.JSON(http.StatusAccepted, gin.H{"ack": true}) })

	// Comments
	api.GET("/videos/:id/comments", notImplemented)
	api.POST("/videos/:id/comments", notImplemented)
	api.DELETE("/videos/:id/comments/:commentId", func(c *gin.Context) { c.Status(http.StatusNoContent) })

	// Captions
	api.GET("/videos/:id/captions", notImplemented)
	api.POST("/videos/:id/captions", notImplemented)
	api.DELETE("/videos/:id/captions/:trackId", func(c *gin.Context) { c.Status(http.StatusNoContent) })

	// Transcript
	api.GET("/videos/:id/transcript", notImplemented)

	return r
}

func notImplemented(c *gin.Context) {
	c.JSON(http.StatusNotImplemented, gin.H{"error": gin.H{"code": "not_implemented", "message": "Endpoint stub"}})
}
