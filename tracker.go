package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

const (
	pollInterval    = 2 * time.Second
	refreshInterval = 30 * time.Second
	// Input newer than this means the user is back. It has to exceed pollInterval
	// so that a single key press between two polls is not missed.
	returnWindow   = 10 * time.Second
	maxIdleMinutes = 24 * 60
)

// State is a snapshot. While Running, both totals keep growing: add the time
// elapsed since AsOf to display a live value.
type State struct {
	Running      bool   `json:"running"`
	SessionID    int64  `json:"sessionId"`
	Task         string `json:"task"`
	StartedAt    int64  `json:"startedAt"`
	TodaySeconds int64  `json:"todaySeconds"`
	WeekSeconds  int64  `json:"weekSeconds"`
	AsOf         int64  `json:"asOf"`
	// IdlePaused is set from the automatic pause until the user resumes or dismisses it.
	IdlePaused bool   `json:"idlePaused"`
	IdleTask   string `json:"idleTask"`
	IdleSince  int64  `json:"idleSince"`
	// HotkeyError explains why the saved hotkey is not active; empty when it is.
	HotkeyError string `json:"hotkeyError"`
	// Language is "ru" or "en", as in Settings.
	Language string `json:"language"`
}

type Settings struct {
	IdleMinutes      int    `json:"idleMinutes"`
	AutoResume       bool   `json:"autoResume"`
	Hotkey           string `json:"hotkey"`
	StartWithWindows bool   `json:"startWithWindows"`
	Language         string `json:"language"` // "ru" or "en"
}

var defaultSettings = Settings{IdleMinutes: defaultIdleMinutes, Hotkey: "Ctrl+Alt+T"}

var errNeedsEnd = errors.New("a finished session needs an end time")

type idlePause struct {
	sessionID int64
	task      string
	since     int64
	returned  bool
}

// Tracker is the service bound to the frontend.
type Tracker struct {
	app      *application.App
	onReturn func()        // the user is back from an idle pause and has to decide
	changed  chan struct{} // holds at most one pending "state changed" signal

	// saveMu serializes hotkey changes, which wait for the main thread. mu must
	// never be held while doing that: shutdown takes mu on the main thread.
	saveMu      sync.Mutex
	boundHotkey string

	mu          sync.Mutex
	store       *store
	settings    Settings
	running     *Session
	idle        *idlePause
	hotkeyError string
	lastPoll    time.Time
	lastRefresh time.Time
}

func newTracker(store *store, now time.Time) (*Tracker, error) {
	if err := store.closeDangling(); err != nil {
		return nil, err
	}
	settings, err := store.loadSettings()
	if err != nil {
		return nil, err
	}
	return &Tracker{
		changed:     make(chan struct{}, 1),
		store:       store,
		settings:    settings,
		lastPoll:    now,
		lastRefresh: now,
	}, nil
}

func dataDir() (string, error) {
	config, err := os.UserConfigDir()
	return filepath.Join(config, "time-tracker"), err
}

func (t *Tracker) ServiceStartup(ctx context.Context, _ application.ServiceOptions) error {
	go t.poll(ctx)
	return nil
}

func (t *Tracker) ServiceShutdown() error {
	t.mu.Lock()
	defer t.mu.Unlock()
	now := wallNow()
	err := t.pauseIfIdle(now, now)
	if err == nil && t.running != nil {
		err = t.finish(now)
	}
	return errors.Join(err, t.store.db.Close())
}

func (t *Tracker) poll(ctx context.Context) {
	ticker := time.NewTicker(pollInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		now := wallNow()
		lastInput, err := lastInputTime(now)
		if err == nil {
			err = t.tick(now, lastInput)
		}
		if err != nil {
			slog.Error("poll", "error", err)
		}
	}
}

