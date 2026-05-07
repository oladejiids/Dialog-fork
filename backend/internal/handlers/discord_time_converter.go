package handlers

import (
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/bwmarrin/discordgo"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	discordTimeConverterDefaultTimezone  = "UTC"
	discordTimeConverterDefaultMaxMatch  = 3
	discordTimeConverterMaxMatchesUpper  = 10
	discordTimezoneSourceManualDiscordUI = "manual_discord_ui"
	discordTimezoneSourceManualCommand   = "manual_discord_command"
)

var (
	discordTimestampTokenPattern = regexp.MustCompile(`<t:-?\d{1,13}(?::[A-Za-z])?>`)
	discordTimeMentionPattern    = regexp.MustCompile(`(?i)\b(?:(today|tomorrow|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday|rday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\s+)?(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?\b`)
)

type discordParsedMeetingTime struct {
	Raw         string
	UnixSeconds int64
}

type discordResolvedTimezone struct {
	EffectiveTimezone string
	EffectiveSource   string
	ManualTimezone    *string
	InferredTimezone  *string
	DefaultTimezone   string
}

func normalizeIanaTimezone(value string) (string, error) {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return "", errors.New("timezone is required")
	}
	if _, err := time.LoadLocation(trimmed); err != nil {
		return "", errors.New("timezone must be a valid IANA timezone")
	}
	return trimmed, nil
}

func normalizeMaxMatches(value int) (int, error) {
	if value <= 0 {
		return 0, errors.New("maxMatches must be greater than 0")
	}
	if value > discordTimeConverterMaxMatchesUpper {
		return 0, fmt.Errorf("maxMatches must be at most %d", discordTimeConverterMaxMatchesUpper)
	}
	return value, nil
}

func (h *Handler) getDiscordTeamIntegrationByGuild(guildID string) (*models.DiscordTeamIntegration, error) {
	guildID = strings.TrimSpace(guildID)
	if guildID == "" {
		return nil, gorm.ErrRecordNotFound
	}
	var integration models.DiscordTeamIntegration
	if err := h.DB.Where("discord_server_id = ? AND status = ?", guildID, "connected").First(&integration).Error; err != nil {
		return nil, err
	}
	return &integration, nil
}

func (h *Handler) getDiscordTeamIntegrationByTeam(teamID string) (*models.DiscordTeamIntegration, error) {
	var integration models.DiscordTeamIntegration
	if err := h.DB.Where("team_id = ?", teamID).First(&integration).Error; err != nil {
		return nil, err
	}
	return &integration, nil
}

func (h *Handler) getOrCreateDiscordTimeConverterSetting(teamID string, discordServerID string, createdBy string) (*models.DiscordTimeConverterSetting, error) {
	teamID = strings.TrimSpace(teamID)
	discordServerID = strings.TrimSpace(discordServerID)
	if teamID == "" || discordServerID == "" {
		return nil, errors.New("team and discord server are required")
	}
	var setting models.DiscordTimeConverterSetting
	if err := h.DB.Where("team_id = ? AND discord_server_id = ?", teamID, discordServerID).First(&setting).Error; err == nil {
		return &setting, nil
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}

	if strings.TrimSpace(createdBy) == "" {
		createdBy = "system"
	}
	newSetting := models.DiscordTimeConverterSetting{
		TeamID:          teamID,
		DiscordServerID: discordServerID,
		Enabled:         true,
		DefaultTimezone: discordTimeConverterDefaultTimezone,
		MaxMatches:      discordTimeConverterDefaultMaxMatch,
		CreatedBy:       createdBy,
	}
	if err := h.DB.Clauses(clause.OnConflict{DoNothing: true}).Create(&newSetting).Error; err != nil {
		return nil, err
	}
	if err := h.DB.Where("team_id = ? AND discord_server_id = ?", teamID, discordServerID).First(&setting).Error; err != nil {
		return nil, err
	}
	return &setting, nil
}

