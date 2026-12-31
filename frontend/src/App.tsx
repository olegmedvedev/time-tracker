import { useEffect, useState, type FormEvent } from "react";
import { Events } from "@wailsio/runtime";
import { Tracker, type Settings, type State } from "../bindings/time-tracker";
import { SettingsView } from "./Settings";
import { LangProvider, dictionaries, errorText, useT } from "./i18n";
import { TASKS_DATALIST, WeekView } from "./Week";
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
  // Kept untranslated so that it follows a language switch.
  const [error, setError] = useState<unknown>(null);
  const [view, setView] = useState<View>("now");
  const [weekOffset, setWeekOffset] = useState(0);
  const [day, setDay] = useState<string | null>(null);
  // The idle prompt shows how long the user has been away, so it ticks too.
  const now = useNow((state?.running || state?.idlePaused) ?? false);

  // The backend only ever sends "ru" or "en"; until its first answer arrives
  // the system language decides how a startup error reads.
  const t = dictionaries[(state?.language ?? navigator.language).startsWith("ru") ? "ru" : "en"];
  useEffect(() => {
    document.documentElement.lang = t.lang;
  }, [t]);

  const onError = setError;
  const errorBar = error !== null && <ErrorBar text={errorText(error, t)} onClose={() => setError(null)} />;

  useEffect(() => {
    Tracker.State().then(setState, onError);
    Tracker.GetSettings().then(setSettings, onError);
    return Events.On("tracker:state", (event) => setState(event.data));
  }, []);

  // The prompt fits without scrolling only on "Now", so that is where a new one opens.
  const idlePaused = state?.idlePaused;
  useEffect(() => {
    if (idlePaused) setView("now");
  }, [idlePaused]);

  const sessionKey = state && `${state.running}:${state.sessionId}`;
  useEffect(() => {
    // Go encodes an empty list as null.
    if (sessionKey) Tracker.RecentTasks().then((tasks) => setRecent(tasks ?? []), onError);
  }, [sessionKey]);

  if (!state || !recent) {
    return (
      <LangProvider value={t}>
        <main className="app">{errorBar}</main>
      </LangProvider>
    );
  }

  const showWeek = (offset: number, selectedDay: string | null) => {
    setWeekOffset(offset);
    setDay(selectedDay);
    setView("week");
  };

  return (
    <LangProvider value={t}>
      <main className="app">
        <header className="topbar">
          <nav className="segmented" aria-label={t.sections}>
            <button aria-pressed={view === "now"} onClick={() => setView("now")}>
              {t.now}
            </button>
            <button aria-pressed={view === "week"} onClick={() => showWeek(0, null)}>
              {t.week}
            </button>
          </nav>
          <button
            className="icon-button"
            aria-label={t.settings}
            title={t.settings}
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

        {/* On "Now" the prompt takes the place of the timer card, see NowView. */}
        {state.idlePaused && view !== "now" && <IdlePrompt state={state} now={now} onError={onError} />}
        {errorBar}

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
    </LangProvider>
  );
}

function ErrorBar({ text, onClose }: { text: string; onClose: () => void }) {
  const t = useT();
  return (
    <div className="error-bar" role="alert">
      <span>{text}</span>
      <button className="icon-button" aria-label={t.dismissError} onClick={onClose}>
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
          <path d="M5 5l10 10M15 5L5 15" />
        </svg>
      </button>
    </div>
  );
}

function IdlePrompt({ state, now, onError }: { state: State; now: number; onError: (e: unknown) => void }) {
  const t = useT();
  return (
    <section className="idle" role="alertdialog" aria-labelledby="idle-title" aria-describedby="idle-text">
      <p id="idle-title" className="idle-title">
        {t.idleTitle(formatDuration((now - state.idleSince) / 1000, t.lang))}
      </p>
      <p id="idle-text" className="idle-text" title={t.idleText(t.timeOfDay.format(state.idleSince), state.idleTask)}>
        {t.idleText(t.timeOfDay.format(state.idleSince), state.idleTask)}
      </p>
      <div className="idle-actions">
        <button className="button primary" autoFocus onClick={() => Tracker.ResumeAfterIdle().catch(onError)}>
          {t.resume}
        </button>
        <button className="button" onClick={() => Tracker.DismissIdle().catch(onError)}>
          {t.dismissIdle}
        </button>
        <button className="button wide" onClick={() => Tracker.CountIdleAsWork().catch(onError)}>
          {t.countAway}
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
  const t = useT();
  const taskLabel = (name: string) => name || t.noTask;
  const [draft, setDraft] = useState(state.running ? state.task : (recent[0] ?? ""));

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
      {/* Showing both would not fit the window, and the paused timer card says nothing the prompt does not. */}
      {state.idlePaused ? (
        <IdlePrompt state={state} now={now} onError={onError} />
      ) : (
        <form className={state.running ? "hero running" : "hero"} onSubmit={submit}>
          <p className="status">
            <span className="dot" aria-hidden="true" />
            {state.running ? t.runningSince(t.timeOfDay.format(state.startedAt)) : t.stopped}
          </p>
          <p className="timer" role="timer" aria-label={t.currentSession(elapsed)}>
            {elapsed.slice(0, -3)}
            <span className="timer-seconds">{elapsed.slice(-3)}</span>
          </p>
          <input
            className="input"
            aria-label={t.task}
            placeholder={t.taskPlaceholder}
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
                {t.stop}
              </button>
            ) : (
              <button type="submit" className="button primary big">
                {switching ? t.switchTask : t.start}
              </button>
            )}
            {switching && (
              <button type="button" className="button big narrow" onClick={() => Tracker.Stop().catch(onError)}>
                {t.stop}
              </button>
            )}
          </div>
        </form>
      )}

      <div className="tiles">
        <button className="tile" onClick={props.onOpenToday}>
          <span className="tile-label">{t.today}</span>
          <span className="tile-value">
            {formatDuration(liveSeconds(state.todaySeconds, state.asOf, now, state.running), t.lang)}
          </span>
        </button>
        <button className="tile" onClick={props.onOpenWeek}>
          <span className="tile-label">{t.week}</span>
          <span className="tile-value">
            {formatDuration(liveSeconds(state.weekSeconds, state.asOf, now, state.running), t.lang)}
          </span>
        </button>
      </div>

      {suggestions.length > 0 && (
        <section aria-label={t.recentTasks}>
          <h2 className="section-title">{state.running ? t.switchTo : t.recent}</h2>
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
          <span className="warning">{t.hotkeyBroken}</span>
        ) : (
          props.hotkey && (
            <>
              <kbd>{props.hotkey}</kbd> {t.hotkeyHint}
            </>
          )
        )}
      </footer>
    </div>
  );
}
