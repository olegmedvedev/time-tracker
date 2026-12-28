package main

import (
	"fmt"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

const defaultIdleMinutes = 3

// idleSince decides whether the user has been away and, if so, since when.
// A long gap between polls means the machine slept. That counts as being away
// even with idle detection disabled, or a forgotten timer would run all night.
func idleSince(now, lastPoll, lastInput time.Time, idleMinutes int) (time.Time, bool) {
	threshold := time.Duration(idleMinutes) * time.Minute
	sleepGap := threshold
	if sleepGap == 0 {
		sleepGap = defaultIdleMinutes * time.Minute
	}
	if now.Sub(lastPoll) >= sleepGap {
		return lastPoll, true
	}
	if threshold > 0 && now.Sub(lastInput) >= threshold {
		return lastInput, true
	}
	return time.Time{}, false
}

var (
	procGetLastInputInfo = windows.NewLazySystemDLL("user32.dll").NewProc("GetLastInputInfo")
	procGetTickCount     = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetTickCount")
)

func lastInputTime(now time.Time) (time.Time, error) {
	var info struct{ size, tick uint32 }
	info.size = uint32(unsafe.Sizeof(info))
	if ok, _, err := procGetLastInputInfo.Call(uintptr(unsafe.Pointer(&info))); ok == 0 {
		return time.Time{}, fmt.Errorf("GetLastInputInfo: %w", err)
	}
	tick, _, _ := procGetTickCount.Call()
	// Unsigned 32-bit subtraction survives the tick counter wrapping every 49.7 days.
	idleMillis := uint32(tick) - info.tick
	return now.Add(-time.Duration(idleMillis) * time.Millisecond), nil
}

// wallNow drops the monotonic reading, which stands still while the machine
// sleeps and would hide the gap that idleSince looks for.
func wallNow() time.Time {
	return time.Now().Round(0)
}
