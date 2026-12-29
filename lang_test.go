package main

import (
	"reflect"
	"testing"
)

func TestChooseLanguage(t *testing.T) {
	for _, tt := range []struct {
		preferred []string
		want      string
	}{
		{[]string{"ru-RU", "en-US"}, "ru"},
		{[]string{"ru"}, "ru"},
		{[]string{"en-US", "ru-RU"}, "en"},
		{[]string{"de-DE"}, "en"},
		{[]string{"rue-UA"}, "en"},
		{nil, "en"},
	} {
		if got := chooseLanguage(tt.preferred); got != tt.want {
			t.Errorf("chooseLanguage(%v) = %q, want %q", tt.preferred, got, tt.want)
		}
	}
}

func TestTrayTextsAreComplete(t *testing.T) {
	for language, text := range trayTexts {
		fields := reflect.ValueOf(text)
		for i := range fields.NumField() {
			if fields.Field(i).String() == "" {
				t.Errorf("%s: %s is empty", language, fields.Type().Field(i).Name)
			}
		}
	}
}

func TestTooltip(t *testing.T) {
	const worked = 3*3600 + 5*60
	for _, tt := range []struct {
		state State
		want  string
	}{
		{State{Language: "en", TodaySeconds: worked}, "Time Tracker: stopped\nToday 3h 05m"},
		{State{Language: "ru", TodaySeconds: worked}, "Time Tracker: остановлен\nСегодня 3 ч 05 мин"},
		{State{Language: "ru", Running: true}, "Time Tracker: идёт\nСегодня 0 ч 00 мин"},
		{State{Language: "ru", IdlePaused: true}, "Time Tracker: пауза, нет активности\nСегодня 0 ч 00 мин"},
		{State{Language: "ru", Running: true, Task: "Review"}, "Time Tracker: Review\nСегодня 0 ч 00 мин"},
	} {
		if got := tooltip(tt.state); got != tt.want {
			t.Errorf("got %q, want %q", got, tt.want)
		}
	}
}

func TestLanguageSetting(t *testing.T) {
	tracker, _, _ := testTracker(t)
	if got, want := tracker.settings.Language, systemLanguage(); got != want {
		t.Errorf("default = %q, want the system language %q", got, want)
	}

	// Settings saved by a version without languages have no such key.
	_, err := tracker.store.db.Exec(`INSERT INTO settings (key, value) VALUES (?, '{"idleMinutes":7,"hotkey":"Alt+1"}')`, settingsKey)
	if err != nil {
		t.Fatal(err)
	}
	settings, err := tracker.store.loadSettings()
	if err != nil || settings.IdleMinutes != 7 || settings.Language != systemLanguage() {
		t.Errorf("old settings = %+v, %v", settings, err)
	}

	for language := range trayTexts {
		settings.Language = language
		if err := tracker.store.saveSettings(settings); err != nil {
			t.Fatal(err)
		}
		if got, err := tracker.store.loadSettings(); err != nil || got.Language != language {
			t.Errorf("reloaded = %+v, %v; want language %q", got, err, language)
		}
	}

	for _, language := range []string{"", "de", "RU"} {
		settings.Language = language
		if err := tracker.SaveSettings(settings); err == nil {
			t.Errorf("SaveSettings accepted language %q", language)
		}
	}
}
