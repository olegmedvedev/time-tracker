package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	_ "modernc.org/sqlite"
)

const schema = `
CREATE TABLE IF NOT EXISTS sessions (
	id           INTEGER PRIMARY KEY AUTOINCREMENT,
	task         TEXT    NOT NULL,
	started_at   INTEGER NOT NULL,
	ended_at     INTEGER,
	heartbeat_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_started_at ON sessions (started_at);
CREATE TABLE IF NOT EXISTS settings (
	key   TEXT PRIMARY KEY,
	value TEXT NOT NULL
);`

const settingsKey = "settings"

// store keeps all timestamps as Unix milliseconds, i.e. in UTC.
type store struct {
	db *sql.DB
}

func openStore(path string) (*store, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(schema); err != nil {
		db.Close()
		return nil, fmt.Errorf("open %s: %w", path, err)
	}
	return &store{db}, nil
}

// closeDangling ends a session left open by a crash at its last heartbeat.
func (s *store) closeDangling() error {
	_, err := s.db.Exec(`
		UPDATE sessions SET ended_at = heartbeat_at WHERE ended_at IS NULL;
		DELETE FROM sessions WHERE ended_at <= started_at;`)
	return err
}

// insert ignores session.ID and returns the session with the assigned one.
func (s *store) insert(session Session, now time.Time) (Session, error) {
	res, err := s.db.Exec(`INSERT INTO sessions (task, started_at, ended_at, heartbeat_at) VALUES (?, ?, ?, ?)`,
		session.Task, session.Start, nullableEnd(session), now.UnixMilli())
	if err != nil {
		return Session{}, err
	}
	session.ID, err = res.LastInsertId()
	return session, err
}

func nullableEnd(session Session) sql.NullInt64 {
	return sql.NullInt64{Int64: session.End, Valid: session.End != 0}
}

func (s *store) heartbeat(id int64, now time.Time) error {
	_, err := s.db.Exec(`UPDATE sessions SET heartbeat_at = ? WHERE id = ?`, now.UnixMilli(), id)
	return err
}

func (s *store) update(session Session, now time.Time) error {
	_, err := s.db.Exec(`UPDATE sessions SET task = ?, started_at = ?, ended_at = ?, heartbeat_at = ? WHERE id = ?`,
		session.Task, session.Start, nullableEnd(session), now.UnixMilli(), session.ID)
	return err
}

func (s *store) delete(id int64) error {
	_, err := s.db.Exec(`DELETE FROM sessions WHERE id = ?`, id)
	return err
}

func (s *store) session(id int64) (Session, error) {
	found, err := s.query(`WHERE id = ?`, id)
	if err != nil {
		return Session{}, err
	}
	if len(found) == 0 {
		return Session{}, fmt.Errorf("session %d not found", id)
	}
	return found[0], nil
}

// overlapping returns the sessions that share any time with [from, to).
func (s *store) overlapping(from, to int64) ([]Session, error) {
	return s.query(`WHERE started_at < ? AND (ended_at IS NULL OR ended_at > ?) ORDER BY started_at`, to, from)
}

func (s *store) query(where string, args ...any) ([]Session, error) {
	rows, err := s.db.Query(`SELECT id, task, started_at, COALESCE(ended_at, 0) FROM sessions `+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	sessions := []Session{}
	for rows.Next() {
		var session Session
		if err := rows.Scan(&session.ID, &session.Task, &session.Start, &session.End); err != nil {
			return nil, err
		}
		sessions = append(sessions, session)
	}
	return sessions, rows.Err()
}

func (s *store) lastTask() (string, error) {
	var task string
	err := s.db.QueryRow(`SELECT task FROM sessions ORDER BY started_at DESC LIMIT 1`).Scan(&task)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return task, err
}

func (s *store) recentTasks() ([]string, error) {
	rows, err := s.db.Query(`SELECT task FROM sessions WHERE task <> '' GROUP BY task ORDER BY MAX(started_at) DESC LIMIT 20`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	tasks := []string{}
	for rows.Next() {
		var task string
		if err := rows.Scan(&task); err != nil {
			return nil, err
		}
		tasks = append(tasks, task)
	}
	return tasks, rows.Err()
}

func (s *store) loadSettings() (Settings, error) {
	settings := defaultSettings
	settings.Language = systemLanguage()
	var raw string
	err := s.db.QueryRow(`SELECT value FROM settings WHERE key = ?`, settingsKey).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return settings, nil
	}
	if err != nil {
		return settings, err
	}
	return settings, json.Unmarshal([]byte(raw), &settings)
}

func (s *store) saveSettings(settings Settings) error {
	raw, err := json.Marshal(settings)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(`INSERT INTO settings (key, value) VALUES (?, ?)
		ON CONFLICT (key) DO UPDATE SET value = excluded.value`, settingsKey, string(raw))
	return err
}