func (h *Handler) getLatestDialogTimezoneForUser(teamID string, userID string) *string {
	teamID = strings.TrimSpace(teamID)
	userID = strings.TrimSpace(userID)
	if teamID == "" || userID == "" {
		return nil
	}
	var timezone string
	if err := h.DB.Model(&models.Session{}).
		Select("timezone").
		Where("team_id = ? AND user_id = ? AND timezone <> ''", teamID, userID).
		Order("last_active_at DESC").
		Limit(1).
		Scan(&timezone).Error; err != nil {
		return nil
	}
	timezone = strings.TrimSpace(timezone)
	if timezone == "" {
		return nil
	}
	if _, err := time.LoadLocation(timezone); err != nil {
		return nil
	}
	return &timezone
}

func (h *Handler) resolveDiscordTimezone(teamID string, discordServerID string, discordUserID string) (discordResolvedTimezone, error) {
	setting, err := h.getOrCreateDiscordTimeConverterSetting(teamID, discordServerID, "system")
	if err != nil {
		return discordResolvedTimezone{}, err
	}
	resolved := discordResolvedTimezone{
		DefaultTimezone: strings.TrimSpace(setting.DefaultTimezone),
	}

	discordUserID = strings.TrimSpace(discordUserID)
	if discordUserID != "" {
		var pref models.DiscordUserTimezonePreference
		if err := h.DB.Where("team_id = ? AND discord_server_id = ? AND discord_user_id = ?", teamID, discordServerID, discordUserID).First(&pref).Error; err == nil {
			if manualTimezone, tzErr := normalizeIanaTimezone(pref.Timezone); tzErr == nil {
				resolved.ManualTimezone = &manualTimezone
				resolved.EffectiveTimezone = manualTimezone
				resolved.EffectiveSource = models.DiscordTimezoneSourceManual
				return resolved, nil
			}
		}

		var link models.DiscordUserLink
		if err := h.DB.Where("team_id = ? AND discord_user_id = ? AND status = ?", teamID, discordUserID, models.DiscordLinkStatusLinked).First(&link).Error; err == nil {
			if inferred := h.getLatestDialogTimezoneForUser(teamID, link.UserID); inferred != nil {
				resolved.InferredTimezone = inferred
				resolved.EffectiveTimezone = *inferred
				resolved.EffectiveSource = models.DiscordTimezoneSourceDialogInferred
				return resolved, nil
			}
		}
	}

	if defaultTimezone, tzErr := normalizeIanaTimezone(setting.DefaultTimezone); tzErr == nil {
		resolved.DefaultTimezone = defaultTimezone
		resolved.EffectiveTimezone = defaultTimezone
		resolved.EffectiveSource = models.DiscordTimezoneSourceDefault
		return resolved, nil
	}

	resolved.DefaultTimezone = discordTimeConverterDefaultTimezone
	resolved.EffectiveTimezone = discordTimeConverterDefaultTimezone
	resolved.EffectiveSource = models.DiscordTimezoneSourceFallback
	return resolved, nil
}

func shouldSkipDiscordTimeConversion(content string) bool {
	return strings.TrimSpace(content) == "" || discordTimestampTokenPattern.MatchString(content)
}

func parseDayToken(dayToken string, now time.Time, hour int, minute int) (int, bool, bool) {
	trimmed := strings.ToLower(strings.TrimSpace(dayToken))
	if trimmed == "" {
		return 0, false, true
	}
	trimmed = strings.TrimSuffix(trimmed, ".")
	switch trimmed {
	case "today":
		return 0, true, true
	case "tomorrow":
		return 1, true, true
	}
	if len(trimmed) > 3 {
		trimmed = trimmed[:3]
	}

	weekdayMap := map[string]time.Weekday{
		"sun": time.Sunday,
		"mon": time.Monday,
		"tue": time.Tuesday,
		"wed": time.Wednesday,
		"thu": time.Thursday,
		"fri": time.Friday,
		"sat": time.Saturday,
	}
	targetWeekday, ok := weekdayMap[trimmed]
	if !ok {
		return 0, false, false
	}
	daysAhead := (int(targetWeekday) - int(now.Weekday()) + 7) % 7
	if daysAhead == 0 {
		if hour < now.Hour() || (hour == now.Hour() && minute <= now.Minute()) {
			daysAhead = 7
		}
	}
	return daysAhead, true, true
}

