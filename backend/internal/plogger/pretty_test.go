package plogger

import (
	"bytes"
	"log/slog"
	"strings"
	"testing"
)

func TestPrettyLogger_WritesMessageAndAttrs(t *testing.T) {
	var buf bytes.Buffer
	l := New(&buf, &Options{Level: slog.LevelDebug, TimeFormat: "15:04:05"})
	l.Info("hello", slog.String("k", "v"))
	out := buf.String()
	if !strings.Contains(out, "hello") {
		t.Fatalf("expected output to contain message, got: %q", out)
	}
	if !strings.Contains(out, "k=v") {
		t.Fatalf("expected output to contain attr key/value, got: %q", out)
	}
}
