package jobs

import (
	"testing"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestNormalizeLegacyLinkPreviewSnapshots(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file::memory:?cache=shared"), &gorm.Config{})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}

	mustExec := func(sql string, args ...any) {
		t.Helper()
		if err := db.Exec(sql, args...).Error; err != nil {
			t.Fatalf("exec %q: %v", sql, err)
		}
	}

	mustExec(`CREATE TABLE comments (id TEXT PRIMARY KEY, link_previews JSON)`)
	mustExec(`CREATE TABLE task_activities (id INTEGER PRIMARY KEY, link_previews JSON)`)
	mustExec(`CREATE TABLE broadcast_messages (id TEXT PRIMARY KEY, link_previews JSON)`)
	mustExec(`CREATE TABLE broadcast_replies (id TEXT PRIMARY KEY, link_previews JSON)`)

	seedTable := func(table, idColumn string, objectID, arrayID, nullID, invalidID any) {
		t.Helper()
		mustExec("INSERT INTO "+table+" ("+idColumn+", link_previews) VALUES (?, ?)", objectID, `{"url":"https://obj.example","normalizedUrl":"https://obj.example"}`)
		mustExec("INSERT INTO "+table+" ("+idColumn+", link_previews) VALUES (?, ?)", arrayID, `[{"url":"https://arr.example","normalizedUrl":"https://arr.example"}]`)
		mustExec("INSERT INTO "+table+" ("+idColumn+", link_previews) VALUES (?, ?)", nullID, nil)
		mustExec("INSERT INTO "+table+" ("+idColumn+", link_previews) VALUES (?, ?)", invalidID, `not-json`)
	}

	seedTable("comments", "id", "c_obj", "c_arr", "c_null", "c_bad")
	seedTable("task_activities", "id", 1, 2, 3, 4)
	seedTable("broadcast_messages", "id", "m_obj", "m_arr", "m_null", "m_bad")
	seedTable("broadcast_replies", "id", "r_obj", "r_arr", "r_null", "r_bad")

	result, err := NormalizeLegacyLinkPreviewSnapshots(db)
	if err != nil {
		t.Fatalf("normalize legacy previews: %v", err)
	}
	if result.UpdatedRows != 8 {
		t.Fatalf("expected 8 updated rows, got %d", result.UpdatedRows)
	}
	if result.InvalidRows != 4 {
		t.Fatalf("expected 4 invalid rows, got %d", result.InvalidRows)
	}

	assertArray := func(table, idColumn string, id any, expectedURL string) {
		t.Helper()
		raw := readRawLinkPreviews(t, db, table, idColumn, id)
		var previews models.LinkPreviews
		if err := previews.Scan(raw); err != nil {
			t.Fatalf("scan %s/%v: %v", table, id, err)
		}
		if len(previews) != 1 {
			t.Fatalf("expected one preview for %s/%v, got %d", table, id, len(previews))
		}
		if previews[0].URL != expectedURL {
			t.Fatalf("expected url %s for %s/%v, got %s", expectedURL, table, id, previews[0].URL)
		}
	}

	assertNull := func(table, idColumn string, id any) {
		t.Helper()
		raw := readRawLinkPreviews(t, db, table, idColumn, id)
		if raw != nil {
			t.Fatalf("expected null link_previews for %s/%v, got %#v", table, id, raw)
		}
	}

	assertArray("comments", "id", "c_obj", "https://obj.example")
	assertArray("comments", "id", "c_arr", "https://arr.example")
	assertNull("comments", "id", "c_null")
	assertNull("comments", "id", "c_bad")

	assertArray("task_activities", "id", 1, "https://obj.example")
	assertArray("task_activities", "id", 2, "https://arr.example")
	assertNull("task_activities", "id", 3)
	assertNull("task_activities", "id", 4)

	assertArray("broadcast_messages", "id", "m_obj", "https://obj.example")
	assertArray("broadcast_messages", "id", "m_arr", "https://arr.example")
	assertNull("broadcast_messages", "id", "m_null")
	assertNull("broadcast_messages", "id", "m_bad")

	assertArray("broadcast_replies", "id", "r_obj", "https://obj.example")
	assertArray("broadcast_replies", "id", "r_arr", "https://arr.example")
	assertNull("broadcast_replies", "id", "r_null")
	assertNull("broadcast_replies", "id", "r_bad")

	second, err := NormalizeLegacyLinkPreviewSnapshots(db)
	if err != nil {
		t.Fatalf("second normalize: %v", err)
	}
	if second.UpdatedRows != 0 {
		t.Fatalf("expected 0 updates on second run, got %d", second.UpdatedRows)
	}
	if second.InvalidRows != 0 {
		t.Fatalf("expected 0 invalid rows on second run, got %d", second.InvalidRows)
	}
}

func readRawLinkPreviews(t *testing.T, db *gorm.DB, table, idColumn string, id any) any {
	t.Helper()
	rows, err := db.Table(table).
		Select("link_previews").
		Where(idColumn+" = ?", id).
		Rows()
	if err != nil {
		t.Fatalf("query %s/%v: %v", table, id, err)
	}
	defer rows.Close()
	if !rows.Next() {
		t.Fatalf("missing row %s/%v", table, id)
	}
	var raw any
	if err := rows.Scan(&raw); err != nil {
		t.Fatalf("scan %s/%v: %v", table, id, err)
	}
	return raw
}