func parseDiscordTimeMentions(content string, loc *time.Location, now time.Time, maxMatches int) []discordParsedMeetingTime {
	content = strings.TrimSpace(content)
	if content == "" || loc == nil || maxMatches <= 0 {
		return []discordParsedMeetingTime{}
	}
	nowInLoc := now.In(loc)
	segments := discordTimeMentionPattern.FindAllStringSubmatchIndex(content, -1)
	results := make([]discordParsedMeetingTime, 0, min(len(segments), maxMatches))

	extract := func(segment []int, capture int) string {
		start := segment[capture*2]
		end := segment[capture*2+1]
		if start < 0 || end < 0 {
			return ""
		}
		return content[start:end]
	}

	for _, segment := range segments {
		if len(results) >= maxMatches {
			break
		}
		raw := strings.TrimSpace(extract(segment, 0))
		dayToken := extract(segment, 1)
		hourText := extract(segment, 2)
		minuteText := extract(segment, 3)
		meridiem := strings.ToLower(strings.TrimSpace(extract(segment, 4)))
		if hourText == "" {
			continue
		}

		hour, err := strconv.Atoi(hourText)
		if err != nil {
			continue
		}
		minute := 0
		hasMinute := minuteText != ""
		if hasMinute {
			minute, err = strconv.Atoi(minuteText)
			if err != nil || minute < 0 || minute > 59 {
				continue
			}
		}

		hasMeridiem := meridiem == "am" || meridiem == "pm"
		if !hasMeridiem && !hasMinute {
			continue
		}
		if hasMeridiem {
			if hour < 1 || hour > 12 {
				continue
			}
			if meridiem == "am" {
				if hour == 12 {
					hour = 0
				}
			} else {
				if hour != 12 {
					hour += 12
				}
			}
		} else if hour < 0 || hour > 23 {
			continue
		}

		dayShift, explicitDay, ok := parseDayToken(dayToken, nowInLoc, hour, minute)
		if !ok {
			continue
		}
		target := time.Date(nowInLoc.Year(), nowInLoc.Month(), nowInLoc.Day(), hour, minute, 0, 0, loc)
		if explicitDay {
			target = target.AddDate(0, 0, dayShift)
		} else if !target.After(nowInLoc.Add(-1 * time.Minute)) {
			target = target.AddDate(0, 0, 1)
		}

		results = append(results, discordParsedMeetingTime{
			Raw:         raw,
			UnixSeconds: target.Unix(),
		})
	}

	return results
}

func buildDiscordTimeConverterReply(times []discordParsedMeetingTime) string {
	if len(times) == 0 {
		return ""
	}
	lines := make([]string, 0, len(times)+1)
	lines = append(lines, "Time conversion:")
	for _, item := range times {
		lines = append(lines, fmt.Sprintf("• `%s` -> <t:%d:f> (<t:%d:R>)", item.Raw, item.UnixSeconds, item.UnixSeconds))
	}
	return strings.Join(lines, "\n")
}

func (h *Handler) upsertDiscordUserTimezonePreference(teamID string, discordServerID string, discordUserID string, timezone string, source string, updatedBy *string) error {
	entry := models.DiscordUserTimezonePreference{
		TeamID:          teamID,
		DiscordServerID: discordServerID,
		DiscordUserID:   discordUserID,
		Timezone:        timezone,
		Source:          source,
		UpdatedBy:       updatedBy,
	}
	now := time.Now().UTC()
	return h.DB.Clauses(clause.OnConflict{
		Columns: []clause.Column{
			{Name: "team_id"},
			{Name: "discord_server_id"},
			{Name: "discord_user_id"},
		},
		DoUpdates: clause.Assignments(map[string]any{
			"timezone":   timezone,
			"source":     source,
			"updated_by": updatedBy,
			"updated_at": now,
		}),
	}).Create(&entry).Error
}

func (h *Handler) DiscordTimeConverterGetSettings(c *gin.Context) {
	teamID := c.GetString("team.id")
	userID := currentUserID(c)
	integration, err := h.getDiscordTeamIntegrationByTeam(teamID)
	if err != nil {
		respondError(c, http.StatusBadRequest, "discord server not connected")
		return
	}
	setting, err := h.getOrCreateDiscordTimeConverterSetting(teamID, integration.DiscordServerID, userID)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to load converter settings")
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"enabled":         setting.Enabled,
		"defaultTimezone": setting.DefaultTimezone,
		"maxMatches":      setting.MaxMatches,
		"discordServerId": integration.DiscordServerID,
	})
}

