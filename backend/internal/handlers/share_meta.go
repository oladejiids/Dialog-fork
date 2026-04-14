package handlers

import (
	"fmt"
	"html"
	"net/http"
	"strings"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/sharelinks"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// ShareMeta serves OG/Twitter metadata for share links.
func (h *Handler) ShareMeta(c *gin.Context) {
	id := strings.TrimSpace(c.Param("id"))
	if id == "" {
		respondError(c, http.StatusNotFound, "not found")
		return
	}

	sl, err := sharelinks.Resolve(c, h.DB, id)
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusGone, "share link expired or revoked")
			return
		}
		respondError(c, http.StatusNotFound, "not found")
		return
	}

	appTarget := "/share/" + id
	baseURL := requestPublicBaseURL(c)
	pageURL := baseURL + appTarget
	siteName := "Ascents Dialog"
	title := "Shared content"
	description := "View shared content in Ascents Dialog."
	imageURL := baseURL + "/assets/favicon.png"

	switch sl.ResourceType {
	case "video":
		var v models.Video
		if err := h.DB.Where("id = ? AND team_id = ?", sl.ResourceID, sl.TeamID).First(&v).Error; err == nil {
			appTarget = "/shared/video/" + id
			pageURL = baseURL + "/share/" + id
			title = strings.TrimSpace(v.Title)
			if title == "" {
				title = "Shared video"
			}
			if v.Summary != nil && strings.TrimSpace(*v.Summary) != "" {
				description = strings.TrimSpace(*v.Summary)
			} else if v.Description != nil && strings.TrimSpace(*v.Description) != "" {
				description = strings.TrimSpace(*v.Description)
			} else {
				description = "Watch this shared video in Ascents Dialog."
			}
			imageURL = baseURL + h.apiURL("/share/"+id+"/video/thumbnail")
		}
	case "call":
		var call models.Call
		if err := h.DB.Where("id = ?", sl.ResourceID).First(&call).Error; err == nil {
			appTarget = "/shared/call/" + id
			pageURL = baseURL + "/share/" + id
			title = strings.TrimSpace(call.Title)
			if title == "" {
				title = "Shared call"
			}
			description = "Open this shared call in Ascents Dialog."
		}
	}

	// If a regular browser reaches this endpoint, route it to the app page.
	if !isLikelyCrawler(c.GetHeader("User-Agent")) {
		c.Redirect(http.StatusTemporaryRedirect, appTarget)
		return
	}

	safeTitle := html.EscapeString(title)
	safeDescription := html.EscapeString(description)
	safeImage := html.EscapeString(imageURL)
	safeURL := html.EscapeString(pageURL)
	safeSiteName := html.EscapeString(siteName)

	c.Header("Content-Type", "text/html; charset=utf-8")
	c.String(http.StatusOK, fmt.Sprintf(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>%s</title>
  <meta name="description" content="%s" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="%s" />
  <meta property="og:description" content="%s" />
  <meta property="og:site_name" content="%s" />
  <meta property="og:url" content="%s" />
  <meta property="og:image" content="%s" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="%s" />
  <meta name="twitter:description" content="%s" />
  <meta name="twitter:image" content="%s" />
</head>
<body></body>
</html>`, safeTitle, safeDescription, safeTitle, safeDescription, safeSiteName, safeURL, safeImage, safeTitle, safeDescription, safeImage))
}

func requestPublicBaseURL(c *gin.Context) string {
	scheme := strings.TrimSpace(c.GetHeader("X-Forwarded-Proto"))
	if scheme == "" {
		if c.Request.TLS != nil {
			scheme = "https"
		} else {
			scheme = "http"
		}
	}

	host := strings.TrimSpace(c.GetHeader("X-Forwarded-Host"))
	if host == "" {
		host = strings.TrimSpace(c.Request.Host)
	}
	if host == "" {
		host = "localhost"
	}

	return scheme + "://" + host
}

func isLikelyCrawler(userAgent string) bool {
	ua := strings.ToLower(strings.TrimSpace(userAgent))
	if ua == "" {
		return false
	}

	keywords := []string{
		"bot",
		"crawler",
		"spider",
		"slackbot",
		"whatsapp",
		"discordbot",
		"telegrambot",
		"twitterbot",
		"facebookexternalhit",
		"linkedinbot",
		"skypeuripreview",
		"applebot",
		"imessage",
	}

	for _, keyword := range keywords {
		if strings.Contains(ua, keyword) {
			return true
		}
	}
	return false
}
