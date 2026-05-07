package handlers

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/config"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	discordOAuthBaseURL   = "https://discord.com/oauth2/authorize"
	discordAPIBaseURL     = "https://discord.com/api/v10"
	discordDefaultPerms   = "536956992"
	discordOAuthStateTTL  = 10 * time.Minute
	discordAuditStatusOK  = "ok"
	discordAuditStatusErr = "error"
)

type discordRuntimeConfig struct {
	ClientID         string
	ClientSecret     string
	BotToken         string
	InstallRedirect  string
	LinkRedirect     string
	Permissions      string
	PostAuthRedirect string
	GatewayEnabled   bool
}

func loadDiscordRuntimeConfig() discordRuntimeConfig {
	cfg := discordRuntimeConfig{
		ClientID:         strings.TrimSpace(os.Getenv("DISCORD_CLIENT_ID")),
		ClientSecret:     strings.TrimSpace(os.Getenv("DISCORD_CLIENT_SECRET")),
		BotToken:         strings.TrimSpace(os.Getenv("DISCORD_BOT_TOKEN")),
		InstallRedirect:  strings.TrimSpace(os.Getenv("DISCORD_INSTALL_REDIRECT_URI")),
		LinkRedirect:     strings.TrimSpace(os.Getenv("DISCORD_LINK_REDIRECT_URI")),
		Permissions:      strings.TrimSpace(os.Getenv("DISCORD_BOT_PERMISSIONS")),
		PostAuthRedirect: strings.TrimSpace(os.Getenv("DISCORD_POST_AUTH_REDIRECT_URL")),
	}
	if cfg.Permissions == "" {
		cfg.Permissions = discordDefaultPerms
	}
	if cfg.PostAuthRedirect == "" {
		origins := config.GetCORSOrigins()
		for _, origin := range origins {
			origin = strings.TrimSpace(origin)
			if origin == "" || origin == "*" {
				continue
			}
			cfg.PostAuthRedirect = strings.TrimRight(origin, "/") + "/settings/integrations"
			break
		}
	}
	if cfg.PostAuthRedirect == "" {
		cfg.PostAuthRedirect = "/settings/integrations"
	}
	cfg.GatewayEnabled = !strings.EqualFold(strings.TrimSpace(os.Getenv("DISCORD_GATEWAY_ENABLED")), "false")
	return cfg
}

// LogDiscordConfigSanityCheck inspects the Discord runtime config at startup and
// warns about misconfigurations that would break the OAuth callback round-trip
// in production (e.g. localhost redirect URIs leaking from a copied .env file).
func LogDiscordConfigSanityCheck() {
	cfg := loadDiscordRuntimeConfig()
	if !cfg.oauthConfigured() {
		slog.Info("discord oauth not configured (DISCORD_CLIENT_ID/SECRET missing); link & install flows disabled")
		return
	}
	if isLocalRedirect(cfg.LinkRedirect) {
		slog.Warn("DISCORD_LINK_REDIRECT_URI points at localhost; production callbacks will fail",
			"value", cfg.LinkRedirect)
	}
	if isLocalRedirect(cfg.InstallRedirect) {
		slog.Warn("DISCORD_INSTALL_REDIRECT_URI points at localhost; production callbacks will fail",
			"value", cfg.InstallRedirect)
	}
	if isLocalRedirect(cfg.PostAuthRedirect) {
		slog.Warn("DISCORD_POST_AUTH_REDIRECT_URL points at localhost; users will be bounced to localhost after auth",
			"value", cfg.PostAuthRedirect)
	}
}

func isLocalRedirect(value string) bool {
	if value == "" {
		return false
	}
	lower := strings.ToLower(value)
	return strings.Contains(lower, "localhost") || strings.Contains(lower, "127.0.0.1")
}

func (cfg discordRuntimeConfig) oauthConfigured() bool {
	return cfg.ClientID != "" && cfg.ClientSecret != ""
}

func (cfg discordRuntimeConfig) installConfigured() bool {
	return cfg.oauthConfigured() && cfg.InstallRedirect != ""
}

func (cfg discordRuntimeConfig) linkConfigured() bool {
	return cfg.oauthConfigured() && cfg.LinkRedirect != ""
}

