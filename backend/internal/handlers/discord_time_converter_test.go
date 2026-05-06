package handlers

import (
	"testing"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func newTimeConverterTestHandler(t *testing.T) *Handler {
	t.Helper()
	db, err := gorm.Open(sqlite.Open("file::memory:?cache=shared"), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := db.AutoMigrate(
		&models.DiscordTimeConverterSetting{},
		&models.DiscordUserTimezonePreference{},
		&models.DiscordUserLink{},
		&models.Session{},
	); err != nil {
		t.Fatalf("automigrate: %v", err)
	}
	return &Handler{DB: db}
}

func TestParseDiscordTimeMentionsBasic(t *testing.T) {
	loc, err := time.LoadLocation("Africa/Nairobi")
	if err != nil {
		t.Fatalf("load location: %v", err)
	}
	now := time.Date(2026, 4, 21, 8, 0, 0, 0, time.UTC)
	parsed := parseDiscordTimeMentions("Let's meet tomorrow 9pm and 21:30", loc, now, 3)
	if len(parsed) != 2 {
		t.Fatalf("expected 2 parsed times, got %d", len(parsed))
	}
	if parsed[0].Raw != "tomorrow 9pm" {
		t.Fatalf("unexpected first raw time: %q", parsed[0].Raw)
	}
	if parsed[1].Raw != "21:30" {
		t.Fatalf("unexpected second raw time: %q", parsed[1].Raw)
	}
}

func TestParseDiscordTimeMentionsSkipsDiscordTimestampToken(t *testing.T) {
	content := "Meeting is <t:1760000000:f> already converted"
	if !shouldSkipDiscordTimeConversion(content) {
		t.Fatalf("expected conversion skip for existing discord timestamp token")
	}
}

func TestResolveDiscordTimezonePrecedence(t *testing.T) {
	h := newTimeConverterTestHandler(t)
	teamID := "00000000-0000-0000-0000-000000000101"
	serverID := "guild-1"
	discordUserID := "discord-user-1"
	dialogUserID := "00000000-0000-0000-0000-000000000102"

	// Seed default setting.
	if _, err := h.getOrCreateDiscordTimeConverterSetting(teamID, serverID, "system"); err != nil {
		t.Fatalf("seed setting: %v", err)
	}

	// 1) Default source when no manual or inferred values are available.
	resolved, err := h.resolveDiscordTimezone(teamID, serverID, discordUserID)
	if err != nil {
		t.Fatalf("resolve default timezone: %v", err)
	}
	if resolved.EffectiveSource != models.DiscordTimezoneSourceDefault || resolved.EffectiveTimezone != "UTC" {
		t.Fatalf("expected default UTC source, got source=%s tz=%s", resolved.EffectiveSource, resolved.EffectiveTimezone)
	}

	// 2) Inferred source from linked Dialog user session timezone.
	discordID := discordUserID
	link := models.DiscordUserLink{
		TeamID:        teamID,
		UserID:        dialogUserID,
		DiscordUserID: &discordID,
		Status:        models.DiscordLinkStatusLinked,
	}
	if err := h.DB.Create(&link).Error; err != nil {
		t.Fatalf("seed discord user link: %v", err)
	}
	session := models.Session{
		UserID:        dialogUserID,
		TeamID:        teamID,
		StartTime:     time.Now().UTC().Add(-2 * time.Hour),
		LastActiveAt:  time.Now().UTC().Add(-1 * time.Minute),
		Status:        models.SessionStatusEnded,
		SessionNumber: 1,
		LocalDate:     "2026-04-21",
		Timezone:      "America/New_York",
	}
	if err := h.DB.Create(&session).Error; err != nil {
		t.Fatalf("seed session: %v", err)
	}
	resolved, err = h.resolveDiscordTimezone(teamID, serverID, discordUserID)
	if err != nil {
		t.Fatalf("resolve inferred timezone: %v", err)
	}
	if resolved.EffectiveSource != models.DiscordTimezoneSourceDialogInferred || resolved.EffectiveTimezone != "America/New_York" {
		t.Fatalf("expected inferred America/New_York, got source=%s tz=%s", resolved.EffectiveSource, resolved.EffectiveTimezone)
	}

	// 3) Manual preference wins over inferred.
	if err := h.upsertDiscordUserTimezonePreference(teamID, serverID, discordUserID, "Asia/Tokyo", models.DiscordTimezoneSourceManual, nil); err != nil {
		t.Fatalf("seed manual preference: %v", err)
	}
	resolved, err = h.resolveDiscordTimezone(teamID, serverID, discordUserID)
	if err != nil {
		t.Fatalf("resolve manual timezone: %v", err)
	}
	if resolved.EffectiveSource != models.DiscordTimezoneSourceManual || resolved.EffectiveTimezone != "Asia/Tokyo" {
		t.Fatalf("expected manual Asia/Tokyo, got source=%s tz=%s", resolved.EffectiveSource, resolved.EffectiveTimezone)
	}
}

func TestResolveDiscordTimezoneFallbackOnInvalidDefault(t *testing.T) {
	h := newTimeConverterTestHandler(t)
	teamID := "00000000-0000-0000-0000-000000000111"
	serverID := "guild-2"
	if _, err := h.getOrCreateDiscordTimeConverterSetting(teamID, serverID, "system"); err != nil {
		t.Fatalf("seed setting: %v", err)
	}
	if err := h.DB.Model(&models.DiscordTimeConverterSetting{}).
		Where("team_id = ? AND discord_server_id = ?", teamID, serverID).
		Update("default_timezone", "Not/A_Real_Timezone").Error; err != nil {
		t.Fatalf("update invalid default timezone: %v", err)
	}
	resolved, err := h.resolveDiscordTimezone(teamID, serverID, "discord-user-fallback")
	if err != nil {
		t.Fatalf("resolve fallback timezone: %v", err)
	}
	if resolved.EffectiveSource != models.DiscordTimezoneSourceFallback || resolved.EffectiveTimezone != "UTC" {
		t.Fatalf("expected fallback UTC, got source=%s tz=%s", resolved.EffectiveSource, resolved.EffectiveTimezone)
	}
}
