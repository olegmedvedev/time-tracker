import { useEffect, useState, type FormEvent } from "react";
import { Events } from "@wailsio/runtime";
import { Tracker, type Settings, type State } from "../bindings/time-tracker";
import { SettingsView } from "./Settings";
import { TASKS_DATALIST, errorText, taskLabel, timeOfDay } from "./shared";
import { WeekView } from "./Week";
import { dateKey, formatClock, formatDuration, liveSeconds } from "./time";

type View = "now" | "week" | "settings";

function useNow(ticking: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  return now;
}

export default function App() {
  const [state, setState] = useState<State | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [recent, setRecent] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("now");
  const [weekOffset, setWeekOffset] = useState(0);
  const [day, setDay] = useState<string | null>(null);
  // The idle prompt shows how long the user has been away, so it ticks too.
  const now = useNow((state?.running || state?.idlePaused) ?? false);

  const onError = (e: unknown) => setError(errorText(e));

  useEffect(() => {
    Tracker.State().then(setState, onError);
    Tracker.GetSettings().then(setSettings, onError);
    return Events.On("tracker:state", (event) => setState(event.data));
  }, []);

  const sessionKey = state && `${state.running}:${state.sessionId}`;
  useEffect(() => {
    // Go encodes an empty list as null.
    if (sessionKey) Tracker.RecentTasks().then((tasks) => setRecent(tasks ?? []), onError);
  }, [sessionKey]);

  if (!state || !recent) {
    return <main className="app">{error && <ErrorBar text={error} onClose={() => setError("")} />}</main>;
  }

  const showWeek = (offset: number, selectedDay: string | null) => {
    setWeekOffset(offset);
    setDay(selectedDay);
    setView("week");
  };

  return (
    <main className="app">
      <header className="topbar">
        <nav className="segmented" aria-label="Разделы">
          <button aria-pressed={view === "now"} onClick={() => setView("now")}>
            Сейчас
          </button>
          <button aria-pressed={view === "week"} onClick={() => showWeek(0, null)}>
            Неделя
          </button>
        </nav>
        <button
          className="icon-button"
          aria-label="Настройки"
          title="Настройки"
          aria-pressed={view === "settings"}
          onClick={() => setView(view === "settings" ? "now" : "settings")}
        >
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
            <path d="M3 6h7m4 0h3M3 14h3m4 0h7" />
            <circle cx="12" cy="6" r="2" />
            <circle cx="8" cy="14" r="2" />
          </svg>
        </button>
      </header>

      {state.idlePaused && <IdlePrompt state={state} now={now} onError={onError} />}
      {error && <ErrorBar text={error} onClose={() => setError("")} />}

      {view === "now" && (
        <NowView
          state={state}
          now={now}
          recent={recent}
          hotkey={settings?.hotkey ?? ""}
          onError={onError}
          onOpenToday={() => showWeek(0, dateKey(Date.now()))}
          onOpenWeek={() => showWeek(0, null)}
        />
      )}
      {view === "week" && (
        <WeekView
          state={state}
          now={now}
          offset={weekOffset}
          day={day}
          onNavigate={(offset, selectedDay) => {
            setWeekOffset(offset);
            setDay(selectedDay);
          }}
          onError={onError}
        />
      )}
      {view === "settings" && settings && (
        <SettingsView settings={settings} hotkeyError={state.hotkeyError} onSaved={setSettings} />
      )}

      <datalist id={TASKS_DATALIST}>
        {recent.map((task) => (
          <option key={task} value={task} />
        ))}
      </datalist>
    </main>
  );
}

function ErrorBar({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <div className="error-bar" role="alert">
      <span>{text}</span>
      <button className="icon-button" aria-label="Скрыть ошибку" onClick={onClose}>
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
          <path d="M5 5l10 10M15 5L5 15" />
        </svg>
      </button>
    </div>
  );
}

