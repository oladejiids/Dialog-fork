package plogger

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"log/slog"

	isatty "github.com/mattn/go-isatty"
)

type PrettyHandler struct {
	mu         sync.Mutex
	w          io.Writer
	file       io.Writer
	level      slog.Level
	useColors  bool
	timeFormat string
	compact    bool
	attrs      []slog.Attr
	groups     []string
}

type Options struct {
	Level      slog.Level
	TimeFormat string
	Compact    bool // If true, use single-line format
}

func New(w io.Writer, opts *Options) *slog.Logger {
	if opts == nil {
		opts = &Options{Level: slog.LevelInfo, TimeFormat: "15:04:05"}
	}
	h := &PrettyHandler{
		w:          w,
		level:      opts.Level,
		useColors:  isTerminal(w),
		timeFormat: opts.TimeFormat,
		compact:    opts.Compact,
	}

	// Create log file
	timestamp := time.Now().Format("2006-01-02_15-04-05")
	logDir := "./logs"
	os.MkdirAll(logDir, 0755)
	logFile := filepath.Join(logDir, timestamp+".log")
	file, err := os.OpenFile(logFile, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0666)
	if err == nil {
		h.file = file
	}

	return slog.New(h)
}

func isTerminal(w io.Writer) bool {
	if f, ok := w.(*os.File); ok {
		fd := uintptr(f.Fd())
		return isatty.IsTerminal(fd) || isatty.IsCygwinTerminal(fd)
	}
	return false
}

func (h *PrettyHandler) Enabled(_ context.Context, lvl slog.Level) bool {
	return lvl >= h.level
}

func (h *PrettyHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	nh := &PrettyHandler{
		w:          h.w,
		file:       h.file,
		level:      h.level,
		useColors:  h.useColors,
		timeFormat: h.timeFormat,
		compact:    h.compact,
	}
	nh.attrs = append(append([]slog.Attr{}, h.attrs...), attrs...)
	nh.groups = append([]string{}, h.groups...)
	return nh
}

func (h *PrettyHandler) WithGroup(name string) slog.Handler {
	nh := &PrettyHandler{
		w:          h.w,
		file:       h.file,
		level:      h.level,
		useColors:  h.useColors,
		timeFormat: h.timeFormat,
		compact:    h.compact,
	}
	nh.attrs = append([]slog.Attr{}, h.attrs...)
	nh.groups = append(append([]string{}, h.groups...), name)
	return nh
}

func (h *PrettyHandler) Handle(_ context.Context, r slog.Record) error {
	h.mu.Lock()
	defer h.mu.Unlock()

	// Write to console with colors
	consoleBuf := h.formatRecord(r, h.useColors)
	_, err := h.w.Write(consoleBuf)
	if err != nil {
		return err
	}

	// Write to file without colors if file exists
	if h.file != nil {
		fileBuf := h.formatRecord(r, false)
		_, err = h.file.Write(fileBuf)
		return err
	}

	return nil
}

func (h *PrettyHandler) formatRecord(r slog.Record, useColors bool) []byte {
	var buf bytes.Buffer

	// Timestamp
	ts := r.Time
	if ts.IsZero() {
		ts = time.Now()
	}
	tsStr := ts.Format(h.timeFormat)

	// Level with color
	lvlStr := strings.ToUpper(r.Level.String())
	lvlFmt := colorizeLevel(lvlStr, useColors, r.Level)

	// Module from source
	mod := deriveModule(r)
	modFmt := mod
	if useColors {
		modFmt = colorize(mod, 36) // cyan
	}

	// Message
	msg := r.Message

	// Compact format: single line
	if h.compact {
		// Build attributes inline
		var attrs []string
		collectAttrs := func(as []slog.Attr) {
			for _, a := range as {
				attrs = append(attrs, fmt.Sprintf("%s=%v", a.Key, a.Value.Any()))
			}
		}
		if len(h.attrs) > 0 {
			collectAttrs(h.attrs)
		}
		if r.NumAttrs() > 0 {
			r.Attrs(func(a slog.Attr) bool {
				collectAttrs([]slog.Attr{a})
				return true
			})
		}

		// Single line: timestamp level module message [attrs]
		if len(attrs) > 0 {
			fmt.Fprintf(&buf, "%s %s %-12s %s [%s]\n", tsStr, lvlFmt, modFmt, msg, strings.Join(attrs, " "))
		} else {
			fmt.Fprintf(&buf, "%s %s %-12s %s\n", tsStr, lvlFmt, modFmt, msg)
		}
		return buf.Bytes()
	}

	// Multi-line format (original pretty format)
	// Header line
	fmt.Fprintf(&buf, "%s %s %-12s %s\n", tsStr, lvlFmt, modFmt, msg)

	// Attributes (pre-bound + record attrs)
	writeAttrs := func(as []slog.Attr) {
		for _, a := range as {
			k := a.Key
			v := fmt.Sprintf("%v", a.Value.Any())
			if useColors {
				k = colorize(k, 90)
				v = colorize(v, 37)
			}
			fmt.Fprintf(&buf, "  • %s=%s\n", k, v)
		}
	}
	if len(h.attrs) > 0 {
		writeAttrs(h.attrs)
	}
	if r.NumAttrs() > 0 {
		r.Attrs(func(a slog.Attr) bool {
			writeAttrs([]slog.Attr{a})
			return true
		})
	}

	return buf.Bytes()
}

func deriveModule(r slog.Record) string {
	// Prefer function name; fallback to file
	// Best-effort: try to infer module from call stack using panic stack hack via fmt and file path
	// This is a heuristic to get something like internal/db or internal/router
	// When not available, return "?"
	// We can't access the Record's source reliably across Go versions, so derive from attrs if present
	for range []string{"module", "pkg", "source"} {
		// search in record attrs first
		found := ""
		// Note: slog.Record iteration below reads attributes already
		// so this block is a placeholder for future enrichment.
		if found != "" {
			return found
		}
	}
	// Fallback to message prefix like "[module] msg"
	// If message contains pattern "module:msg", extract left of colon
	// Keep conservative
	return filepath.Base(filepath.Dir("/backend/internal/?")) + "/?"
}

func colorizeLevel(s string, use bool, lvl slog.Level) string {
	if !use {
		return s
	}
	code := 37 // default gray
	switch {
	case lvl <= slog.LevelDebug:
		code = 35 // magenta
	case lvl == slog.LevelInfo:
		code = 32 // green
	case lvl == slog.LevelWarn:
		code = 33 // yellow
	case lvl >= slog.LevelError:
		code = 31 // red
	}
	return colorize(s, code)
}

func colorize(s string, code int) string {
	return fmt.Sprintf("\x1b[%dm%s\x1b[0m", code, s)
}

// Helper to get a default pretty logger writing to stdout.
func NewDefault() *slog.Logger {
	return New(os.Stdout, &Options{Level: slog.LevelInfo, TimeFormat: "15:04:05"})
}