func (t *Tracker) tick(now, lastInput time.Time) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	if err := t.pauseIfIdle(now, lastInput); err != nil {
		return err
	}
	if t.idle != nil && !t.idle.returned && now.Sub(lastInput) < returnWindow {
		t.idle.returned = true
		if t.settings.AutoResume {
			return t.start(t.idle.task, now)
		}
		go t.onReturn()
	}
	// Refreshing while stopped too lets the totals roll over at midnight.
	if now.Sub(t.lastRefresh) >= refreshInterval {
		if t.running != nil {
			if err := t.store.heartbeat(t.running.ID, now); err != nil {
				return err
			}
		}
		t.lastRefresh = now
		t.notify()
	}
	return nil
}

func (t *Tracker) notify() {
	select {
	case t.changed <- struct{}{}:
	default:
	}
}

// The helpers below expect mu to be held.

// pauseIfIdle also has to run before every user action: after a wake-up the
// user may act before the next poll, and the slept time must not be counted.
func (t *Tracker) pauseIfIdle(now, lastInput time.Time) error {
	since, idle := idleSince(now, t.lastPoll, lastInput, t.settings.IdleMinutes)
	if idle && t.running != nil {
		pause := &idlePause{
			sessionID: t.running.ID,
			task:      t.running.Task,
			since:     max(since.UnixMilli(), t.running.Start),
		}
		if err := t.finish(since); err != nil {
			return err
		}
		t.idle = pause
	}
	t.lastPoll = now
	return nil
}

func (t *Tracker) start(task string, now time.Time) error {
	task = strings.TrimSpace(task)
	if t.running != nil {
		if t.running.Task == task {
			return nil
		}
		if err := t.finish(now); err != nil {
			return err
		}
	}
	session, err := t.store.insert(Session{Task: task, Start: now.UnixMilli()}, now)
	if err != nil {
		return err
	}
	t.running = &session
	t.idle = nil
	t.notify()
	return nil
}

func (t *Tracker) finish(end time.Time) error {
	session := *t.running
	session.End = end.UnixMilli()
	var err error
	if session.End > session.Start {
		err = t.store.update(session, end)
	} else {
		err = t.store.delete(session.ID)
	}
	if err != nil {
		return err
	}
	t.running = nil
	t.notify()
	return nil
}

// validate checks the times of a session about to be written. An end of 0 means
// it runs until now.
func (t *Tracker) validate(session Session, now time.Time) error {
	end := session.End
	if end == 0 {
		end = now.UnixMilli()
	}
	if end > now.UnixMilli() {
		return errors.New("a session cannot end in the future")
	}
	if session.Start <= 0 || session.Start >= end {
		return errors.New("a session must start before it ends")
	}
	neighbours, err := t.store.overlapping(session.Start, end)
	if err != nil {
		return err
	}
	for _, other := range neighbours {
		if other.ID != session.ID {
			return errors.New("the session overlaps another one")
		}
	}
	return nil
}

func (t *Tracker) stop(now time.Time) error {
	if t.idle != nil {
		t.idle = nil
		t.notify()
	}
	if t.running == nil {
		return nil
	}
	return t.finish(now)
}

// Start begins tracking task (which may be empty), ending the running session if its task differs.
func (t *Tracker) Start(task string) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	now := wallNow()
	if err := t.pauseIfIdle(now, now); err != nil {
		return err
	}
	return t.start(task, now)
}

func (t *Tracker) Stop() error {
	t.mu.Lock()
	defer t.mu.Unlock()
	now := wallNow()
	if err := t.pauseIfIdle(now, now); err != nil {
		return err
	}
	return t.stop(now)
}

// Toggle stops the running session, or starts one with the last used task.
func (t *Tracker) Toggle() error {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.toggle(wallNow())
}

func (t *Tracker) toggle(now time.Time) error {
	if err := t.pauseIfIdle(now, now); err != nil {
		return err
	}
	if t.running != nil {
		return t.stop(now)
	}
	task, err := t.store.lastTask()
	if err != nil {
		return err
	}
	return t.start(task, now)
}

// ResumeAfterIdle restarts the task that was paused automatically.
func (t *Tracker) ResumeAfterIdle() error {
	t.mu.Lock()
	defer t.mu.Unlock()
	now := wallNow()
	if err := t.pauseIfIdle(now, now); err != nil {
		return err
	}
	if t.idle == nil {
		return nil
	}
	return t.start(t.idle.task, now)
}

