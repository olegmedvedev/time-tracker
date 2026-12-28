package main

import "testing"

func TestNormalizeHotkey(t *testing.T) {
	for input, want := range map[string]string{
		"Ctrl+Alt+T":         "Ctrl+Alt+T",
		"alt + control + t":  "Ctrl+Alt+T",
		"Ctrl+Shift+F9":      "Ctrl+Shift+F9",
		"shift+ctrl+alt+f24": "Ctrl+Alt+Shift+F24",
		"Alt+0":              "Alt+0",
	} {
		if got, err := normalizeHotkey(input); err != nil || got != want {
			t.Errorf("normalizeHotkey(%q) = %q, %v; want %q", input, got, err, want)
		}
	}
	for _, input := range []string{"", "T", "F9", "Shift+T", "Ctrl+", "Ctrl+Alt", "Ctrl+F25", "Ctrl+F0", "Foo+Ctrl+T", "Ctrl++T", "Ctrl+Alt+TT"} {
		if got, err := normalizeHotkey(input); err == nil {
			t.Errorf("normalizeHotkey(%q) = %q, want an error", input, got)
		}
	}
}