func (h *Handler) DiscordTimeConverterPatchSettings(c *gin.Context) {
	teamID := c.GetString("team.id")
	userID := currentUserID(c)
	integration, err := h.getDiscordTeamIntegrationByTeam(teamID)
	if err != nil {
		respondError(c, http.StatusBadRequest, "discord server not connected")
		return
	}
	setting, err := h.getOrCreateDiscordTimeConverterSetting(teamID, integration.DiscordServerID, userID)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to load converter settings")
		return
	}

	var req struct {
		Enabled         *bool   `json:"enabled"`
		DefaultTimezone *string `json:"defaultTimezone"`
		MaxMatches      *int    `json:"maxMatches"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	updates := map[string]any{}
	if req.Enabled != nil {
		updates["enabled"] = *req.Enabled
	}
	if req.DefaultTimezone != nil {
		timezone, tzErr := normalizeIanaTimezone(*req.DefaultTimezone)
		if tzErr != nil {
			respondError(c, http.StatusBadRequest, tzErr.Error())
			return
		}
		updates["default_timezone"] = timezone
	}
	if req.MaxMatches != nil {
		maxMatches, maxErr := normalizeMaxMatches(*req.MaxMatches)
		if maxErr != nil {
			respondError(c, http.StatusBadRequest, maxErr.Error())
			return
		}
		updates["max_matches"] = maxMatches
	}
	if len(updates) == 0 {
		c.Status(http.StatusNoContent)
		return
	}

	updates["updated_at"] = time.Now().UTC()
	if err := h.DB.Model(&models.DiscordTimeConverterSetting{}).
		Where("id = ? AND team_id = ?", setting.ID, teamID).
		Updates(updates).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to update converter settings")
		return
	}
	h.createDiscordAuditLog(teamID, &userID, "time_converter_settings_update", discordAuditStatusOK, "")
	h.DiscordTimeConverterGetSettings(c)
}

func (h *Handler) DiscordTimeConverterGetMe(c *gin.Context) {
	teamID := c.GetString("team.id")
	userID := currentUserID(c)
	integration, err := h.getDiscordTeamIntegrationByTeam(teamID)
	if err != nil {
		respondError(c, http.StatusBadRequest, "discord server not connected")
		return
	}

	setting, err := h.getOrCreateDiscordTimeConverterSetting(teamID, integration.DiscordServerID, userID)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to load converter settings")
		return
	}

	resolved := discordResolvedTimezone{
		DefaultTimezone: setting.DefaultTimezone,
	}
	if defaultTz, tzErr := normalizeIanaTimezone(setting.DefaultTimezone); tzErr == nil {
		resolved.DefaultTimezone = defaultTz
		resolved.EffectiveTimezone = defaultTz
		resolved.EffectiveSource = models.DiscordTimezoneSourceDefault
	} else {
		resolved.DefaultTimezone = discordTimeConverterDefaultTimezone
		resolved.EffectiveTimezone = discordTimeConverterDefaultTimezone
		resolved.EffectiveSource = models.DiscordTimezoneSourceFallback
	}

	var link models.DiscordUserLink
	if err := h.DB.Where("team_id = ? AND user_id = ? AND status = ?", teamID, userID, models.DiscordLinkStatusLinked).First(&link).Error; err != nil {
		c.JSON(http.StatusOK, gin.H{
			"linked":            false,
			"defaultTimezone":   resolved.DefaultTimezone,
			"effectiveTimezone": resolved.EffectiveTimezone,
			"effectiveSource":   resolved.EffectiveSource,
		})
		return
	}

	resolved, err = h.resolveDiscordTimezone(teamID, integration.DiscordServerID, strings.TrimSpace(ptrValue(link.DiscordUserID)))
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to resolve effective timezone")
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"linked":            true,
		"discordUserId":     strings.TrimSpace(ptrValue(link.DiscordUserID)),
		"defaultTimezone":   resolved.DefaultTimezone,
		"manualTimezone":    ptrValue(resolved.ManualTimezone),
		"inferredTimezone":  ptrValue(resolved.InferredTimezone),
		"effectiveTimezone": resolved.EffectiveTimezone,
		"effectiveSource":   resolved.EffectiveSource,
	})
}

func (h *Handler) DiscordTimeConverterPatchMe(c *gin.Context) {
	teamID := c.GetString("team.id")
	userID := currentUserID(c)
	integration, err := h.getDiscordTeamIntegrationByTeam(teamID)
	if err != nil {
		respondError(c, http.StatusBadRequest, "discord server not connected")
		return
	}

	var link models.DiscordUserLink
	if err := h.DB.Where("team_id = ? AND user_id = ? AND status = ?", teamID, userID, models.DiscordLinkStatusLinked).First(&link).Error; err != nil {
		respondError(c, http.StatusBadRequest, "discord account is not linked")
		return
	}

	var req struct {
		Timezone string `json:"timezone"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	timezone, tzErr := normalizeIanaTimezone(req.Timezone)
	if tzErr != nil {
		respondError(c, http.StatusBadRequest, tzErr.Error())
		return
	}
	discordUserID := strings.TrimSpace(ptrValue(link.DiscordUserID))
	if discordUserID == "" {
		respondError(c, http.StatusBadRequest, "discord account is not linked")
		return
	}
	if err := h.upsertDiscordUserTimezonePreference(teamID, integration.DiscordServerID, discordUserID, timezone, discordTimezoneSourceManualDiscordUI, &userID); err != nil {
		respondError(c, http.StatusInternalServerError, "failed to save timezone override")
		return
	}
	h.createDiscordAuditLog(teamID, &userID, "time_converter_timezone_set", discordAuditStatusOK, timezone)
	h.DiscordTimeConverterGetMe(c)
}

