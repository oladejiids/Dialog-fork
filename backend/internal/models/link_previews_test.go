package models

import (
	"encoding/json"
	"testing"
)

func TestLinkPreviewsUnmarshalShapes(t *testing.T) {
	t.Run("null", func(t *testing.T) {
		var previews LinkPreviews
		if err := json.Unmarshal([]byte("null"), &previews); err != nil {
			t.Fatalf("unmarshal null: %v", err)
		}
		if previews != nil {
			t.Fatalf("expected nil previews, got %#v", previews)
		}
	})

	t.Run("empty array", func(t *testing.T) {
		var previews LinkPreviews
		if err := json.Unmarshal([]byte("[]"), &previews); err != nil {
			t.Fatalf("unmarshal array: %v", err)
		}
		if previews == nil || len(previews) != 0 {
			t.Fatalf("expected empty array, got %#v", previews)
		}
	})

	t.Run("array objects", func(t *testing.T) {
		var previews LinkPreviews
		input := `[{"url":"https://example.com","normalizedUrl":"https://example.com"}]`
		if err := json.Unmarshal([]byte(input), &previews); err != nil {
			t.Fatalf("unmarshal array objects: %v", err)
		}
		if len(previews) != 1 {
			t.Fatalf("expected one preview, got %d", len(previews))
		}
		if previews[0].URL != "https://example.com" {
			t.Fatalf("unexpected url: %s", previews[0].URL)
		}
	})

	t.Run("single object normalized to array", func(t *testing.T) {
		var previews LinkPreviews
		input := `{"url":"https://example.com","normalizedUrl":"https://example.com"}`
		if err := json.Unmarshal([]byte(input), &previews); err != nil {
			t.Fatalf("unmarshal object: %v", err)
		}
		if len(previews) != 1 {
			t.Fatalf("expected one preview, got %d", len(previews))
		}
		if previews[0].URL != "https://example.com" {
			t.Fatalf("unexpected url: %s", previews[0].URL)
		}
	})
}

func TestLinkPreviewsMarshalShape(t *testing.T) {
	t.Run("nil marshals as null", func(t *testing.T) {
		var previews LinkPreviews
		out, err := json.Marshal(previews)
		if err != nil {
			t.Fatalf("marshal nil: %v", err)
		}
		if string(out) != "null" {
			t.Fatalf("expected null, got %s", out)
		}
	})

	t.Run("empty marshals as array", func(t *testing.T) {
		previews := LinkPreviews{}
		out, err := json.Marshal(previews)
		if err != nil {
			t.Fatalf("marshal empty: %v", err)
		}
		if string(out) != "[]" {
			t.Fatalf("expected [], got %s", out)
		}
	})
}

func TestLinkPreviewsScanAndValue(t *testing.T) {
	var previews LinkPreviews
	if err := previews.Scan([]byte(`{"url":"https://example.com","normalizedUrl":"https://example.com"}`)); err != nil {
		t.Fatalf("scan object: %v", err)
	}
	if len(previews) != 1 {
		t.Fatalf("expected one preview after scan, got %d", len(previews))
	}

	var fromString LinkPreviews
	if err := fromString.Scan(`[{"url":"https://example.com","normalizedUrl":"https://example.com"}]`); err != nil {
		t.Fatalf("scan string array: %v", err)
	}
	if len(fromString) != 1 {
		t.Fatalf("expected one preview from string scan, got %d", len(fromString))
	}

	var fromNil LinkPreviews
	if err := fromNil.Scan(nil); err != nil {
		t.Fatalf("scan nil: %v", err)
	}
	if fromNil != nil {
		t.Fatalf("expected nil after nil scan, got %#v", fromNil)
	}

	var invalid LinkPreviews
	if err := invalid.Scan([]byte(`{"url":`)); err == nil {
		t.Fatalf("expected scan error for invalid json")
	}

	var nilPreviews LinkPreviews
	value, err := nilPreviews.Value()
	if err != nil {
		t.Fatalf("value for nil: %v", err)
	}
	if value != nil {
		t.Fatalf("expected nil value for nil previews, got %#v", value)
	}

	empty := LinkPreviews{}
	emptyValue, err := empty.Value()
	if err != nil {
		t.Fatalf("value for empty: %v", err)
	}
	if emptyValue != "[]" {
		t.Fatalf("expected [] value, got %#v", emptyValue)
	}
}