func (cfg discordRuntimeConfig) botConfigured() bool {
	return cfg.BotToken != ""
}

type discordOAuthTokenResponse struct {
	AccessToken  string `json:"access_token"`
	TokenType    string `json:"token_type"`
	ExpiresIn    int    `json:"expires_in"`
	RefreshToken string `json:"refresh_token"`
	Scope        string `json:"scope"`
}

type discordUserProfile struct {
	ID            string `json:"id"`
	Username      string `json:"username"`
	Discriminator string `json:"discriminator"`
	Avatar        string `json:"avatar"`
	Bot           bool   `json:"bot"`
}

type discordGuild struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type discordGuildChannel struct {
	ID       string `json:"id"`
	GuildID  string `json:"guild_id"`
	ParentID string `json:"parent_id"`
	Name     string `json:"name"`
	Type     int    `json:"type"`
}

type discordGuildRole struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type discordAPIClient struct {
	cfg        discordRuntimeConfig
	httpClient *http.Client
}

func newDiscordAPIClient(cfg discordRuntimeConfig) *discordAPIClient {
	return &discordAPIClient{
		cfg: cfg,
		httpClient: &http.Client{
			Timeout: 20 * time.Second,
		},
	}
}

func (c *discordAPIClient) exchangeCode(ctx context.Context, code string, redirectURI string) (*discordOAuthTokenResponse, error) {
	form := url.Values{}
	form.Set("client_id", c.cfg.ClientID)
	form.Set("client_secret", c.cfg.ClientSecret)
	form.Set("grant_type", "authorization_code")
	form.Set("code", code)
	form.Set("redirect_uri", redirectURI)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, discordAPIBaseURL+"/oauth2/token", strings.NewReader(form.Encode()))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
		return nil, fmt.Errorf("discord token exchange failed: status=%d body=%s", resp.StatusCode, strings.TrimSpace(string(body)))
	}

	var out discordOAuthTokenResponse
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	if strings.TrimSpace(out.AccessToken) == "" {
		return nil, errors.New("discord token exchange returned empty access_token")
	}
	return &out, nil
}

func (c *discordAPIClient) getAuthedUser(ctx context.Context, accessToken string) (*discordUserProfile, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, discordAPIBaseURL+"/users/@me", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
		return nil, fmt.Errorf("discord user fetch failed: status=%d body=%s", resp.StatusCode, strings.TrimSpace(string(body)))
	}

	var out discordUserProfile
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	if strings.TrimSpace(out.ID) == "" {
		return nil, errors.New("discord user response missing id")
	}
	return &out, nil
}

func (c *discordAPIClient) doBotJSON(ctx context.Context, method string, path string, body any, out any) error {
	if strings.TrimSpace(c.cfg.BotToken) == "" {
		return errors.New("discord bot token is not configured")
	}
	var payload io.Reader
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return err
		}
		payload = bytes.NewReader(encoded)
	}

	req, err := http.NewRequestWithContext(ctx, method, discordAPIBaseURL+path, payload)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bot "+c.cfg.BotToken)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
		return fmt.Errorf("discord api request failed: %s %s status=%d body=%s", method, path, resp.StatusCode, strings.TrimSpace(string(b)))
	}

	if out != nil {
		if err := json.NewDecoder(resp.Body).Decode(out); err != nil {
			return err
		}
	}
	return nil
}

func (c *discordAPIClient) fetchBotUser(ctx context.Context) (*discordUserProfile, error) {
	var me discordUserProfile
	if err := c.doBotJSON(ctx, http.MethodGet, "/users/@me", nil, &me); err != nil {
		return nil, err
	}
	return &me, nil
}

func (c *discordAPIClient) fetchGuild(ctx context.Context, guildID string) (*discordGuild, error) {
	var guild discordGuild
	if err := c.doBotJSON(ctx, http.MethodGet, "/guilds/"+url.PathEscape(guildID), nil, &guild); err != nil {
		return nil, err
	}
	return &guild, nil
}

func (c *discordAPIClient) fetchGuildChannels(ctx context.Context, guildID string) ([]discordGuildChannel, error) {
	var channels []discordGuildChannel
	if err := c.doBotJSON(ctx, http.MethodGet, "/guilds/"+url.PathEscape(guildID)+"/channels", nil, &channels); err != nil {
		return nil, err
	}
	return channels, nil
}