func (h *Handler) DiscordTimeConverterDeleteMe(c *gin.Context) {
	teamID := c.GetString("team.id")
	userID := currentUserID(c)
	integration, err := h.getDiscordTeamIntegrationByTeam(teamID)
	if err != nil {
		respondError(c, http.StatusBadRequest, "discord server not connected")
		return
	}

	var link models.DiscordUserLink
	if err := h.DB.Where("team_id = ? AND user_id = ? AND status = ?", teamID, userID, models.DiscordLinkStatusLinked).First(&link).Error; err != nil {
		c.Status(http.StatusNoContent)
		return
	}
	discordUserID := strings.TrimSpace(ptrValue(link.DiscordUserID))
	if discordUserID == "" {
		c.Status(http.StatusNoContent)
		return
	}
	if err := h.DB.Where("team_id = ? AND discord_server_id = ? AND discord_user_id = ?", teamID, integration.DiscordServerID, discordUserID).Delete(&models.DiscordUserTimezonePreference{}).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to clear timezone override")
		return
	}
	h.createDiscordAuditLog(teamID, &userID, "time_converter_timezone_clear", discordAuditStatusOK, "")
	c.Status(http.StatusNoContent)
}

func ptrValue(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}

func discordTimeConverterCommand() *discordgo.ApplicationCommand {
	return &discordgo.ApplicationCommand{
		Name:        "tz",
		Description: "Timezone helper for meeting times",
		Options: []*discordgo.ApplicationCommandOption{
			{
				Type:        discordgo.ApplicationCommandOptionSubCommand,
				Name:        "set",
				Description: "Set your timezone",
				Options: []*discordgo.ApplicationCommandOption{
					{
						Type:        discordgo.ApplicationCommandOptionString,
						Name:        "timezone",
						Description: "IANA timezone (example: Africa/Nairobi)",
						Required:    true,
					},
				},
			},
			{
				Type:        discordgo.ApplicationCommandOptionSubCommand,
				Name:        "show",
				Description: "Show your effective timezone",
			},
			{
				Type:        discordgo.ApplicationCommandOptionSubCommand,
				Name:        "clear",
				Description: "Clear your manual timezone override",
			},
			{
				Type:        discordgo.ApplicationCommandOptionSubCommandGroup,
				Name:        "server",
				Description: "Server timezone defaults",
				Options: []*discordgo.ApplicationCommandOption{
					{
						Type:        discordgo.ApplicationCommandOptionSubCommand,
						Name:        "set",
						Description: "Set server default timezone",
						Options: []*discordgo.ApplicationCommandOption{
							{
								Type:        discordgo.ApplicationCommandOptionString,
								Name:        "timezone",
								Description: "IANA timezone (example: UTC)",
								Required:    true,
							},
						},
					},
					{
						Type:        discordgo.ApplicationCommandOptionSubCommand,
						Name:        "show",
						Description: "Show server default timezone",
					},
				},
			},
		},
	}
}