// CountIdleAsWork undoes the idle pause: the paused session runs again with its
// original start. It fails if another session was added inside the pause.
func (t *Tracker) CountIdleAsWork() error {
	t.mu.Lock()
	defer t.mu.Unlock()
	now := wallNow()
	if err := t.pauseIfIdle(now, now); err != nil {
		return err
	}
	if t.idle == nil {
		return errors.New("there is no idle pause to count")
	}
	found, err := t.store.query(`WHERE id = ?`, t.idle.sessionID)
	if err != nil {
		return err
	}
	// The paused session is gone if it had no length or the user deleted it.
	session := Session{Task: t.idle.task, Start: t.idle.since}
	if len(found) > 0 {
		session = found[0]
		session.End = 0
	}
	if err := t.validate(session, now); err != nil {
		return err
	}
	if len(found) > 0 {
		err = t.store.update(session, now)
	} else {
		session, err = t.store.insert(session, now)
	}
	if err != nil {
		return err
	}
	t.running = &session
	t.idle = nil
	t.notify()
	return nil
}

func (t *Tracker) DismissIdle() {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.idle = nil
	t.notify()
}

func (t *Tracker) State() (State, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.state(wallNow())
}

func (t *Tracker) state(now time.Time) (State, error) {
	monday, nextMonday := startOfWeek(now, 0), startOfWeek(now, 1)
	sessions, err := t.store.overlapping(monday.UnixMilli(), nextMonday.UnixMilli())
	if err != nil {
		return State{}, err
	}
	state := State{
		TodaySeconds: totalSeconds(sessions, startOfDay(now, 0), startOfDay(now, 1), now),
		WeekSeconds:  totalSeconds(sessions, monday, nextMonday, now),
		AsOf:         now.UnixMilli(),
		HotkeyError:  t.hotkeyError,
		Language:     t.settings.Language,
	}
	if t.running != nil {
		state.Running = true
		state.SessionID = t.running.ID
		state.Task = t.running.Task
		state.StartedAt = t.running.Start
	}
	if t.idle != nil {
		state.IdlePaused = true
		state.IdleTask = t.idle.task
		state.IdleSince = t.idle.since
	}
	return state, nil
}

// WeekSummary covers Monday to Sunday; 0 is the current week, -1 the previous one.
func (t *Tracker) WeekSummary(offsetWeeks int) (WeekSummary, error) {
	now := wallNow()
	monday, nextMonday := startOfWeek(now, offsetWeeks), startOfWeek(now, offsetWeeks+1)
	sessions, err := t.store.overlapping(monday.UnixMilli(), nextMonday.UnixMilli())
	if err != nil {
		return WeekSummary{}, err
	}
	return summarizeWeek(sessions, monday, now), nil
}

// DaySummary takes a local date as YYYY-MM-DD.
func (t *Tracker) DaySummary(date string) (DaySummary, error) {
	day, err := time.ParseInLocation(dateLayout, date, time.Local)
	if err != nil {
		return DaySummary{}, err
	}
	now, nextDay := wallNow(), startOfDay(day, 1)
	sessions, err := t.store.overlapping(day.UnixMilli(), nextDay.UnixMilli())
	if err != nil {
		return DaySummary{}, err
	}
	return DaySummary{
		Date:         date,
		Tasks:        taskTotals(sessions, day, nextDay, now),
		Sessions:     sessions,
		TotalSeconds: totalSeconds(sessions, day, nextDay, now),
	}, nil
}

// RecentTasks returns up to 20 distinct task names, most recently used first.
func (t *Tracker) RecentTasks() ([]string, error) {
	return t.store.recentTasks()
}

func (t *Tracker) DeleteSession(id int64) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	if err := t.store.delete(id); err != nil {
		return err
	}
	if t.running != nil && t.running.ID == id {
		t.running = nil
	}
	t.notify()
	return nil
}