func (c *discordAPIClient) fetchChannel(ctx context.Context, channelID string) (*discordGuildChannel, error) {
	var channel discordGuildChannel
	if err := c.doBotJSON(ctx, http.MethodGet, "/channels/"+url.PathEscape(channelID), nil, &channel); err != nil {
		return nil, err
	}
	return &channel, nil
}

func (c *discordAPIClient) fetchGuildRoles(ctx context.Context, guildID string) (map[string]string, error) {
	guildID = strings.TrimSpace(guildID)
	if guildID == "" {
		return map[string]string{}, nil
	}
	var roles []discordGuildRole
	if err := c.doBotJSON(ctx, http.MethodGet, "/guilds/"+url.PathEscape(guildID)+"/roles", nil, &roles); err != nil {
		return nil, err
	}
	out := make(map[string]string, len(roles))
	for _, role := range roles {
		id := strings.TrimSpace(role.ID)
		if id == "" {
			continue
		}
		out[id] = strings.TrimSpace(role.Name)
	}
	return out, nil
}

func randomBase64URL(size int) (string, error) {
	if size <= 0 {
		size = 32
	}
	buf := make([]byte, size)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

func (h *Handler) createDiscordOAuthState(purpose string, teamID *string, userID *string) (*models.DiscordOAuthState, error) {
	stateValue, err := randomBase64URL(24)
	if err != nil {
		return nil, err
	}
	nonce, err := randomBase64URL(16)
	if err != nil {
		return nil, err
	}
	now := time.Now().UTC()
	record := &models.DiscordOAuthState{
		State:     stateValue,
		Purpose:   purpose,
		TeamID:    teamID,
		UserID:    userID,
		Nonce:     nonce,
		ExpiresAt: now.Add(discordOAuthStateTTL),
	}
	if err := h.DB.Create(record).Error; err != nil {
		return nil, err
	}
	_ = h.DB.Where("expires_at < ?", now.Add(-24*time.Hour)).Delete(&models.DiscordOAuthState{}).Error
	return record, nil
}

func (h *Handler) consumeDiscordOAuthState(state string, purpose string) (*models.DiscordOAuthState, error) {
	state = strings.TrimSpace(state)
	if state == "" {
		return nil, errors.New("state is required")
	}
	now := time.Now().UTC()
	var record models.DiscordOAuthState
	if err := h.DB.Where("state = ? AND purpose = ?", state, purpose).First(&record).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, errors.New("state not found")
		}
		return nil, err
	}
	if record.UsedAt != nil {
		return nil, errors.New("state already used")
	}
	if record.ExpiresAt.Before(now) {
		return nil, errors.New("state expired")
	}
	if err := h.DB.Model(&models.DiscordOAuthState{}).Where("id = ? AND used_at IS NULL", record.ID).Update("used_at", now).Error; err != nil {
		return nil, err
	}
	record.UsedAt = &now
	return &record, nil
}

func discordSecretKey(cfg discordRuntimeConfig) []byte {
	raw := strings.TrimSpace(os.Getenv("DISCORD_SECRET_KEY"))
	if raw != "" {
		if decoded, err := base64.StdEncoding.DecodeString(raw); err == nil && len(decoded) == 32 {
			return decoded
		}
		if len(raw) >= 32 {
			hash := sha256.Sum256([]byte(raw))
			return hash[:]
		}
	}
	seed := cfg.ClientSecret
	if seed == "" {
		seed = cfg.ClientID + ":" + cfg.BotToken
	}
	hash := sha256.Sum256([]byte(seed))
	return hash[:]
}

func encryptDiscordSecret(cfg discordRuntimeConfig, plain string) (string, error) {
	plain = strings.TrimSpace(plain)
	if plain == "" {
		return "", nil
	}
	block, err := aes.NewCipher(discordSecretKey(cfg))
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	sealed := gcm.Seal(nil, nonce, []byte(plain), nil)
	combined := append(nonce, sealed...)
	return base64.StdEncoding.EncodeToString(combined), nil
}