func (r *discordGatewayRuntime) registerTimeConverterCommands() error {
	cfg := loadDiscordRuntimeConfig()
	appID := strings.TrimSpace(cfg.ClientID)
	if appID == "" && r.session != nil && r.session.State != nil && r.session.State.User != nil {
		appID = strings.TrimSpace(r.session.State.User.ID)
	}
	if appID == "" {
		return errors.New("discord application id is required for slash commands")
	}

	desired := discordTimeConverterCommand()
	existingCommands, err := r.session.ApplicationCommands(appID, "")
	if err != nil {
		return err
	}
	var existing *discordgo.ApplicationCommand
	for _, item := range existingCommands {
		if strings.EqualFold(strings.TrimSpace(item.Name), desired.Name) {
			existing = item
			break
		}
	}
	if existing == nil {
		_, err = r.session.ApplicationCommandCreate(appID, "", desired)
		return err
	}
	_, err = r.session.ApplicationCommandEdit(appID, "", existing.ID, desired)
	return err
}

func discordInteractionUserID(evt *discordgo.InteractionCreate) string {
	if evt == nil {
		return ""
	}
	if evt.Member != nil && evt.Member.User != nil {
		return strings.TrimSpace(evt.Member.User.ID)
	}
	if evt.User != nil {
		return strings.TrimSpace(evt.User.ID)
	}
	return ""
}

func discordInteractionRespondEphemeral(session *discordgo.Session, evt *discordgo.InteractionCreate, content string) {
	if session == nil || evt == nil || evt.Interaction == nil {
		return
	}
	if strings.TrimSpace(content) == "" {
		content = "Done."
	}
	if err := session.InteractionRespond(evt.Interaction, &discordgo.InteractionResponse{
		Type: discordgo.InteractionResponseChannelMessageWithSource,
		Data: &discordgo.InteractionResponseData{
			Content: content,
			Flags:   discordgo.MessageFlagsEphemeral,
		},
	}); err != nil {
		slog.Warn("discord interaction response failed", "error", err)
	}
}

func interactionSubcommand(data discordgo.ApplicationCommandInteractionData) (string, []*discordgo.ApplicationCommandInteractionDataOption) {
	if len(data.Options) == 0 {
		return "", nil
	}
	first := data.Options[0]
	if first.Type == discordgo.ApplicationCommandOptionSubCommand {
		return strings.TrimSpace(strings.ToLower(first.Name)), first.Options
	}
	if first.Type == discordgo.ApplicationCommandOptionSubCommandGroup && strings.EqualFold(strings.TrimSpace(first.Name), "server") {
		if len(first.Options) == 0 {
			return "", nil
		}
		second := first.Options[0]
		if second.Type == discordgo.ApplicationCommandOptionSubCommand {
			return "server_" + strings.TrimSpace(strings.ToLower(second.Name)), second.Options
		}
	}
	return "", nil
}

func optionString(options []*discordgo.ApplicationCommandInteractionDataOption, name string) string {
	name = strings.TrimSpace(strings.ToLower(name))
	for _, option := range options {
		if strings.EqualFold(strings.TrimSpace(option.Name), name) {
			return strings.TrimSpace(option.StringValue())
		}
	}
	return ""
}

