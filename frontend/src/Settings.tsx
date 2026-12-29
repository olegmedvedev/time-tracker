import { useState, type FormEvent, type KeyboardEvent } from "react";
import { Tracker, type Settings } from "../bindings/time-tracker";
import { errorText, languageNames, useT } from "./i18n";
import { hotkeyFromEvent, type Lang } from "./time";

export function SettingsView(props: {
  settings: Settings;
  hotkeyError: string;
  onSaved: (settings: Settings) => void;
}) {
  const [form, setForm] = useState(props.settings);
  const [idleMinutes, setIdleMinutes] = useState(String(props.settings.idleMinutes));
  const t = useT();
  // Kept untranslated: saving may switch the language of this very screen.
  const [status, setStatus] = useState<{ error?: unknown } | null>(null);

  const change = (patch: Partial<Settings>) => {
    setForm({ ...form, ...patch });
    setStatus(null);
  };

  // The field stays a normal text input; a pressed combination just fills it in.
  const captureHotkey = (e: KeyboardEvent) => {
    const hotkey = hotkeyFromEvent(e.nativeEvent);
    if (!hotkey) return;
    e.preventDefault();
    change({ hotkey });
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await Tracker.SaveSettings({ ...form, idleMinutes: Number(idleMinutes) });
      // Read back: the backend normalizes the hotkey spelling.
      const saved = await Tracker.GetSettings();
      props.onSaved(saved);
      setForm(saved);
      setIdleMinutes(String(saved.idleMinutes));
      setStatus({});
    } catch (error) {
      setStatus({ error });
    }
  };

  return (
    <form className="view settings" onSubmit={save}>
      <h1 className="page-title">{t.settings}</h1>

      <label className="field">
        <span>{t.idlePause}</span>
        <span className="inline">
          <input
            className="input short"
            type="number"
            min={0}
            max={1440}
            step={1}
            required
            value={idleMinutes}
            aria-describedby="idle-hint"
            onChange={(e) => {
              setIdleMinutes(e.target.value);
              setStatus(null);
            }}
          />
          {t.minutes}
        </span>
        <small id="idle-hint">{t.idleHint}</small>
      </label>

      <label className="switch">
        <input
          type="checkbox"
          role="switch"
          checked={form.autoResume}
          onChange={(e) => change({ autoResume: e.target.checked })}
        />
        <span>
          {t.autoResume}
          <small>{t.autoResumeHint}</small>
        </span>
      </label>

      <label className="field">
        <span>{t.hotkey}</span>
        <input
          className="input"
          value={form.hotkey}
          spellCheck={false}
          required
          aria-describedby="hotkey-hint"
          onKeyDown={captureHotkey}
          onChange={(e) => change({ hotkey: e.target.value })}
        />
        <small id="hotkey-hint">{t.hotkeyFormat}</small>
        {props.hotkeyError && (
          <small className="warning" role="alert">
            {t.hotkeyInactive(errorText(props.hotkeyError, t))}
          </small>
        )}
      </label>

      <label className="switch">
        <input
          type="checkbox"
          role="switch"
          checked={form.startWithWindows}
          onChange={(e) => change({ startWithWindows: e.target.checked })}
        />
        <span>{t.startWithWindows}</span>
      </label>

      <div className="setting-row" role="group" aria-label={t.language}>
        <span>{t.language}</span>
        <span className="segmented">
          {(Object.keys(languageNames) as Lang[]).map((lang) => (
            <button
              key={lang}
              type="button"
              lang={lang}
              aria-pressed={form.language === lang}
              onClick={() => change({ language: lang })}
            >
              {languageNames[lang]}
            </button>
          ))}
        </span>
      </div>

      <div className="row settings-actions">
        <button type="submit" className="button primary">
          {t.save}
        </button>
        {status &&
          ("error" in status ? (
            <span className="form-error" role="alert">
              {errorText(status.error, t)}
            </span>
          ) : (
            <span className="saved" role="status">
              {t.saved}
            </span>
          ))}
      </div>
    </form>
  );
}
