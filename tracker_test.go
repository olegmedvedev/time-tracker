package main

import (
	"path/filepath"
	"testing"
	"time"
)

func TestIdleSince(t *testing.T) {
	now := at(time.UTC, 10, 12, 0)
	ago := func(d time.Duration) time.Time { return now.Add(-d) }
	tests := []struct {
		name                string
		lastPoll, lastInput time.Time
		idleMinutes         int
		want                time.Time // zero means not idle
	}{
		{"active", ago(2 * time.Second), ago(time.Second), 3, time.Time{}},
		{"just below threshold", ago(2 * time.Second), ago(3*time.Minute - time.Second), 3, time.Time{}},
		{"at threshold", ago(2 * time.Second), ago(3 * time.Minute), 3, ago(3 * time.Minute)},
		{"disabled", ago(2 * time.Second), ago(time.Hour), 0, time.Time{}},
		{"woken by input after sleep", ago(time.Hour), now, 3, ago(time.Hour)},
		{"sleep counts even when disabled", ago(time.Hour), now, 0, ago(time.Hour)},
		{"nap shorter than threshold", ago(10 * time.Minute), now, 30, time.Time{}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, idle := idleSince(now, tt.lastPoll, tt.lastInput, tt.idleMinutes)
			if !got.Equal(tt.want) || idle == tt.want.IsZero() {
				t.Errorf("got %v, %v; want %v", got, idle, tt.want)
			}
		})
	}
}