function IdlePrompt({ state, now, onError }: { state: State; now: number; onError: (e: unknown) => void }) {
  return (
    <section className="idle" role="alertdialog" aria-labelledby="idle-title" aria-describedby="idle-text">
      <p id="idle-title" className="idle-title">
        Вас не было {formatDuration((now - state.idleSince) / 1000)}
      </p>
      <p id="idle-text" className="idle-text">
        Таймер на паузе с {timeOfDay.format(state.idleSince)}. Продолжить
        {state.idleTask ? <> «{state.idleTask}»</> : " работу"}?
      </p>
      <div className="idle-actions">
        <button className="button primary" autoFocus onClick={() => Tracker.ResumeAfterIdle().catch(onError)}>
          Продолжить
        </button>
        <button className="button" onClick={() => Tracker.DismissIdle().catch(onError)}>
          Не нужно
        </button>
        <button className="button wide" onClick={() => Tracker.CountIdleAsWork().catch(onError)}>
          Засчитать отсутствие как работу
        </button>
      </div>
    </section>
  );
}

function NowView(props: {
  state: State;
  now: number;
  recent: string[];
  hotkey: string;
  onError: (e: unknown) => void;
  onOpenToday: () => void;
  onOpenWeek: () => void;
}) {
  const { state, now, recent, onError } = props;
  const [draft, setDraft] = useState(state.running ? state.task : recent[0] ?? "");

  useEffect(() => {
    if (state.running) setDraft(state.task);
  }, [state.running, state.sessionId, state.task]);

  const task = draft.trim();
  const switching = state.running && task !== state.task;
  const start = (name: string) => Tracker.Start(name).catch(onError);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!state.running || switching) start(task);
  };

  const elapsed = state.running ? formatClock((now - state.startedAt) / 1000) : "0:00:00";
  const suggestions = recent.filter((name) => name !== (state.running ? state.task : task)).slice(0, 4);

  return (
    <div className="view">
      <form className={state.running ? "hero running" : "hero"} onSubmit={submit}>
        <p className="status">
          <span className="dot" aria-hidden="true" />
          {state.running
            ? `Идёт с ${timeOfDay.format(state.startedAt)}`
            : state.idlePaused
              ? "На паузе"
              : "Остановлен"}
        </p>
        <p className="timer" role="timer" aria-label={`Текущая сессия: ${elapsed}`}>
          {elapsed.slice(0, -3)}
          <span className="timer-seconds">{elapsed.slice(-3)}</span>
        </p>
        <input
          className="input"
          aria-label="Задача"
          placeholder="Над чем работаете? (необязательно)"
          list={TASKS_DATALIST}
          value={draft}
          maxLength={200}
          spellCheck={false}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
        />
        <div className="row">
          {state.running && !switching ? (
            <button type="button" className="button stop big" onClick={() => Tracker.Stop().catch(onError)}>
              Стоп
            </button>
          ) : (
            <button type="submit" className="button primary big">
              {switching ? "Переключить задачу" : "Старт"}
            </button>
          )}
          {switching && (
            <button type="button" className="button big narrow" onClick={() => Tracker.Stop().catch(onError)}>
              Стоп
            </button>
          )}
        </div>
      </form>

      <div className="tiles">
        <button className="tile" onClick={props.onOpenToday}>
          <span className="tile-label">Сегодня</span>
          <span className="tile-value">
            {formatDuration(liveSeconds(state.todaySeconds, state.asOf, now, state.running))}
          </span>
        </button>
        <button className="tile" onClick={props.onOpenWeek}>
          <span className="tile-label">Неделя</span>
          <span className="tile-value">
            {formatDuration(liveSeconds(state.weekSeconds, state.asOf, now, state.running))}
          </span>
        </button>
      </div>

      {suggestions.length > 0 && (
        <section aria-label="Недавние задачи">
          <h2 className="section-title">{state.running ? "Переключиться" : "Недавние"}</h2>
          <div className="chips">
            {suggestions.map((name) => (
              <button key={name} className="chip" title={taskLabel(name)} onClick={() => start(name)}>
                {taskLabel(name)}
              </button>
            ))}
          </div>
        </section>
      )}

      <footer className="hint">
        {state.hotkeyError ? (
          <span className="warning">Горячая клавиша не работает, см. настройки</span>
        ) : (
          props.hotkey && (
            <>
              <kbd>{props.hotkey}</kbd> старт / стоп из любого окна
            </>
          )
        )}
      </footer>
    </div>
  );
}