func decryptDiscordSecret(cfg discordRuntimeConfig, cipherText string) (string, error) {
	cipherText = strings.TrimSpace(cipherText)
	if cipherText == "" {
		return "", nil
	}
	decoded, err := base64.StdEncoding.DecodeString(cipherText)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(discordSecretKey(cfg))
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonceSize := gcm.NonceSize()
	if len(decoded) <= nonceSize {
		return "", errors.New("invalid encrypted secret payload")
	}
	nonce := decoded[:nonceSize]
	body := decoded[nonceSize:]
	plain, err := gcm.Open(nil, nonce, body, nil)
	if err != nil {
		return "", err
	}
	return string(plain), nil
}

func (h *Handler) createDiscordAuditLog(teamID string, userID *string, action string, status string, detail string) {
	action = strings.TrimSpace(action)
	status = strings.TrimSpace(status)
	if action == "" || status == "" || strings.TrimSpace(teamID) == "" {
		return
	}
	var detailPtr *string
	detail = strings.TrimSpace(detail)
	if detail != "" {
		detailPtr = &detail
	}
	_ = h.DB.Create(&models.DiscordAuditLog{TeamID: teamID, UserID: userID, Action: action, Status: status, Detail: detailPtr}).Error
}

func (h *Handler) registerDiscordEventReceipt(teamID string, eventKey string, eventType string, sequence int64) (bool, error) {
	teamID = strings.TrimSpace(teamID)
	eventKey = strings.TrimSpace(eventKey)
	if teamID == "" || eventKey == "" {
		return true, nil
	}
	receipt := models.DiscordGatewayEventReceipt{TeamID: teamID, EventKey: eventKey, EventType: strings.TrimSpace(eventType), Sequence: sequence}
	result := h.DB.Clauses(clause.OnConflict{DoNothing: true}).Create(&receipt)
	if result.Error != nil {
		return false, result.Error
	}
	return result.RowsAffected > 0, nil
}

func (h *Handler) verifyDiscordIntegration(ctx context.Context, cfg discordRuntimeConfig, integration *models.DiscordTeamIntegration) (bool, string, *discordUserProfile, *discordGuild) {
	if integration == nil {
		return false, "team server not connected", nil, nil
	}
	if !cfg.botConfigured() {
		return false, "discord bot token is not configured", nil, nil
	}
	client := newDiscordAPIClient(cfg)
	botUser, err := client.fetchBotUser(ctx)
	if err != nil {
		return false, err.Error(), nil, nil
	}
	guild, err := client.fetchGuild(ctx, integration.DiscordServerID)
	if err != nil {
		return false, err.Error(), botUser, nil
	}
	return true, "", botUser, guild
}

func discordBuildAvatarURL(userID string, avatar string) *string {
	if strings.TrimSpace(userID) == "" || strings.TrimSpace(avatar) == "" {
		return nil
	}
	value := fmt.Sprintf("https://cdn.discordapp.com/avatars/%s/%s.png", userID, avatar)
	return &value
}

func discordUsernameWithDiscriminator(profile *discordUserProfile) string {
	if profile == nil {
		return ""
	}
	name := strings.TrimSpace(profile.Username)
	discrim := strings.TrimSpace(profile.Discriminator)
	if name == "" {
		return ""
	}
	if discrim == "" || discrim == "0" {
		return name
	}
	return name + "#" + discrim
}

func (h *Handler) discordInstallRedirectURL(success bool, reason string) string {
	cfg := loadDiscordRuntimeConfig()
	base := cfg.PostAuthRedirect
	status := "success"
	if !success {
		status = "error"
	}
	query := url.Values{}
	query.Set("discordInstall", status)
	if strings.TrimSpace(reason) != "" {
		query.Set("reason", strings.TrimSpace(reason))
	}
	if strings.Contains(base, "?") {
		return base + "&" + query.Encode()
	}
	return base + "?" + query.Encode()
}

func (h *Handler) discordLinkRedirectURL(success bool, reason string) string {
	cfg := loadDiscordRuntimeConfig()
	base := cfg.PostAuthRedirect
	status := "success"
	if !success {
		status = "error"
	}
	query := url.Values{}
	query.Set("discordLink", status)
	if strings.TrimSpace(reason) != "" {
		query.Set("reason", strings.TrimSpace(reason))
	}
	if strings.Contains(base, "?") {
		return base + "&" + query.Encode()
	}
	return base + "?" + query.Encode()
}

