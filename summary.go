package main

import (
	"cmp"
	"slices"
	"time"
)

const dateLayout = "2006-01-02"

// Session times are Unix milliseconds (UTC); End is 0 while the session is running.
type Session struct {
	ID    int64  `json:"id"`
	Task  string `json:"task"`
	Start int64  `json:"start"`
	End   int64  `json:"end"`
}

type TaskTotal struct {
	Task    string `json:"task"`
	Seconds int64  `json:"seconds"`
}

type DayTotal struct {
	Date    string `json:"date"`
	Seconds int64  `json:"seconds"`
}

type WeekSummary struct {
	Days         []DayTotal  `json:"days"`
	Tasks        []TaskTotal `json:"tasks"`
	TotalSeconds int64       `json:"totalSeconds"`
}

// DaySummary lists sessions with their real start and end, even where they
// cross midnight; only the totals are clipped to the day.
type DaySummary struct {
	Date         string      `json:"date"`
	Tasks        []TaskTotal `json:"tasks"`
	Sessions     []Session   `json:"sessions"`
	TotalSeconds int64       `json:"totalSeconds"`
}

// startOfDay goes through time.Date rather than adding 24h so that days with a
// DST switch keep their real length.
func startOfDay(t time.Time, offsetDays int) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day()+offsetDays, 0, 0, 0, 0, t.Location())
}

func startOfWeek(t time.Time, offsetWeeks int) time.Time {
	daysSinceMonday := (int(t.Weekday()) + 6) % 7
	return startOfDay(t, 7*offsetWeeks-daysSinceMonday)
}

func clippedMillis(s Session, from, to, now time.Time) int64 {
	end := s.End
	if end == 0 {
		end = now.UnixMilli()
	}
	return max(0, min(end, to.UnixMilli())-max(s.Start, from.UnixMilli()))
}

func totalSeconds(sessions []Session, from, to, now time.Time) int64 {
	var millis int64
	for _, s := range sessions {
		millis += clippedMillis(s, from, to, now)
	}
	return millis / 1000
}

func taskTotals(sessions []Session, from, to, now time.Time) []TaskTotal {
	byTask := map[string]int64{}
	for _, s := range sessions {
		byTask[s.Task] += clippedMillis(s, from, to, now)
	}
	totals := make([]TaskTotal, 0, len(byTask))
	for task, millis := range byTask {
		totals = append(totals, TaskTotal{task, millis / 1000})
	}
	slices.SortFunc(totals, func(a, b TaskTotal) int {
		return cmp.Or(cmp.Compare(b.Seconds, a.Seconds), cmp.Compare(a.Task, b.Task))
	})
	return totals
}

func summarizeWeek(sessions []Session, monday, now time.Time) WeekSummary {
	nextMonday := startOfDay(monday, 7)
	days := make([]DayTotal, 7)
	for i := range days {
		day := startOfDay(monday, i)
		days[i] = DayTotal{day.Format(dateLayout), totalSeconds(sessions, day, startOfDay(day, 1), now)}
	}
	return WeekSummary{
		Days:         days,
		Tasks:        taskTotals(sessions, monday, nextMonday, now),
		TotalSeconds: totalSeconds(sessions, monday, nextMonday, now),
	}
}