// AddSession records finished work after the fact; start and end are Unix milliseconds.
func (t *Tracker) AddSession(task string, start, end int64) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	if end == 0 {
		return errNeedsEnd
	}
	now := wallNow()
	session := Session{Task: strings.TrimSpace(task), Start: start, End: end}
	if err := t.validate(session, now); err != nil {
		return err
	}
	if _, err := t.store.insert(session, now); err != nil {
		return err
	}
	t.notify()
	return nil
}

// UpdateSession takes Unix milliseconds. An end of 0 keeps the running session
// running and is rejected for any other session.
func (t *Tracker) UpdateSession(id int64, task string, start, end int64) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	now := wallNow()
	isRunning := t.running != nil && t.running.ID == id
	if end == 0 && !isRunning {
		return errNeedsEnd
	}
	if _, err := t.store.session(id); err != nil {
		return err
	}
	updated := Session{ID: id, Task: strings.TrimSpace(task), Start: start, End: end}
	if err := t.validate(updated, now); err != nil {
		return err
	}
	if err := t.store.update(updated, now); err != nil {
		return err
	}
	if isRunning {
		t.running = &updated
		if end != 0 {
			t.running = nil
		}
	}
	t.notify()
	return nil
}

func (t *Tracker) GetSettings() (Settings, error) {
	t.mu.Lock()
	settings := t.settings
	t.mu.Unlock()
	// The registry is the source of truth: the entry can be removed outside the app.
	var err error
	settings.StartWithWindows, err = t.app.Autostart.IsEnabled()
	return settings, err
}

// SaveSettings changes nothing and returns an error if the hotkey is invalid
// or already taken by another application.
func (t *Tracker) SaveSettings(settings Settings) (err error) {
	hotkey, err := normalizeHotkey(settings.Hotkey)
	if err != nil {
		return err
	}
	settings.Hotkey = hotkey
	if settings.IdleMinutes < 0 || settings.IdleMinutes > maxIdleMinutes {
		return fmt.Errorf("idle minutes must be between 0 and %d", maxIdleMinutes)
	}
	if _, ok := trayTexts[settings.Language]; !ok {
		return fmt.Errorf("unknown language %q", settings.Language)
	}

	t.saveMu.Lock()
	defer t.saveMu.Unlock()
	oldHotkey := t.boundHotkey
	if err := t.bindHotkey(hotkey); err != nil {
		return err
	}
	defer func() {
		if err != nil && oldHotkey != "" {
			err = errors.Join(err, t.bindHotkey(oldHotkey))
		}
	}()

	autostart, err := t.app.Autostart.IsEnabled()
	if err != nil {
		return err
	}
	if autostart != settings.StartWithWindows {
		set := t.app.Autostart.Disable
		if settings.StartWithWindows {
			set = t.app.Autostart.Enable
		}
		if err := set(); err != nil {
			return err
		}
	}

	t.mu.Lock()
	defer t.mu.Unlock()
	if err := t.store.saveSettings(settings); err != nil {
		return err
	}
	t.settings = settings
	t.hotkeyError = ""
	t.notify()
	return nil
}

// bindSavedHotkey runs once the app is up, because only then does Wails report
// a taken combination to the caller.
func (t *Tracker) bindSavedHotkey() {
	t.saveMu.Lock()
	defer t.saveMu.Unlock()
	t.mu.Lock()
	hotkey := t.settings.Hotkey
	t.mu.Unlock()
	err := t.bindHotkey(hotkey)
	if err == nil {
		return
	}
	slog.Error("bind hotkey", "error", err)
	t.mu.Lock()
	defer t.mu.Unlock()
	t.hotkeyError = err.Error()
	t.notify()
}

// bindHotkey expects saveMu to be held. The old hotkey is released only after
// the new one is registered, so a failure leaves the old one working.
func (t *Tracker) bindHotkey(hotkey string) error {
	if hotkey == t.boundHotkey {
		return nil
	}
	err := t.app.GlobalShortcut.Register(hotkey, func() {
		if err := t.Toggle(); err != nil {
			slog.Error("hotkey toggle", "error", err)
		}
	})
	if err != nil {
		return err
	}
	old := t.boundHotkey
	t.boundHotkey = hotkey
	if old != "" {
		return t.app.GlobalShortcut.Unregister(old)
	}
	return nil
}
