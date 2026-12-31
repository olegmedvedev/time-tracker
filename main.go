package main

import (
	"embed"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
	"golang.org/x/sys/windows"
)

const (
	appTitle     = "Time Tracker"
	windowWidth  = 400
	windowHeight = 620
)

//go:embed all:frontend/dist
var assets embed.FS

func init() {
	application.RegisterEvent[State]("tracker:state")
}

func main() {
	if err := run(); err != nil {
		// A windowsgui binary has no console to print to.
		text, _ := windows.UTF16PtrFromString(err.Error())
		title, _ := windows.UTF16PtrFromString(appTitle)
		windows.MessageBox(0, text, title, windows.MB_OK|windows.MB_ICONERROR)
		os.Exit(1)
	}
}

func run() error {
	dir, err := dataDir()
	if err != nil {
		return err
	}

	var window *application.WebviewWindow
	app := application.New(application.Options{
		Name:        "time-tracker",
		Description: "Personal time tracker",
		Assets:      application.AssetOptions{Handler: application.AssetFileServerFS(assets)},
		Windows: application.WindowsOptions{
			DisableQuitOnLastWindowClosed: true,
			WebviewUserDataPath:           filepath.Join(dir, "webview"),
		},
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID: "com.local.time-tracker",
			OnSecondInstanceLaunch: func(application.SecondInstanceData) {
				if window != nil {
					showWindow(window)
				}
			},
		},
	})

	// Only after application.New, which exits a second instance: opening the
	// store closes unfinished sessions, including one the first instance is running.
	store, err := openStore(filepath.Join(dir, "data.db"))
	if err != nil {
		return err
	}
	tracker, err := newTracker(store, wallNow())
	if err != nil {
		return err
	}
	tracker.app = app
	tracker.onReturn = func() { showWindow(window) }
	app.RegisterService(application.NewService(tracker))

	window = app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:  appTitle,
		Width:  windowWidth,
		Height: windowHeight,
		// Windows can move the window to a monitor with another DPI at a size that
		// is already scaled, e.g. when a display reconnects. Wails then scales it
		// again, and the wrong size would stick. The limits are applied per DPI.
		MinWidth:            windowWidth,
		MaxWidth:            windowWidth,
		MinHeight:           windowHeight,
		MaxHeight:           windowHeight,
		DisableResize:       true,
		MaximiseButtonState: application.ButtonDisabled,
		Hidden:              true,
		URL:                 "/",
	})
	window.RegisterHook(events.Common.WindowClosing, func(e *application.WindowEvent) {
		window.Hide()
		e.Cancel()
	})

	updateTray := newTray(app, window, tracker)
	app.Event.OnApplicationEvent(events.Common.ApplicationStarted, func(*application.ApplicationEvent) {
		tracker.bindSavedHotkey()
		tracker.notify()
		for range tracker.changed {
			state, err := tracker.State()
			if err != nil {
				slog.Error("read state", "error", err)
				continue
			}
			app.Event.Emit("tracker:state", state)
			updateTray(state)
		}
	})

	return app.Run()
}

// newTray returns a function that syncs the tray with the tracker state.
func newTray(app *application.App, window *application.WebviewWindow, tracker *Tracker) func(State) {
	stoppedIcon, runningIcon := trayIcon(false), trayIcon(true)

	menu := app.NewMenu()
	toggleItem := menu.Add("").OnClick(func(*application.Context) {
		if err := tracker.Toggle(); err != nil {
			slog.Error("tray toggle", "error", err)
		}
	})
	openItem := menu.Add("").OnClick(func(*application.Context) { showWindow(window) })
	menu.AddSeparator()
	quitItem := menu.Add("").OnClick(func(*application.Context) { app.Quit() })

	tray := app.SystemTray.New()
	tray.SetMenu(menu)
	tray.OnClick(func() {
		if window.IsVisible() && !window.IsMinimised() {
			window.Hide()
		} else {
			showWindow(window)
		}
	})

	var shown State
	update := func(state State) {
		tray.SetTooltip(tooltip(state))
		if state.Running == shown.Running && state.Language == shown.Language {
			return
		}
		shown = state
		text := trayTexts[state.Language]
		label, icon := text.start, stoppedIcon
		if state.Running {
			label, icon = text.stop, runningIcon
		}
		tray.SetIcon(icon)
		toggleItem.SetLabel(label)
		openItem.SetLabel(text.open)
		quitItem.SetLabel(text.quit)
		menu.Update()
	}
	update(State{Language: tracker.settings.Language})
	return update
}

func tooltip(state State) string {
	text := trayTexts[state.Language]
	status := text.stopped
	switch {
	case state.Running && state.Task != "":
		status = state.Task
	case state.Running:
		status = text.running
	case state.IdlePaused:
		status = text.paused
	}
	const maxStatus = 80 // Windows cuts tooltips at 127 characters; keep room for the total.
	if runes := []rune(status); len(runes) > maxStatus {
		status = string(runes[:maxStatus]) + "…"
	}
	minutes := state.TodaySeconds / 60
	return fmt.Sprintf("%s: %s\n"+text.today, appTitle, status, minutes/60, minutes%60)
}

func showWindow(window *application.WebviewWindow) {
	window.Show()
	// Windows denies focus to a background process, so without the topmost
	// toggle the resume prompt could open behind the active window.
	window.SetAlwaysOnTop(true)
	window.SetAlwaysOnTop(false)
	window.Focus()
}
