package main

import (
	"log/slog"
	"strings"

	"golang.org/x/sys/windows"
)

type trayText struct {
	start, stop, open, quit  string
	stopped, running, paused string
	today                    string // hours and minutes
}

// trayTexts also defines the languages that Settings.Language accepts. Errors
// returned to the frontend are not here: it matches their English text.
var trayTexts = map[string]trayText{
	"en": {
		start: "Start", stop: "Stop", open: "Open", quit: "Quit",
		stopped: "stopped", running: "running", paused: "paused while idle",
		today: "Today %dh %02dm",
	},
	"ru": {
		start: "Старт", stop: "Стоп", open: "Открыть", quit: "Выход",
		stopped: "остановлен", running: "идёт", paused: "пауза, нет активности",
		today: "Сегодня %d ч %02d мин",
	},
}

// systemLanguage picks the default for users who have not chosen a language yet.
func systemLanguage() string {
	preferred, err := windows.GetUserPreferredUILanguages(windows.MUI_LANGUAGE_NAME)
	if err != nil {
		slog.Error("read Windows UI language", "error", err)
	}
	return chooseLanguage(preferred)
}

// chooseLanguage takes locale names such as "ru-RU", most preferred first.
func chooseLanguage(preferred []string) string {
	if len(preferred) > 0 {
		if primary, _, _ := strings.Cut(preferred[0], "-"); strings.EqualFold(primary, "ru") {
			return "ru"
		}
	}
	return "en"
}