func (h *Handler) DiscordInstallURL(c *gin.Context) {
	teamID := c.GetString("team.id")
	userID := currentUserID(c)
	cfg := loadDiscordRuntimeConfig()
	if !cfg.installConfigured() {
		respondError(c, http.StatusBadRequest, "Discord install is not configured")
		return
	}
	teamRef := teamID
	userRef := userID
	state, err := h.createDiscordOAuthState("install", &teamRef, &userRef)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to create install state")
		return
	}
	params := url.Values{}
	params.Set("client_id", cfg.ClientID)
	params.Set("response_type", "code")
	params.Set("scope", "bot applications.commands")
	params.Set("permissions", cfg.Permissions)
	params.Set("redirect_uri", cfg.InstallRedirect)
	params.Set("state", state.State)
	params.Set("disable_guild_select", "false")

	installURL := discordOAuthBaseURL + "?" + params.Encode()
	h.createDiscordAuditLog(teamID, &userID, "install_url_requested", discordAuditStatusOK, "")
	c.JSON(http.StatusOK, gin.H{"url": installURL, "expiresAt": state.ExpiresAt})
}

func (h *Handler) DiscordInstallCallback(c *gin.Context) {
	cfg := loadDiscordRuntimeConfig()
	if !cfg.installConfigured() {
		respondError(c, http.StatusBadRequest, "Discord install is not configured")
		return
	}
	stateValue := strings.TrimSpace(c.Query("state"))
	code := strings.TrimSpace(c.Query("code"))
	guildID := strings.TrimSpace(c.Query("guild_id"))
	permissions := strings.TrimSpace(c.Query("permissions"))
	if stateValue == "" || code == "" || guildID == "" {
		c.Redirect(http.StatusFound, h.discordInstallRedirectURL(false, "missing_oauth_params"))
		return
	}

	state, err := h.consumeDiscordOAuthState(stateValue, "install")
	if err != nil {
		c.Redirect(http.StatusFound, h.discordInstallRedirectURL(false, "invalid_state"))
		return
	}
	if state.TeamID == nil || strings.TrimSpace(*state.TeamID) == "" || state.UserID == nil || strings.TrimSpace(*state.UserID) == "" {
		c.Redirect(http.StatusFound, h.discordInstallRedirectURL(false, "state_context_missing"))
		return
	}
	teamID := strings.TrimSpace(*state.TeamID)
	userID := strings.TrimSpace(*state.UserID)

	client := newDiscordAPIClient(cfg)
	if _, err := client.exchangeCode(c.Request.Context(), code, cfg.InstallRedirect); err != nil {
		h.createDiscordAuditLog(teamID, &userID, "install_callback", discordAuditStatusErr, err.Error())
		c.Redirect(http.StatusFound, h.discordInstallRedirectURL(false, "token_exchange_failed"))
		return
	}

	integration := models.DiscordTeamIntegration{
		TeamID:          teamID,
		DiscordServerID: guildID,
		Status:          "connected",
		BotInstalled:    true,
		ConnectedBy:     userID,
	}
	if permissions != "" {
		integration.Permissions = &permissions
	}
	if cfg.ClientID != "" {
		integration.AppID = &cfg.ClientID
	}
	now := time.Now().UTC()
	integration.ConnectedAt = &now

	ok, reason, botUser, guild := h.verifyDiscordIntegration(c.Request.Context(), cfg, &integration)
	if botUser != nil && strings.TrimSpace(botUser.ID) != "" {
		integration.BotUserID = &botUser.ID
	}
	if guild != nil && strings.TrimSpace(guild.Name) != "" {
		integration.DiscordServerName = &guild.Name
	}
	if !ok {
		integration.Status = "incomplete"
		integration.BotInstalled = false
	}

	updates := map[string]any{
		"discord_server_id":   integration.DiscordServerID,
		"discord_server_name": integration.DiscordServerName,
		"status":              integration.Status,
		"bot_installed":       integration.BotInstalled,
		"connected_by":        integration.ConnectedBy,
		"connected_at":        integration.ConnectedAt,
		"app_id":              integration.AppID,
		"bot_user_id":         integration.BotUserID,
		"permissions":         integration.Permissions,
		"updated_at":          now,
	}
	if err := h.DB.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "team_id"}}, DoUpdates: clause.Assignments(updates)}).Create(&integration).Error; err != nil {
		h.createDiscordAuditLog(teamID, &userID, "install_callback", discordAuditStatusErr, err.Error())
		c.Redirect(http.StatusFound, h.discordInstallRedirectURL(false, "persist_failed"))
		return
	}

	if ok {
		h.createDiscordAuditLog(teamID, &userID, "install_callback", discordAuditStatusOK, "guild connected")
		c.Redirect(http.StatusFound, h.discordInstallRedirectURL(true, ""))
		return
	}
	h.createDiscordAuditLog(teamID, &userID, "install_callback", discordAuditStatusErr, reason)
	c.Redirect(http.StatusFound, h.discordInstallRedirectURL(false, "permissions_check_failed"))
}