// testTracker returns a tracker whose session "task" has been running for an
// hour, polled right up to the returned time.
func testTracker(t *testing.T) (*Tracker, chan struct{}, time.Time) {
	t.Helper()
	store, err := openStore(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.db.Close() })
	now := wallNow()
	tracker, err := newTracker(store, now.Add(-time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	returned := make(chan struct{}, 10)
	tracker.onReturn = func() { returned <- struct{}{} }
	if err := tracker.start("task", now.Add(-time.Hour)); err != nil {
		t.Fatal(err)
	}
	tracker.lastPoll = now
	return tracker, returned, now
}

func mustTick(t *testing.T, tracker *Tracker, now, lastInput time.Time) {
	t.Helper()
	tracker.lastPoll = now.Add(-pollInterval)
	if err := tracker.tick(now, lastInput); err != nil {
		t.Fatal(err)
	}
}

func onlySession(t *testing.T, tracker *Tracker) Session {
	t.Helper()
	sessions, err := tracker.store.query("")
	if err != nil || len(sessions) != 1 {
		t.Fatalf("sessions = %v, %v; want exactly one", sessions, err)
	}
	return sessions[0]
}

func TestIdlePauseEndsAtLastInputAndPromptsOnce(t *testing.T) {
	tracker, returned, lastInput := testTracker(t)

	pausedAt := lastInput.Add(3 * time.Minute)
	mustTick(t, tracker, pausedAt, lastInput)
	if tracker.running != nil || tracker.idle == nil {
		t.Fatal("expected an idle pause")
	}
	if got := onlySession(t, tracker).End; got != lastInput.UnixMilli() {
		t.Errorf("session ended at %d, want the last input %d", got, lastInput.UnixMilli())
	}
	mustTick(t, tracker, pausedAt.Add(time.Minute), lastInput)
	if len(returned) != 0 {
		t.Fatal("prompted while still away")
	}

	back := pausedAt.Add(2 * time.Minute)
	mustTick(t, tracker, back, back)
	mustTick(t, tracker, back.Add(2*time.Second), back)
	<-returned
	if len(returned) != 0 {
		t.Error("prompted more than once")
	}
	if tracker.running != nil {
		t.Error("resumed without being asked")
	}
	if err := tracker.ResumeAfterIdle(); err != nil || tracker.running == nil || tracker.running.Task != "task" {
		t.Errorf("resume: running = %v, err = %v", tracker.running, err)
	}
}

func TestAutoResume(t *testing.T) {
	tracker, returned, lastInput := testTracker(t)
	tracker.settings.AutoResume = true
	mustTick(t, tracker, lastInput.Add(3*time.Minute), lastInput)
	back := lastInput.Add(10 * time.Minute)
	mustTick(t, tracker, back, back)
	if tracker.running == nil || tracker.running.Task != "task" || tracker.running.Start != back.UnixMilli() {
		t.Errorf("running = %+v, want task from %d", tracker.running, back.UnixMilli())
	}
	if len(returned) != 0 {
		t.Error("prompted despite auto-resume")
	}
}

func TestToggleRightAfterWakeDoesNotCountSleep(t *testing.T) {
	tracker, _, asleepAt := testTracker(t)
	woken := asleepAt.Add(8 * time.Hour)
	if err := tracker.toggle(woken); err != nil {
		t.Fatal(err)
	}
	sessions, err := tracker.store.query("ORDER BY started_at")
	if err != nil || len(sessions) != 2 {
		t.Fatalf("sessions = %v, %v; want two", sessions, err)
	}
	if sessions[0].End != asleepAt.UnixMilli() || sessions[1].Start != woken.UnixMilli() || sessions[1].Task != "task" {
		t.Errorf("sessions = %+v", sessions)
	}
}

func TestCrashRecoveryEndsAtHeartbeat(t *testing.T) {
	tracker, _, now := testTracker(t)
	mustTick(t, tracker, now, now)
	restarted, err := newTracker(tracker.store, now.Add(5*time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	if got := onlySession(t, restarted).End; got != now.UnixMilli() {
		t.Errorf("recovered end = %d, want the heartbeat %d", got, now.UnixMilli())
	}
}

func TestUpdateSession(t *testing.T) {
	tracker, _, now := testTracker(t)
	ms := func(ago time.Duration) int64 { return now.Add(-ago).UnixMilli() }
	runningID := tracker.running.ID
	earlier, err := tracker.store.insert(Session{Task: "earlier", Start: ms(3 * time.Hour), End: ms(2 * time.Hour)}, now)
	if err != nil {
		t.Fatal(err)
	}

	for name, err := range map[string]error{
		"overlap":         tracker.UpdateSession(earlier.ID, "x", ms(3*time.Hour), ms(30*time.Minute)),
		"end before":      tracker.UpdateSession(earlier.ID, "x", ms(2*time.Hour), ms(3*time.Hour)),
		"future":          tracker.UpdateSession(earlier.ID, "x", ms(3*time.Hour), ms(-time.Hour)),
		"reopen":          tracker.UpdateSession(earlier.ID, "x", ms(3*time.Hour), 0),
		"unknown":         tracker.UpdateSession(999, "x", ms(5*time.Hour), ms(4*time.Hour)),
		"running reaches": tracker.UpdateSession(runningID, "x", ms(150*time.Minute), 0),
	} {
		if err == nil {
			t.Errorf("%s: expected an error", name)
		}
	}
	if err := tracker.UpdateSession(runningID, "renamed", ms(2*time.Hour), 0); err != nil {
		t.Fatal(err)
	}
	if tracker.running == nil || tracker.running.Task != "renamed" || tracker.running.Start != ms(2*time.Hour) {
		t.Errorf("running = %+v", tracker.running)
	}
	if err := tracker.UpdateSession(runningID, "renamed", ms(2*time.Hour), ms(time.Hour)); err != nil || tracker.running != nil {
		t.Errorf("ending the running session: running = %v, err = %v", tracker.running, err)
	}
}

func TestAddSession(t *testing.T) {
	tracker, _, now := testTracker(t) // running for the last hour
	ms := func(ago time.Duration) int64 { return now.Add(-ago).UnixMilli() }
	<-tracker.changed

	for _, tt := range []struct {
		name       string
		start, end int64
		want       string
	}{
		{"no end", ms(3 * time.Hour), 0, "a finished session needs an end time"},
		{"end before start", ms(2 * time.Hour), ms(3 * time.Hour), "a session must start before it ends"},
		{"empty", ms(2 * time.Hour), ms(2 * time.Hour), "a session must start before it ends"},
		{"future", ms(3 * time.Hour), ms(-time.Hour), "a session cannot end in the future"},
		{"overlaps the running one", ms(2 * time.Hour), ms(30 * time.Minute), "the session overlaps another one"},
	} {
		if err := tracker.AddSession("x", tt.start, tt.end); err == nil || err.Error() != tt.want {
			t.Errorf("%s: err = %v, want %q", tt.name, err, tt.want)
		}
	}
	runningID := onlySession(t, tracker).ID
	if len(tracker.changed) != 0 {
		t.Error("a rejected session must not signal a change")
	}

	if err := tracker.AddSession(" offline ", ms(2*time.Hour), ms(time.Hour)); err != nil {
		t.Fatal(err)
	}
	sessions, err := tracker.store.query("ORDER BY started_at")
	if err != nil || len(sessions) != 2 {
		t.Fatalf("sessions = %v, %v; want two", sessions, err)
	}
	if got := sessions[0]; got.Task != "offline" || got.Start != ms(2*time.Hour) || got.End != ms(time.Hour) {
		t.Errorf("added = %+v", got)
	}
	if len(tracker.changed) != 1 || tracker.running == nil || tracker.running.ID != runningID {
		t.Errorf("signals = %d, running = %+v", len(tracker.changed), tracker.running)
	}
	if err := tracker.AddSession("x", ms(90*time.Minute), ms(80*time.Minute)); err == nil {
		t.Error("overlap with a finished session: expected an error")
	}
}

func TestCountIdleAsWorkReopensPausedSession(t *testing.T) {
	for name, pause := range map[string]func(*Tracker, time.Time) error{
		"idle": func(tracker *Tracker, now time.Time) error { return tracker.tick(now, now.Add(-10*time.Minute)) },
		"sleep": func(tracker *Tracker, now time.Time) error {
			tracker.lastPoll = now.Add(-10 * time.Minute)
			return tracker.tick(now, now)
		},
	} {
		t.Run(name, func(t *testing.T) {
			tracker, _, now := testTracker(t)
			original := *tracker.running
			if err := pause(tracker, now); err != nil {
				t.Fatal(err)
			}
			if got := onlySession(t, tracker).End; got != now.Add(-10*time.Minute).UnixMilli() {
				t.Fatalf("paused at %d", got)
			}
			// A stale poll time must not pause the reopened session again.
			tracker.lastPoll = now.Add(-10 * time.Minute)
			if err := tracker.CountIdleAsWork(); err != nil {
				t.Fatal(err)
			}
			later := wallNow().Add(pollInterval)
			if err := tracker.tick(later, later); err != nil {
				t.Fatal(err)
			}
			if tracker.idle != nil || tracker.running == nil || *tracker.running != original {
				t.Errorf("idle = %+v, running = %+v, want %+v", tracker.idle, tracker.running, original)
			}
			if got := onlySession(t, tracker); got != original {
				t.Errorf("stored = %+v, want %+v", got, original)
			}
		})
	}
}

func TestCountIdleAsWorkWithDiscardedSession(t *testing.T) {
	tracker, _, now := testTracker(t)
	start := tracker.running.Start
	mustTick(t, tracker, now, now.Add(-2*time.Hour)) // no input since before the start
	if err := tracker.CountIdleAsWork(); err != nil {
		t.Fatal(err)
	}
	if got := onlySession(t, tracker); got.Task != "task" || got.Start != start || got.End != 0 || *tracker.running != got {
		t.Errorf("stored = %+v, running = %+v, want task from %d", got, tracker.running, start)
	}
}

func TestCountIdleAsWorkRefusals(t *testing.T) {
	tracker, _, now := testTracker(t)
	if err := tracker.CountIdleAsWork(); err == nil || tracker.running == nil {
		t.Errorf("without a pause: err = %v, running = %v", err, tracker.running)
	}

	mustTick(t, tracker, now, now.Add(-10*time.Minute))
	if err := tracker.AddSession("call", now.Add(-8*time.Minute).UnixMilli(), now.Add(-5*time.Minute).UnixMilli()); err != nil {
		t.Fatal(err)
	}
	if err := tracker.CountIdleAsWork(); err == nil || err.Error() != "the session overlaps another one" {
		t.Errorf("session added inside the pause: err = %v", err)
	}
	if tracker.running != nil || tracker.idle == nil {
		t.Error("a refusal must leave the pause pending")
	}

	if err := tracker.ResumeAfterIdle(); err != nil {
		t.Fatal(err)
	}
	if err := tracker.CountIdleAsWork(); err == nil {
		t.Error("after resuming: expected an error")
	}
}
