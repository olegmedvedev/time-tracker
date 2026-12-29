# time-tracker

A small Windows tray app that tracks how long you work per day and per week, optionally per task.

- Lives in the system tray; start and stop with a global hotkey (`Ctrl+Alt+T` by default).
- Pauses automatically after a few minutes of inactivity or when the PC sleeps, and asks whether to resume when you are back.
- Day and week totals, per-task breakdown, editable session list, manual entries.
- Data stays local in `%APPDATA%\time-tracker\data.db` (SQLite).
- Interface in English and Russian, light and dark themes.

Built with Go, [Wails v3](https://v3.wails.io) and React.

## Build

Requires Go 1.26+, Node.js and the Wails CLI:

```
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.2.0
wails3 build
```

The executable is written to `bin\time-tracker.exe`. It starts hidden in the tray.

## Develop

```
wails3 dev -config ./build/config.yml -port 9245
```

Quit the running app from the tray first: dev and production builds share the single-instance lock and the database.

## Test

```
go test ./...
cd frontend && npm run check
```