func (h *Handler) DiscordLinkURL(c *gin.Context) {
	teamID := c.GetString("team.id")
	userID := currentUserID(c)
	cfg := loadDiscordRuntimeConfig()
	if !cfg.linkConfigured() {
		respondError(c, http.StatusBadRequest, "Discord link is not configured")
		return
	}
	teamRef := teamID
	userRef := userID
	state, err := h.createDiscordOAuthState("link", &teamRef, &userRef)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to create link state")
		return
	}
	params := url.Values{}
	params.Set("client_id", cfg.ClientID)
	params.Set("response_type", "code")
	params.Set("scope", "identify")
	params.Set("redirect_uri", cfg.LinkRedirect)
	params.Set("state", state.State)
	params.Set("prompt", "consent")

	linkURL := discordOAuthBaseURL + "?" + params.Encode()
	h.createDiscordAuditLog(teamID, &userID, "link_url_requested", discordAuditStatusOK, "")
	c.JSON(http.StatusOK, gin.H{"url": linkURL, "expiresAt": state.ExpiresAt})
}

func (h *Handler) DiscordLinkCallback(c *gin.Context) {
	cfg := loadDiscordRuntimeConfig()
	if !cfg.linkConfigured() {
		respondError(c, http.StatusBadRequest, "Discord link is not configured")
		return
	}
	stateValue := strings.TrimSpace(c.Query("state"))
	code := strings.TrimSpace(c.Query("code"))
	if stateValue == "" || code == "" {
		c.Redirect(http.StatusFound, h.discordLinkRedirectURL(false, "missing_oauth_params"))
		return
	}

	state, err := h.consumeDiscordOAuthState(stateValue, "link")
	if err != nil {
		c.Redirect(http.StatusFound, h.discordLinkRedirectURL(false, "invalid_state"))
		return
	}
	if state.TeamID == nil || strings.TrimSpace(*state.TeamID) == "" || state.UserID == nil || strings.TrimSpace(*state.UserID) == "" {
		c.Redirect(http.StatusFound, h.discordLinkRedirectURL(false, "state_context_missing"))
		return
	}
	teamID := strings.TrimSpace(*state.TeamID)
	userID := strings.TrimSpace(*state.UserID)

	client := newDiscordAPIClient(cfg)
	token, err := client.exchangeCode(c.Request.Context(), code, cfg.LinkRedirect)
	if err != nil {
		h.createDiscordAuditLog(teamID, &userID, "link_callback", discordAuditStatusErr, err.Error())
		c.Redirect(http.StatusFound, h.discordLinkRedirectURL(false, "token_exchange_failed"))
		return
	}
	profile, err := client.getAuthedUser(c.Request.Context(), token.AccessToken)
	if err != nil {
		h.createDiscordAuditLog(teamID, &userID, "link_callback", discordAuditStatusErr, err.Error())
		c.Redirect(http.StatusFound, h.discordLinkRedirectURL(false, "user_fetch_failed"))
		return
	}

	now := time.Now().UTC()
	discordUserID := profile.ID
	discordUsername := discordUsernameWithDiscriminator(profile)
	discordAvatar := discordBuildAvatarURL(profile.ID, profile.Avatar)
	scopes := []string{}
	for _, rawScope := range strings.Fields(strings.TrimSpace(token.Scope)) {
		scope := strings.TrimSpace(rawScope)
		if scope != "" {
			scopes = append(scopes, scope)
		}
	}
	sort.Strings(scopes)

	link := models.DiscordUserLink{
		TeamID:           teamID,
		UserID:           userID,
		DiscordUserID:    &discordUserID,
		DiscordUsername:  &discordUsername,
		DiscordAvatarURL: discordAvatar,
		Status:           models.DiscordLinkStatusLinked,
		Scopes:           scopes,
		LinkedAt:         &now,
	}

	txErr := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("team_id = ? AND user_id = ?", teamID, userID).Delete(&models.DiscordUserLink{}).Error; err != nil {
			return err
		}
		return tx.Create(&link).Error
	})
	if txErr != nil {
		h.createDiscordAuditLog(teamID, &userID, "link_callback", discordAuditStatusErr, txErr.Error())
		c.Redirect(http.StatusFound, h.discordLinkRedirectURL(false, "persist_failed"))
		return
	}

	h.createDiscordAuditLog(teamID, &userID, "link_callback", discordAuditStatusOK, "user linked")
	c.Redirect(http.StatusFound, h.discordLinkRedirectURL(true, ""))
}

