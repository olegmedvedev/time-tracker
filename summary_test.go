package main

import (
	"testing"
	"time"
)

func at(loc *time.Location, day, hour, minute int) time.Time {
	return time.Date(2026, time.March, day, hour, minute, 0, 0, loc)
}

func session(task string, start, end time.Time) Session {
	return Session{Task: task, Start: start.UnixMilli(), End: end.UnixMilli()}
}

func TestStartOfWeekIsMonday(t *testing.T) {
	for _, day := range []int{9, 12, 15} { // Monday, Thursday, Sunday
		if got, want := startOfWeek(at(time.UTC, day, 23, 59), 0), at(time.UTC, 9, 0, 0); !got.Equal(want) {
			t.Errorf("startOfWeek(March %d) = %v, want %v", day, got, want)
		}
	}
	if got, want := startOfWeek(at(time.UTC, 15, 12, 0), -1), at(time.UTC, 2, 0, 0); !got.Equal(want) {
		t.Errorf("previous week = %v, want %v", got, want)
	}
}

func TestSummarizeWeekSplitsAtMidnightAndWeekBoundary(t *testing.T) {
	monday := at(time.UTC, 9, 0, 0)
	now := at(time.UTC, 12, 10, 30)
	sessions := []Session{
		session("a", at(time.UTC, 8, 23, 0), at(time.UTC, 9, 1, 0)),     // only 1h belongs to this week
		session("b", at(time.UTC, 10, 22, 0), at(time.UTC, 11, 3, 0)),   // 2h Tuesday, 3h Wednesday
		{Task: "a", Start: at(time.UTC, 12, 10, 0).UnixMilli(), End: 0}, // running for 30m
	}
	got := summarizeWeek(sessions, monday, now)

	wantDays := []int64{3600, 7200, 10800, 1800, 0, 0, 0}
	for i, want := range wantDays {
		if got.Days[i].Seconds != want {
			t.Errorf("%s = %d s, want %d", got.Days[i].Date, got.Days[i].Seconds, want)
		}
	}
	if got.TotalSeconds != 23400 {
		t.Errorf("total = %d, want 23400", got.TotalSeconds)
	}
	if len(got.Tasks) != 2 || got.Tasks[0] != (TaskTotal{"b", 18000}) || got.Tasks[1] != (TaskTotal{"a", 5400}) {
		t.Errorf("tasks = %v", got.Tasks)
	}
}

func TestDayLengthFollowsDST(t *testing.T) {
	loc, err := time.LoadLocation("Europe/Berlin")
	if err != nil {
		t.Skip(err)
	}
	day := at(loc, 29, 0, 0) // clocks go forward, the day has 23 hours
	all := []Session{session("", at(loc, 28, 0, 0), at(loc, 31, 0, 0))}
	if got := totalSeconds(all, day, startOfDay(day, 1), at(loc, 31, 0, 0)); got != 23*3600 {
		t.Errorf("DST day = %d s, want %d", got, 23*3600)
	}
}