func (r *discordGatewayRuntime) onInteractionCreate(session *discordgo.Session, evt *discordgo.InteractionCreate) {
	if evt == nil || evt.Type != discordgo.InteractionApplicationCommand {
		return
	}
	data := evt.ApplicationCommandData()
	if !strings.EqualFold(strings.TrimSpace(data.Name), "tz") {
		return
	}
	guildID := strings.TrimSpace(evt.GuildID)
	if guildID == "" {
		discordInteractionRespondEphemeral(session, evt, "This command is available in Discord servers only.")
		return
	}

	integration, err := r.handler.getDiscordTeamIntegrationByGuild(guildID)
	if err != nil {
		discordInteractionRespondEphemeral(session, evt, "Time converter is not configured for this server yet.")
		return
	}
	setting, settingErr := r.handler.getOrCreateDiscordTimeConverterSetting(integration.TeamID, integration.DiscordServerID, "system")
	if settingErr != nil {
		discordInteractionRespondEphemeral(session, evt, "Failed to load converter settings.")
		return
	}

	subcommand, options := interactionSubcommand(data)
	if subcommand == "" {
		discordInteractionRespondEphemeral(session, evt, "Unknown subcommand. Use /tz set, /tz show, /tz clear, /tz server set, or /tz server show.")
		return
	}

	discordUserID := discordInteractionUserID(evt)
	switch subcommand {
	case "set":
		timezone := optionString(options, "timezone")
		normalizedTimezone, tzErr := normalizeIanaTimezone(timezone)
		if tzErr != nil {
			discordInteractionRespondEphemeral(session, evt, tzErr.Error())
			return
		}
		if discordUserID == "" {
			discordInteractionRespondEphemeral(session, evt, "Unable to resolve your Discord user ID.")
			return
		}
		if err := r.handler.upsertDiscordUserTimezonePreference(integration.TeamID, integration.DiscordServerID, discordUserID, normalizedTimezone, discordTimezoneSourceManualCommand, nil); err != nil {
			discordInteractionRespondEphemeral(session, evt, "Failed to save your timezone preference.")
			return
		}
		discordInteractionRespondEphemeral(session, evt, fmt.Sprintf("Saved your timezone as `%s`.", normalizedTimezone))
	case "show":
		if discordUserID == "" {
			discordInteractionRespondEphemeral(session, evt, "Unable to resolve your Discord user ID.")
			return
		}
		resolved, resolveErr := r.handler.resolveDiscordTimezone(integration.TeamID, integration.DiscordServerID, discordUserID)
		if resolveErr != nil {
			discordInteractionRespondEphemeral(session, evt, "Failed to resolve your timezone.")
			return
		}
		discordInteractionRespondEphemeral(session, evt, fmt.Sprintf("Effective timezone: `%s` (source: `%s`).", resolved.EffectiveTimezone, resolved.EffectiveSource))
	case "clear":
		if discordUserID == "" {
			discordInteractionRespondEphemeral(session, evt, "Unable to resolve your Discord user ID.")
			return
		}
		if err := r.handler.DB.Where("team_id = ? AND discord_server_id = ? AND discord_user_id = ?", integration.TeamID, integration.DiscordServerID, discordUserID).Delete(&models.DiscordUserTimezonePreference{}).Error; err != nil {
			discordInteractionRespondEphemeral(session, evt, "Failed to clear your timezone override.")
			return
		}
		discordInteractionRespondEphemeral(session, evt, "Cleared your manual timezone override.")
	case "server_set":
		if evt.Member == nil || (evt.Member.Permissions&discordgo.PermissionManageGuild) == 0 {
			discordInteractionRespondEphemeral(session, evt, "You need Manage Server permission to change the server default timezone.")
			return
		}
		timezone := optionString(options, "timezone")
		normalizedTimezone, tzErr := normalizeIanaTimezone(timezone)
		if tzErr != nil {
			discordInteractionRespondEphemeral(session, evt, tzErr.Error())
			return
		}
		if err := r.handler.DB.Model(&models.DiscordTimeConverterSetting{}).
			Where("id = ?", setting.ID).
			Updates(map[string]any{"default_timezone": normalizedTimezone, "updated_at": time.Now().UTC()}).Error; err != nil {
			discordInteractionRespondEphemeral(session, evt, "Failed to update server default timezone.")
			return
		}
		discordInteractionRespondEphemeral(session, evt, fmt.Sprintf("Server default timezone set to `%s`.", normalizedTimezone))
	case "server_show":
		discordInteractionRespondEphemeral(session, evt, fmt.Sprintf("Server default timezone is `%s` (converter %s).", setting.DefaultTimezone, map[bool]string{true: "enabled", false: "disabled"}[setting.Enabled]))
	default:
		discordInteractionRespondEphemeral(session, evt, "Unknown subcommand.")
	}
}