func (h *Handler) buildDiscordIntegrationStatus(c *gin.Context, teamID string, userID string) (map[string]any, error) {
	cfg := loadDiscordRuntimeConfig()

	userLinked := false
	teamConnected := false
	blockingStep := ""
	blockingReason := ""

	var link models.DiscordUserLink
	if err := h.DB.Where("team_id = ? AND user_id = ?", teamID, userID).First(&link).Error; err == nil {
		userLinked = strings.EqualFold(strings.TrimSpace(link.Status), models.DiscordLinkStatusLinked) && link.DiscordUserID != nil && strings.TrimSpace(*link.DiscordUserID) != ""
	}

	var integration models.DiscordTeamIntegration
	hasIntegration := h.DB.Where("team_id = ?", teamID).First(&integration).Error == nil

	verifiedIntegration := false
	integrationReason := ""
	if hasIntegration {
		var botUser *discordUserProfile
		var guild *discordGuild
		verifiedIntegration, integrationReason, botUser, guild = h.verifyDiscordIntegration(c.Request.Context(), cfg, &integration)
		if botUser != nil && strings.TrimSpace(botUser.ID) != "" {
			integration.BotUserID = &botUser.ID
		}
		if guild != nil && strings.TrimSpace(guild.Name) != "" {
			integration.DiscordServerName = &guild.Name
		}
		if verifiedIntegration {
			integration.Status = "connected"
			integration.BotInstalled = true
		} else {
			integration.Status = "incomplete"
			integration.BotInstalled = false
		}
		_ = h.DB.Model(&models.DiscordTeamIntegration{}).Where("id = ?", integration.ID).Updates(map[string]any{
			"status":              integration.Status,
			"bot_installed":       integration.BotInstalled,
			"bot_user_id":         integration.BotUserID,
			"discord_server_name": integration.DiscordServerName,
			"updated_at":          time.Now().UTC(),
		}).Error
	}
	teamConnected = hasIntegration && verifiedIntegration

	switch {
	case !userLinked:
		blockingStep = "link_account"
		blockingReason = "Link your Discord account to use Discord features."
	case !teamConnected:
		blockingStep = "connect_server"
		if integrationReason == "" {
			integrationReason = "Connect and authorize the Discord bot for this team server."
		}
		blockingReason = integrationReason
	}

	completeConnection := userLinked && teamConnected
	return map[string]any{
		"userLinked":         userLinked,
		"teamConnected":      teamConnected,
		"completeConnection": completeConnection,
		"blockingStep":       blockingStep,
		"blockingReason":     blockingReason,
	}, nil
}

func (h *Handler) DiscordLinkStart(c *gin.Context) {
	h.DiscordLinkURL(c)
}

