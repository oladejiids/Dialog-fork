package utils

import (
	"testing"
	"time"
)

// TestParseRRULEWeekly tests parsing weekly recurrence rules
func TestParseRRULEWeekly(t *testing.T) {
	rrule := "FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE,FR"
	config, err := ParseRRULE(rrule)

	if err != nil {
		t.Fatalf("ParseRRULE error: %v", err)
	}

	if config.Frequency != "WEEKLY" {
		t.Fatalf("expected frequency WEEKLY, got %s", config.Frequency)
	}

	if config.Interval != 1 {
		t.Fatalf("expected interval 1, got %d", config.Interval)
	}

	if len(config.ByDay) != 3 {
		t.Fatalf("expected 3 days, got %d", len(config.ByDay))
	}

	expectedDays := map[string]bool{"MO": true, "WE": true, "FR": true}
	for _, day := range config.ByDay {
		if !expectedDays[day] {
			t.Fatalf("unexpected day: %s", day)
		}
	}
}

// TestParseRRULEDaily tests parsing daily recurrence rules
func TestParseRRULEDaily(t *testing.T) {
	rrule := "FREQ=DAILY;INTERVAL=2"
	config, err := ParseRRULE(rrule)

	if err != nil {
		t.Fatalf("ParseRRULE error: %v", err)
	}

	if config.Frequency != "DAILY" {
		t.Fatalf("expected frequency DAILY, got %s", config.Frequency)
	}

	if config.Interval != 2 {
		t.Fatalf("expected interval 2, got %d", config.Interval)
	}
}

// TestGenerateRecurrenceInstancesEmpty tests with no RRULE
func TestGenerateRecurrenceInstancesEmpty(t *testing.T) {
	start := time.Date(2025, 12, 24, 10, 0, 0, 0, time.UTC)

	instances, err := GenerateRecurrenceInstances(start, "", nil)
	if err != nil {
		t.Fatalf("GenerateRecurrenceInstances error: %v", err)
	}

	// Should return only the start time
	if len(instances) != 1 {
		t.Fatalf("expected 1 instance for empty RRULE, got %d", len(instances))
	}

	if !instances[0].Equal(start) {
		t.Fatalf("expected instance to be start time")
	}
}

// TestBuildRRULE tests building RRULE strings
func TestBuildRRULE(t *testing.T) {
	// Test weekly with days
	result := BuildRRULE("WEEKLY", 1, []string{"MO", "WE", "FR"}, nil)
	expected := "FREQ=WEEKLY;BYDAY=MO,WE,FR"
	if result != expected {
		t.Fatalf("expected %s, got %s", expected, result)
	}

	// Test daily with interval
	result = BuildRRULE("DAILY", 2, nil, nil)
	expected = "FREQ=DAILY;INTERVAL=2"
	if result != expected {
		t.Fatalf("expected %s, got %s", expected, result)
	}
}

// TestDayNameToWeekday tests day name conversion
func TestDayNameToWeekday(t *testing.T) {
	dayNames := []string{"MO", "WE", "FR"}
	weekdays := dayNameToWeekday(dayNames)

	if len(weekdays) != 3 {
		t.Fatalf("expected 3 weekdays, got %d", len(weekdays))
	}

	expectedDays := map[time.Weekday]bool{
		time.Monday:    true,
		time.Wednesday: true,
		time.Friday:    true,
	}

	for _, wd := range weekdays {
		if !expectedDays[wd] {
			t.Fatalf("unexpected weekday: %v", wd)
		}
	}
}
