import { useState, type FormEvent, type KeyboardEvent } from "react";
import { Tracker, type Settings } from "../bindings/time-tracker";
import { errorText } from "./shared";
import { hotkeyFromEvent } from "./time";

export function SettingsView(props: {
  settings: Settings;
  hotkeyError: string;
  onSaved: (settings: Settings) => void;
}) {
  const [form, setForm] = useState(props.settings);
  const [idleMinutes, setIdleMinutes] = useState(String(props.settings.idleMinutes));
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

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
      setStatus({ ok: true, text: "Сохранено" });
    } catch (err) {
      setStatus({ ok: false, text: errorText(err) });
    }
  };

  return (
    <form className="view settings" onSubmit={save}>
      <h1 className="page-title">Настройки</h1>

      <label className="field">
        <span>Пауза при бездействии</span>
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
          мин
        </span>
        <small id="idle-hint">Сколько ждать без клавиатуры и мыши, прежде чем остановить таймер. 0: не останавливать.</small>
      </label>

      <label className="switch">
        <input
          type="checkbox"
          role="switch"
          checked={form.autoResume}
          onChange={(e) => change({ autoResume: e.target.checked })}
        />
        <span>
          Продолжать автоматически
          <small>Когда вы возвращаетесь, таймер запускается сам, без вопроса.</small>
        </span>
      </label>

      <label className="field">
        <span>Горячая клавиша старт / стоп</span>
        <input
          className="input"
          value={form.hotkey}
          spellCheck={false}
          required
          aria-describedby="hotkey-hint"
          onKeyDown={captureHotkey}
          onChange={(e) => change({ hotkey: e.target.value })}
        />
        <small id="hotkey-hint">Нажмите сочетание с Ctrl или Alt: буква, цифра или F1–F24.</small>
        {props.hotkeyError && (
          <small className="warning" role="alert">
            Сейчас не работает: {props.hotkeyError}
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
        <span>Запускать вместе с Windows</span>
      </label>

      <div className="row settings-actions">
        <button type="submit" className="button primary">
          Сохранить
        </button>
        {status && (
          <span className={status.ok ? "saved" : "form-error"} role={status.ok ? "status" : "alert"}>
            {status.text}
          </span>
        )}
      </div>
    </form>
  );
}
