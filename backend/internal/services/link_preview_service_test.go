package services

import (
	"net"
	"testing"
)

func TestExtractURLsFromText(t *testing.T) {
	text := "Check https://example.com/docs, and https://example.com/docs plus http://foo.test/path?x=1."
	urls := extractURLsFromText(text, 10)

	if len(urls) != 3 {
		t.Fatalf("expected 3 URLs, got %d (%v)", len(urls), urls)
	}
	if urls[0] != "https://example.com/docs" {
		t.Fatalf("unexpected first URL: %s", urls[0])
	}
	if urls[2] != "http://foo.test/path?x=1" {
		t.Fatalf("expected trailing punctuation trim, got %s", urls[2])
	}
}

func TestNormalizePreviewURL(t *testing.T) {
	got, err := normalizePreviewURL("HTTPS://Example.com:443/path?a=2&a=1&b=3#frag")
	if err != nil {
		t.Fatalf("normalizePreviewURL returned error: %v", err)
	}

	want := "https://example.com/path?a=1&a=2&b=3"
	if got != want {
		t.Fatalf("expected %s, got %s", want, got)
	}
}

func TestIsAllowedPublicIP(t *testing.T) {
	if isAllowedPublicIP(net.ParseIP("127.0.0.1")) {
		t.Fatalf("loopback IP should be blocked")
	}
	if isAllowedPublicIP(net.ParseIP("10.0.0.1")) {
		t.Fatalf("private IP should be blocked")
	}
	if !isAllowedPublicIP(net.ParseIP("8.8.8.8")) {
		t.Fatalf("public IP should be allowed")
	}
}
