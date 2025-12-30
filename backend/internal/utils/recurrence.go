package utils

import (
	"fmt"
	"strings"
	"time"
)

// RecurrenceConfig represents parsed recurrence rule data
type RecurrenceConfig struct {
	Frequency  string   // DAILY, WEEKLY, MONTHLY, YEARLY
	Interval   int      // e.g., 1 for every week, 2 for every 2 weeks
	ByDay      []string // MO, TU, WE, TH, FR, SA, SU
	ByMonthDay []int    // Day of month (1-31)
	UntilDate  *time.Time
}

// ParseRRULE parses an iCal RRULE string into a RecurrenceConfig
// Example: "FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE,FR;UNTIL=20251231T235959Z"
func ParseRRULE(rrule string) (*RecurrenceConfig, error) {
	if rrule == "" {
		return nil, nil
	}

	config := &RecurrenceConfig{
		Interval: 1,
		ByDay:    []string{},
	}

	parts := strings.Split(rrule, ";")
	for _, part := range parts {
		kv := strings.SplitN(part, "=", 2)
		if len(kv) != 2 {
			continue
		}

		key := strings.TrimSpace(kv[0])
		value := strings.TrimSpace(kv[1])

		switch key {
		case "FREQ":
			config.Frequency = value
		case "INTERVAL":
			var interval int
			fmt.Sscanf(value, "%d", &interval)
			if interval > 0 {
				config.Interval = interval
			}
		case "BYDAY":
			config.ByDay = strings.Split(value, ",")
			for i := range config.ByDay {
				config.ByDay[i] = strings.TrimSpace(config.ByDay[i])
			}
		case "BYMONTHDAY":
			dayStr := strings.Split(value, ",")
			for _, d := range dayStr {
				var day int
				fmt.Sscanf(strings.TrimSpace(d), "%d", &day)
				config.ByMonthDay = append(config.ByMonthDay, day)
			}
		case "UNTIL":
			// Parse UNTIL date (format: 20251231T235959Z)
			if t, err := time.Parse("20060102T150405Z", value); err == nil {
				config.UntilDate = &t
			}
		}
	}

	return config, nil
}

// GenerateRecurrenceInstances generates Call instances for a recurrence rule
// Returns a list of start times for each recurring instance
func GenerateRecurrenceInstances(startTime time.Time, rrule string, endDate *time.Time) ([]time.Time, error) {
	if rrule == "" {
		return []time.Time{startTime}, nil
	}

	config, err := ParseRRULE(rrule)
	if err != nil {
		return nil, err
	}

	var instances []time.Time
	currentTime := startTime

	// Determine the limit date
	limitDate := endDate
	if config.UntilDate != nil && (limitDate == nil || config.UntilDate.Before(*limitDate)) {
		limitDate = config.UntilDate
	}

	// Cap generation to 2 years or 100 instances to prevent infinite loops
	maxDate := time.Now().AddDate(2, 0, 0)
	if limitDate != nil && limitDate.Before(maxDate) {
		maxDate = *limitDate
	}

	// Add the original instance
	instances = append(instances, startTime)

	// Generate future instances
	maxInstances := 100
	for len(instances) < maxInstances && currentTime.Before(maxDate) {
		var nextTime time.Time

		switch config.Frequency {
		case "DAILY":
			nextTime = currentTime.AddDate(0, 0, config.Interval)

		case "WEEKLY":
			// Move to next week, then adjust to correct day
			nextTime = currentTime.AddDate(0, 0, 7*config.Interval)

			// If specific days are set, use those
			if len(config.ByDay) > 0 {
				// Find the next occurrence of one of the specified days
				targetDays := dayNameToWeekday(config.ByDay)
				nextTime = findNextOccurrenceOnDays(currentTime, targetDays, config.Interval)
			}

		case "MONTHLY":
			nextTime = currentTime.AddDate(0, config.Interval, 0)

			// If specific monthdays are set, use those
			if len(config.ByMonthDay) > 0 {
				// Use the first specified day of month
				day := config.ByMonthDay[0]
				if day < 1 || day > 31 {
					day = 1
				}
				nextTime = time.Date(nextTime.Year(), nextTime.Month(), day,
					currentTime.Hour(), currentTime.Minute(), currentTime.Second(), 0, currentTime.Location())
			}

		case "YEARLY":
			nextTime = currentTime.AddDate(config.Interval, 0, 0)

		default:
			return instances, nil
		}

		if nextTime.After(maxDate) {
			break
		}

		instances = append(instances, nextTime)
		currentTime = nextTime
	}

	return instances, nil
}

// dayNameToWeekday converts day names (MO, TU, etc.) to time.Weekday
func dayNameToWeekday(dayNames []string) []time.Weekday {
	dayMap := map[string]time.Weekday{
		"SU": time.Sunday,
		"MO": time.Monday,
		"TU": time.Tuesday,
		"WE": time.Wednesday,
		"TH": time.Thursday,
		"FR": time.Friday,
		"SA": time.Saturday,
	}

	var weekdays []time.Weekday
	for _, name := range dayNames {
		if wd, ok := dayMap[strings.ToUpper(name)]; ok {
			weekdays = append(weekdays, wd)
		}
	}
	return weekdays
}

// findNextOccurrenceOnDays finds the next date matching one of the specified weekdays
func findNextOccurrenceOnDays(from time.Time, targetDays []time.Weekday, weekInterval int) time.Time {
	current := from.AddDate(0, 0, 1) // Start from tomorrow

	// For the first interval, find within this week/period
	for i := 0; i < 7*weekInterval; i++ {
		for _, targetDay := range targetDays {
			if current.Weekday() == targetDay {
				return current
			}
		}
		current = current.AddDate(0, 0, 1)
	}

	// Fallback: add interval weeks and find first matching day
	return findNextOccurrenceOnDays(from.AddDate(0, 0, 7*weekInterval), targetDays, weekInterval)
}

// BuildRRULE creates an iCal RRULE string from components
// Example: BuildRRULE("WEEKLY", 1, []string{"MO", "WE", "FR"}, nil) => "FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE,FR"
func BuildRRULE(frequency string, interval int, byDay []string, until *time.Time) string {
	parts := []string{
		fmt.Sprintf("FREQ=%s", frequency),
	}

	if interval > 1 {
		parts = append(parts, fmt.Sprintf("INTERVAL=%d", interval))
	}

	if len(byDay) > 0 {
		parts = append(parts, fmt.Sprintf("BYDAY=%s", strings.Join(byDay, ",")))
	}

	if until != nil {
		parts = append(parts, fmt.Sprintf("UNTIL=%s", until.Format("20060102T150405Z")))
	}

	return strings.Join(parts, ";")
}