func (r *discordGatewayRuntime) handleTimeConverterMessage(evt *discordgo.MessageCreate, content string) {
	if r == nil || r.handler == nil || r.session == nil || evt == nil || evt.Message == nil || evt.Author == nil {
		return
	}
	if strings.TrimSpace(evt.GuildID) == "" {
		return
	}
	if evt.Author.Bot || strings.TrimSpace(evt.WebhookID) != "" {
		return
	}
	content = strings.TrimSpace(content)
	if shouldSkipDiscordTimeConversion(content) {
		return
	}
	if content == "" {
		slog.Warn("discord time converter skipped: message content unavailable; enable Message Content intent in Discord Developer Portal", "guildId", evt.GuildID, "channelId", evt.ChannelID, "messageId", evt.ID)
		return
	}

	integration, err := r.handler.getDiscordTeamIntegrationByGuild(evt.GuildID)
	if err != nil {
		return
	}
	setting, err := r.handler.getOrCreateDiscordTimeConverterSetting(integration.TeamID, integration.DiscordServerID, "system")
	if err != nil {
		slog.Warn("discord time converter settings load failed", "teamId", integration.TeamID, "guildId", evt.GuildID, "error", err)
		return
	}
	if !setting.Enabled {
		return
	}

	resolved, err := r.handler.resolveDiscordTimezone(integration.TeamID, integration.DiscordServerID, evt.Author.ID)
	if err != nil {
		slog.Warn("discord time converter timezone resolution failed", "teamId", integration.TeamID, "guildId", evt.GuildID, "discordUserId", evt.Author.ID, "error", err)
		return
	}
	location, locErr := time.LoadLocation(resolved.EffectiveTimezone)
	if locErr != nil {
		slog.Warn("discord time converter invalid resolved timezone", "timezone", resolved.EffectiveTimezone, "error", locErr)
		return
	}

	maxMatches := setting.MaxMatches
	if maxMatches <= 0 {
		maxMatches = discordTimeConverterDefaultMaxMatch
	}
	if maxMatches > discordTimeConverterMaxMatchesUpper {
		maxMatches = discordTimeConverterMaxMatchesUpper
	}
	parsedTimes := parseDiscordTimeMentions(content, location, time.Now().UTC(), maxMatches)
	if len(parsedTimes) == 0 {
		return
	}

	eventKey := "time-converter:message:" + strings.TrimSpace(evt.ID)
	isNew, receiptErr := r.handler.registerDiscordEventReceipt(integration.TeamID, eventKey, "time_converter.reply", 0)
	if receiptErr != nil {
		slog.Warn("discord time converter receipt registration failed", "teamId", integration.TeamID, "messageId", evt.ID, "error", receiptErr)
		return
	}
	if !isNew {
		return
	}

	reply := buildDiscordTimeConverterReply(parsedTimes)
	if reply == "" {
		return
	}
	failIfNotExists := false
	_, sendErr := r.session.ChannelMessageSendReply(
		strings.TrimSpace(evt.ChannelID),
		reply,
		&discordgo.MessageReference{
			MessageID:       strings.TrimSpace(evt.ID),
			ChannelID:       strings.TrimSpace(evt.ChannelID),
			GuildID:         strings.TrimSpace(evt.GuildID),
			FailIfNotExists: &failIfNotExists,
		},
	)
	if sendErr != nil {
		_ = r.handler.DB.Where("team_id = ? AND event_key = ?", integration.TeamID, eventKey).Delete(&models.DiscordGatewayEventReceipt{}).Error
		slog.Warn("discord time converter reply failed", "teamId", integration.TeamID, "guildId", evt.GuildID, "channelId", evt.ChannelID, "messageId", evt.ID, "error", sendErr)
		return
	}

	slog.Info("discord time converter reply sent",
		"teamId", integration.TeamID,
		"guildId", evt.GuildID,
		"channelId", evt.ChannelID,
		"messageId", evt.ID,
		"matches", len(parsedTimes),
		"timezoneSource", resolved.EffectiveSource,
		"timezone", resolved.EffectiveTimezone,
	)
}
