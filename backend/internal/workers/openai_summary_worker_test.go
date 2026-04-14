package workers

import "testing"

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
