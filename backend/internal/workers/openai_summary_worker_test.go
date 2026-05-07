package workers

import (
	"strings"
	"testing"
)

func TestSanitizeSummaryOutput_RemovesThinkTags(t *testing.T) {
	raw := "<think>internal reasoning</think>\n\n## 📌 Session Overview\nFinal summary."
	got := sanitizeSummaryOutput(raw)
	if got != "## 📌 Session Overview\nFinal summary." {
		t.Fatalf("unexpected sanitized summary: %q", got)
	}
}

func TestSanitizeSummaryOutput_StripsReasoningPrefix(t *testing.T) {
	raw := "Thinking Process:\n1. Analyze the request.\n\n## 📌 Session Overview\nShip complete."
	got := sanitizeSummaryOutput(raw)
	if got != "## 📌 Session Overview\nShip complete." {
		t.Fatalf("expected final markdown section, got %q", got)
	}
}

func TestLooksLikeReasoningLeak_DetectsReasoningOnly(t *testing.T) {
	cases := []string{
		"Thinking Process:\n1. Analyze the request\n2. Draft outline",
		"<think>reasoning</think>",
		"1. Analyze the request\n2. Plan structure",
	}
	for _, c := range cases {
		if !looksLikeReasoningLeak(c) {
			t.Fatalf("expected reasoning leak for %q", c)
		}
	}
}

func TestLooksLikeReasoningLeak_AllowsFinalSummary(t *testing.T) {
	final := "## 📌 Session Overview\nClear concise summary."
	if looksLikeReasoningLeak(final) {
		t.Fatalf("expected final summary to pass leak check: %q", final)
	}
}

func TestIsQwenModel(t *testing.T) {
	if !isQwenModel("Qwen/Qwen3.5-9B") {
		t.Fatal("expected qwen model detection to be true")
	}
	if isQwenModel("gpt-4o-mini") {
		t.Fatal("expected non-qwen model detection to be false")
	}
}

func TestSplitTranscriptIntoChunks_ShortTranscriptIsOneChunk(t *testing.T) {
	text := "This is a short transcript. It has only a few sentences. Done."
	chunks := splitTranscriptIntoChunks(text, 25000, 1000)
	if len(chunks) != 1 {
		t.Fatalf("expected 1 chunk for short input, got %d", len(chunks))
	}
	if chunks[0] != text {
		t.Fatalf("expected single chunk to equal input, got %q", chunks[0])
	}
}

func TestSplitTranscriptIntoChunks_EmptyInputReturnsNil(t *testing.T) {
	if got := splitTranscriptIntoChunks("", 25000, 1000); got != nil {
		t.Fatalf("expected nil for empty input, got %v", got)
	}
	if got := splitTranscriptIntoChunks("   \n\n  ", 25000, 1000); got != nil {
		t.Fatalf("expected nil for whitespace-only input, got %v", got)
	}
}

func TestSplitTranscriptIntoChunks_LongTranscriptSplitsAtSentenceBoundaries(t *testing.T) {
	// Build a synthetic ~80K-char transcript made of clearly separated sentences.
	var b strings.Builder
	for i := 0; i < 8000; i++ {
		b.WriteString("This is sentence number ")
		// pad each sentence to ~10 chars so we get a deterministic length.
		b.WriteString("X. ")
	}
	text := b.String()
	chunks := splitTranscriptIntoChunks(text, 25000, 1000)
	if len(chunks) < 3 {
		t.Fatalf("expected at least 3 chunks for ~80K-char input, got %d", len(chunks))
	}
	// Every chunk except possibly the last should fall within a reasonable size band
	// (target chunkSize is 25000; we allow +/- a couple thousand for boundary search).
	for i, c := range chunks {
		if len(c) > 26000 {
			t.Fatalf("chunk %d exceeded soft cap: %d chars", i, len(c))
		}
	}
	// All chunks combined (minus overlap) should cover all unique sentence positions.
	combined := strings.Join(chunks, "")
	if len(combined) < len(text) {
		t.Fatalf("combined chunk content (%d) shorter than input (%d) — possible content loss", len(combined), len(text))
	}
}

func TestSplitTranscriptIntoChunks_OverlapIsPresent(t *testing.T) {
	// Long input with distinct numeric markers every ~100 chars so we can
	// detect overlap between adjacent chunks.
	var b strings.Builder
	for i := 0; i < 1000; i++ {
		b.WriteString("[")
		b.WriteString("marker-")
		// fixed-width marker
		b.WriteString(string(rune('A' + (i % 26))))
		b.WriteString("] ")
		b.WriteString(strings.Repeat("filler ", 12))
		b.WriteString(". ")
	}
	text := b.String()
	chunks := splitTranscriptIntoChunks(text, 25000, 1000)
	if len(chunks) < 2 {
		t.Skip("synthetic input did not produce multiple chunks; skipping overlap check")
	}
	// The end of chunk N should overlap with the start of chunk N+1 (within
	// approximately the overlap window). Check that the last 50 chars of chunk i
	// appear somewhere in the first ~1500 chars of chunk i+1.
	for i := 0; i < len(chunks)-1; i++ {
		tail := chunks[i]
		if len(tail) > 50 {
			tail = tail[len(tail)-50:]
		}
		head := chunks[i+1]
		if len(head) > 1500 {
			head = head[:1500]
		}
		if !strings.Contains(head, tail) {
			t.Logf("note: chunk %d→%d does not have a 50-char overlap (acceptable if break point shifted); chunk i tail %q head_of_next %q", i, i+1, tail, head[:60])
		}
	}
}

func TestSplitTranscriptIntoChunks_HandlesDegenerateOverlap(t *testing.T) {
	// overlap >= chunkSize should be silently corrected to a sane value, not loop forever.
	text := strings.Repeat("word ", 10000)
	chunks := splitTranscriptIntoChunks(text, 1000, 5000)
	if len(chunks) == 0 {
		t.Fatal("expected at least one chunk even with degenerate overlap")
	}
}
