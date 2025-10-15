package workers

import (
	"strings"
	"testing"
)

func TestExtractPlainTextFromVTT(t *testing.T) {
	vtt := "WEBVTT\n\n1\n00:00:00.000 --> 00:00:05.000\nHello world!\n\n2\n00:00:05.000 --> 00:00:10.000\nThis is a test.\n"

	text, err := extractPlainTextFromVTT(strings.NewReader(vtt))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	expected := "Hello world! This is a test."
	if text != expected {
		t.Fatalf("expected %q, got %q", expected, text)
	}
}

func TestExtractPlainTextFromVTTWithoutHeader(t *testing.T) {
	vtt := "1\n00:00:00.000 --> 00:00:05.000\nNo header here\n"

	text, err := extractPlainTextFromVTT(strings.NewReader(vtt))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	expected := "No header here"
	if text != expected {
		t.Fatalf("expected %q, got %q", expected, text)
	}
}