func (h *Handler) DiscordLinkStatus(c *gin.Context) {
	teamID := c.GetString("team.id")
	userID := currentUserID(c)
	var link models.DiscordUserLink
	if err := h.DB.Where("team_id = ? AND user_id = ?", teamID, userID).First(&link).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			c.JSON(http.StatusOK, gin.H{"linked": false})
			return
		}
		respondError(c, http.StatusInternalServerError, "failed to load link status")
		return
	}
	c.JSON(http.StatusOK, gin.H{"linked": link.Status == models.DiscordLinkStatusLinked, "link": link})
}

func (h *Handler) DiscordIntegrationStatus(c *gin.Context) {
	teamID := c.GetString("team.id")
	userID := currentUserID(c)
	status, err := h.buildDiscordIntegrationStatus(c, teamID, userID)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to load integration status")
		return
	}
	c.JSON(http.StatusOK, status)
}

func (h *Handler) DiscordLinkDelete(c *gin.Context) {
	teamID := c.GetString("team.id")
	userID := currentUserID(c)
	if err := h.DB.Where("team_id = ? AND user_id = ?", teamID, userID).Delete(&models.DiscordUserLink{}).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to unlink account")
		return
	}
	h.createDiscordAuditLog(teamID, &userID, "link_delete", discordAuditStatusOK, "")
	c.Status(http.StatusNoContent)
}

func (h *Handler) DiscordConnectTeam(c *gin.Context) {
	teamID := c.GetString("team.id")
	userID := currentUserID(c)

	var req struct {
		DiscordServerID   string  `json:"discordServerId"`
		DiscordServerName *string `json:"discordServerName"`
	}
	_ = c.ShouldBindJSON(&req)
	req.DiscordServerID = strings.TrimSpace(req.DiscordServerID)

	var integration models.DiscordTeamIntegration
	if req.DiscordServerID != "" {
		now := time.Now().UTC()
		integration = models.DiscordTeamIntegration{
			TeamID:            teamID,
			DiscordServerID:   req.DiscordServerID,
			DiscordServerName: req.DiscordServerName,
			Status:            "incomplete",
			BotInstalled:      false,
			ConnectedBy:       userID,
			ConnectedAt:       &now,
		}
		if err := h.DB.Clauses(clause.OnConflict{
			Columns: []clause.Column{{Name: "team_id"}},
			DoUpdates: clause.Assignments(map[string]any{
				"discord_server_id":   integration.DiscordServerID,
				"discord_server_name": integration.DiscordServerName,
				"connected_by":        userID,
				"connected_at":        now,
				"updated_at":          now,
			}),
		}).Create(&integration).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "failed to save discord integration")
			return
		}
	} else if err := h.DB.Where("team_id = ?", teamID).First(&integration).Error; err != nil {
		respondError(c, http.StatusBadRequest, "discord server not connected")
		return
	}

	cfg := loadDiscordRuntimeConfig()
	ok, reason, botUser, guild := h.verifyDiscordIntegration(c.Request.Context(), cfg, &integration)
	now := time.Now().UTC()
	status := "incomplete"
	botInstalled := false
	if ok {
		status = "connected"
		botInstalled = true
	}
	updates := map[string]any{
		"status":        status,
		"bot_installed": botInstalled,
		"updated_at":    now,
	}
	if botUser != nil && strings.TrimSpace(botUser.ID) != "" {
		updates["bot_user_id"] = botUser.ID
	}
	if guild != nil && strings.TrimSpace(guild.Name) != "" {
		updates["discord_server_name"] = guild.Name
	}
	if cfg.ClientID != "" {
		updates["app_id"] = cfg.ClientID
	}
	if err := h.DB.Model(&models.DiscordTeamIntegration{}).Where("team_id = ?", teamID).Updates(updates).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to refresh server connection")
		return
	}

	var saved models.DiscordTeamIntegration
	_ = h.DB.Where("team_id = ?", teamID).First(&saved).Error
	if ok {
		h.createDiscordAuditLog(teamID, &userID, "server_connect_refresh", discordAuditStatusOK, "")
	} else {
		h.createDiscordAuditLog(teamID, &userID, "server_connect_refresh", discordAuditStatusErr, reason)
	}
	c.JSON(http.StatusOK, saved)
}
