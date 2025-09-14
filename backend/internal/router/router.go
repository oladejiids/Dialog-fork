package router

import (
	"net/http"

	"log/slog"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/handlers"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	docs "github.com/IDS-Company/Ascents-Dialog/backend/docs" // swag init generates docs.go in this package
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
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

	// Swagger docs
	r.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))
	docs.SwaggerInfo.BasePath = "/api/v1"

	api := r.Group("/api/v1")
	h := handlers.New(db)

	// Auth
	api.POST("/auth/exchange-google-token", h.ExchangeGoogleToken)
	api.GET("/auth/me", h.Me)
	api.POST("/auth/logout", func(c *gin.Context) { c.Status(http.StatusNoContent) })

	// Me
	api.GET("/me/quota", h.Quota)
	api.GET("/me/projects", h.MyProjects)

	// Projects
	api.GET("/projects", h.ListProjects)
	api.POST("/projects", h.CreateProject)
	api.GET("/projects/:slug", h.GetProject)
	api.PATCH("/projects/:slug", h.UpdateProject)
	api.DELETE("/projects/:slug", h.DeleteProject)
	// Project share links
	api.POST("/projects/:slug/sharelinks", h.CreateProjectShare)
	api.GET("/projects/:slug/sharelinks", h.ListProjectShares)

	// Project members
	api.GET("/projects/:slug/members", h.ListMembers)
	api.POST("/projects/:slug/members", h.AddMembers)
	api.DELETE("/projects/:slug/members/:userId", h.RemoveMember)

	// Teams
	api.GET("/teams/:teamId/members", h.ListTeamMembers)

	// Videos
	api.GET("/projects/:slug/videos", h.ListProjectVideos)
	api.GET("/videos", h.ListVideos)
	api.POST("/videos", h.CreateVideo)
	api.GET("/videos/:id", h.GetVideo)
	api.PATCH("/videos/:id", h.UpdateVideo)
	api.DELETE("/videos/:id", h.DeleteVideo)
	// Video share links
	api.POST("/videos/:id/sharelinks", h.CreateVideoShare)
	api.GET("/videos/:id/sharelinks", h.ListVideoShares)

	// Revoke share link
	api.DELETE("/sharelinks/:id", h.RevokeShare)

	// Uploads
	api.POST("/videos/:id/uploads/multipart/initiate", h.InitiateMultipart)
	api.POST("/videos/:id/uploads/multipart/parts", h.MultipartParts)
	api.POST("/videos/:id/uploads/multipart/complete", h.CompleteMultipart)
	api.POST("/videos/:id/uploads/multipart/abort", h.AbortMultipart)

	// Status
	api.GET("/videos/:id/status", h.VideoStatus)

	// Streaming and download
	api.GET("/videos/:id/stream", func(c *gin.Context) { c.Status(http.StatusOK) })
	api.HEAD("/videos/:id/stream", func(c *gin.Context) { c.Status(http.StatusOK) })
	api.GET("/videos/:id/download", func(c *gin.Context) { c.Status(http.StatusOK) })
	api.GET("/videos/:id/thumbnail", h.Thumbnail)

	// Interactions
	api.POST("/videos/:id/views", h.RegisterView)

	// Comments
	api.GET("/videos/:id/comments", h.ListComments)
	api.POST("/videos/:id/comments", h.AddComment)
	api.DELETE("/videos/:id/comments/:commentId", h.DeleteComment)

	// Captions
	api.GET("/videos/:id/captions", h.ListCaptions)
	api.POST("/videos/:id/captions", h.UploadCaption)
	api.DELETE("/videos/:id/captions/:trackId", h.DeleteCaption)

	// Transcript
	api.GET("/videos/:id/transcript", h.GetTranscript)

	// Public share resolve
	api.GET("/share/:id/video", h.ShareGetVideo)
	api.GET("/share/:id/videos", h.ShareProjectVideos)

	return r
}

func notImplemented(c *gin.Context) {
	c.JSON(http.StatusNotImplemented, gin.H{"error": gin.H{"code": "not_implemented", "message": "Endpoint stub"}})
}
