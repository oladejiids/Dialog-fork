package handlers

import (
	"log/slog"
	"strings"
	"sync"

	"github.com/bwmarrin/discordgo"
)

type discordGatewayRuntime struct {
	handler     *Handler
	session     *discordgo.Session
	mu          sync.Mutex
	started     bool
	baseIntents discordgo.Intent
}

func newDiscordGatewayRuntime(handler *Handler, botToken string) (*discordGatewayRuntime, error) {
	session, err := discordgo.New("Bot " + strings.TrimSpace(botToken))
	if err != nil {
		return nil, err
	}
	baseIntents := discordgo.IntentsGuilds | discordgo.IntentsGuildMessages | discordgo.IntentsGuildMessageReactions
	session.Identify.Intents = baseIntents | discordgo.IntentsMessageContent
	runtime := &discordGatewayRuntime{handler: handler, session: session, baseIntents: baseIntents}
	session.AddHandler(runtime.onMessageCreate)
	return runtime, nil
}

func (r *discordGatewayRuntime) Start() error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.started {
		return nil
	}
	if err := r.session.Open(); err != nil {
		msg := strings.ToLower(strings.TrimSpace(err.Error()))
		if strings.Contains(msg, "4014") || strings.Contains(msg, "disallowed intent") {
			r.session.Identify.Intents = r.baseIntents
			retryErr := r.session.Open()
			if retryErr == nil {
				r.started = true
				slog.Warn("discord gateway connected without Message Content intent; enable it in Discord Developer Portal for full text sync")
				return nil
			}
			return retryErr
		}
		return err
	}
	r.started = true
	return nil
}

func (r *discordGatewayRuntime) Close() {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.started {
		return
	}
	_ = r.session.Close()
	r.started = false
}

func (h *Handler) startDiscordGatewayRuntime() {
	cfg := loadDiscordRuntimeConfig()
	if !cfg.GatewayEnabled {
		return
	}
	if !cfg.botConfigured() {
		return
	}
	runtime, err := newDiscordGatewayRuntime(h, cfg.BotToken)
	if err != nil {
		slog.Warn("discord gateway init failed", "error", err)
		return
	}
	if err := runtime.Start(); err != nil {
		slog.Warn("discord gateway start failed", "error", err)
		return
	}
	h.DiscordGateway = runtime
	slog.Info("discord gateway started")
}

// onMessageCreate is a minimal handler kept for time-converter integration.
// Additional bot features (e.g., time-token conversion) hook into this method.
func (r *discordGatewayRuntime) onMessageCreate(_ *discordgo.Session, evt *discordgo.MessageCreate) {
	if evt == nil || evt.Author == nil || evt.Author.Bot {
		return
	}
	content := strings.TrimSpace(evt.Content)
	_ = content
}
