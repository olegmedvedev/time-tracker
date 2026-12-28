package main

import (
	"fmt"
	"regexp"
	"strings"
)

var hotkeyKey = regexp.MustCompile(`^([A-Z0-9]|F([1-9]|1[0-9]|2[0-4]))$`)

// normalizeHotkey turns user input into a canonical "Ctrl+Alt+Shift+Key" form,
// so equal combinations compare equal. Ctrl or Alt is required: a system-wide
// hotkey on a bare or shifted key would swallow normal typing.
func normalizeHotkey(input string) (string, error) {
	parts := strings.Split(input, "+")
	var ctrl, alt, shift bool
	for _, part := range parts[:len(parts)-1] {
		switch strings.ToLower(strings.TrimSpace(part)) {
		case "ctrl", "control":
			ctrl = true
		case "alt":
			alt = true
		case "shift":
			shift = true
		default:
			return "", fmt.Errorf("hotkey %q: unknown modifier %q", input, part)
		}
	}
	if !ctrl && !alt {
		return "", fmt.Errorf("hotkey %q must include Ctrl or Alt", input)
	}
	key := strings.ToUpper(strings.TrimSpace(parts[len(parts)-1]))
	if !hotkeyKey.MatchString(key) {
		return "", fmt.Errorf("hotkey %q must end with a letter, a digit or F1-F24", input)
	}

	var out strings.Builder
	if ctrl {
		out.WriteString("Ctrl+")
	}
	if alt {
		out.WriteString("Alt+")
	}
	if shift {
		out.WriteString("Shift+")
	}
	return out.String() + key, nil
}
