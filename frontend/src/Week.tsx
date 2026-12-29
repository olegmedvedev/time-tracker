import { useEffect, useState, type FormEvent } from "react";
import {
  Tracker,
  type DaySummary,
  type Session,
  type State,
  type TaskTotal,
  type WeekSummary,
} from "../bindings/time-tracker";
import { TASKS_DATALIST, errorText, taskLabel, timeOfDay } from "./shared";
import {
  dateKey,
  defaultRange,
  editedDateTime,
  formatDate,
  formatDuration,
  formatHM,
  formatTime,
  liveSeconds,
  parseDateKey,
  parseDateTime,
} from "./time";

const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const dayMonth = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short" });
const fullDay = new Intl.DateTimeFormat("ru", { weekday: "long", day: "numeric", month: "long" });

export function WeekView(props: {
  state: State;
  now: number;
  offset: number;
  day: string | null;
  onNavigate: (offset: number, day: string | null) => void;
  onError: (e: unknown) => void;
}) {
  const { state, now, offset, day, onNavigate, onError } = props;
  const [week, setWeek] = useState<WeekSummary | null>(null);
  const [daySummary, setDaySummary] = useState<DaySummary | null>(null);
  const [editing, setEditing] = useState<{ session: Session; create: boolean } | null>(null);

  // Every state event (a change, or the 30 s refresh) may have moved the numbers.
  useEffect(() => {
    let stale = false;
    Tracker.WeekSummary(offset).then((summary) => stale || setWeek(summary), onError);
    return () => {
      stale = true;
    };
  }, [offset, state.asOf]);

  useEffect(() => {
    setDaySummary(null);
  }, [day]);
  useEffect(() => {
    if (!day) return;
    let stale = false;
    Tracker.DaySummary(day).then((summary) => stale || setDaySummary(summary), onError);
    return () => {
      stale = true;
    };
  }, [day, state.asOf]);

  if (!week?.days) return <div className="view" />;

  const today = dateKey(now);
  const liveToday = liveSeconds(state.todaySeconds, state.asOf, now, state.running);
  const days = week.days.map((d) => (d.date === today ? { ...d, seconds: liveToday } : d));
  const total = offset === 0 ? liveSeconds(state.weekSeconds, state.asOf, now, state.running) : week.totalSeconds;
  // The one-hour floor keeps a day with a few minutes from drawing a full bar.
  const longest = Math.max(...days.map((d) => d.seconds), 3600);
  const range = dayMonth.formatRange(parseDateKey(days[0].date), parseDateKey(days[6].date));

  return (
    <div className="view">
      <div className="week-head">
        <button className="icon-button" aria-label="Предыдущая неделя" onClick={() => onNavigate(offset - 1, null)}>
          <Chevron direction="left" />
        </button>
        <div className="week-title">
          <p className="week-total">{formatDuration(total)}</p>
          <p className="muted">{offset === 0 ? `Эта неделя · ${range}` : offset === -1 ? `Прошлая неделя · ${range}` : range}</p>
        </div>
        <button
          className="icon-button"
          aria-label="Следующая неделя"
          disabled={offset >= 0}
          onClick={() => onNavigate(offset + 1, null)}
        >
          <Chevron direction="right" />
        </button>
      </div>

      <div className="chart" role="group" aria-label="Время по дням">
        {days.map((d, i) => (
          <button
            key={d.date}
            className={d.date === today ? "bar-column today" : "bar-column"}
            aria-pressed={d.date === day}
            aria-label={`${fullDay.format(parseDateKey(d.date))}: ${formatDuration(d.seconds)}`}
            onClick={() => onNavigate(offset, d.date === day ? null : d.date)}
          >
            <span className="bar-value">{d.seconds >= 60 ? formatHM(d.seconds) : ""}</span>
            <span className="bar-track">
              <span className="bar" style={{ height: `${(d.seconds / longest) * 100}%` }} />
            </span>
            <span className="bar-day">{WEEKDAYS[i]}</span>
            <span className="bar-date">{parseDateKey(d.date).getDate()}</span>
          </button>
        ))}
      </div>

      {day ? (
        <>
          <div className="section-head">
            <h2 className="section-title">{fullDay.format(parseDateKey(day))}</h2>
            <button className="link" onClick={() => onNavigate(offset, null)}>
              Вся неделя
            </button>
          </div>
          {daySummary?.date === day && (
            <>
              {/* Go encodes an empty list as null. */}
              <TaskList
                tasks={daySummary.tasks ?? []}
                total={day === today ? liveToday : daySummary.totalSeconds}
                empty="В этот день записей нет"
              />
              <div className="section-head">
                <h2 className="section-title">Сессии</h2>
                {/* The backend rejects sessions that end in the future. */}
                {day <= today && (
                  <button
                    className="link"
                    onClick={() => {
                      const [start, end] = defaultRange(day, daySummary.sessions ?? [], Date.now());
                      setEditing({ session: { id: 0, task: "", start, end }, create: true });
                    }}
                  >
                    + Добавить
                  </button>
                )}
              </div>
              {(daySummary.sessions ?? []).length > 0 && (
                <>
                  <ul className="list">
                    {(daySummary.sessions ?? []).map((s) => (
                      <li key={s.id}>
                        <button className="session" onClick={() => setEditing({ session: s, create: false })} aria-label={sessionLabel(s, day, now)}>
                          <span className="session-time">
                            {sessionTime(s.start, day)} – {s.end ? sessionTime(s.end, day) : "сейчас"}
                          </span>
                          <span className="session-task">{taskLabel(s.task)}</span>
                          <span className="session-duration">{formatHM(((s.end || now) - s.start) / 1000)}</span>
                          <Chevron direction="right" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <h2 className="section-title">Задачи за неделю</h2>
          <TaskList tasks={week.tasks ?? []} total={total} empty="За эту неделю записей нет" />
        </>
      )}

      {editing && <SessionDialog {...editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

// A session listed under a day may start or end on a neighbouring one.
function sessionTime(ms: number, day: string): string {
  const time = timeOfDay.format(ms);
  return dateKey(ms) === day ? time : `${dayMonth.format(ms)}, ${time}`;
}

function sessionLabel(s: Session, day: string, now: number): string {
  const end = s.end ? sessionTime(s.end, day) : "сейчас";
  return `${taskLabel(s.task)}, ${sessionTime(s.start, day)} – ${end}, ${formatDuration(((s.end || now) - s.start) / 1000)}. Изменить`;
}

function TaskList({ tasks, total, empty }: { tasks: TaskTotal[]; total: number; empty: string }) {
  if (tasks.length === 0) return <p className="empty">{empty}</p>;
  return (
    <ul className="list">
      {tasks.map((t) => (
        <li key={t.task} className="task">
          <span className="task-name">{taskLabel(t.task)}</span>
          <span className="task-time">{formatDuration(t.seconds)}</span>
          <span className="task-share" aria-hidden="true">
            <span style={{ width: `${Math.min(100, (t.seconds / Math.max(total, 1)) * 100)}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function Chevron({ direction }: { direction: "left" | "right" }) {
  return (
    <svg className="chevron" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
      <path d={direction === "left" ? "M12 4l-6 6 6 6" : "M8 4l6 6-6 6"} />
    </svg>
  );
}

type Moment = { date: string; time: string };

const toMoment = (ms: number): Moment => ({ date: formatDate(ms), time: formatTime(ms) });

// Text fields instead of datetime-local, which follows the Windows locale (12/28/2026 11:54 AM).
function MomentField(props: { label: string; value: Moment; checked: boolean; onChange: (value: Moment) => void }) {
  const { label, value, onChange } = props;
  const invalid = props.checked && parseDateTime(value.date, value.time) === null;
  return (
    <div className="field" role="group" aria-label={label}>
      <span aria-hidden="true">{label}</span>
      <div className="moment">
        <input
          className="input"
          aria-label={`${label}: дата, ДД.ММ.ГГГГ`}
          aria-invalid={invalid}
          placeholder="ДД.ММ.ГГГГ"
          inputMode="numeric"
          maxLength={10}
          value={value.date}
          onChange={(e) => onChange({ ...value, date: e.target.value })}
        />
        <input
          className="input time"
          aria-label={`${label}: время, ЧЧ:ММ`}
          aria-invalid={invalid}
          placeholder="ЧЧ:ММ"
          inputMode="numeric"
          maxLength={5}
          value={value.time}
          onChange={(e) => onChange({ ...value, time: e.target.value })}
        />
      </div>
    </div>
  );
}

function SessionDialog(props: { session: Session; create: boolean; onClose: () => void }) {
  const { session, create, onClose } = props;
  const running = !create && session.end === 0;
  const [task, setTask] = useState(session.task);
  const [start, setStart] = useState(() => toMoment(session.start));
  const [end, setEnd] = useState(() => toMoment(session.end));
  // Fields turn red only after a failed save, not while the user is still typing.
  const [checked, setChecked] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");

  // showModal gives the focus trap, the backdrop and Esc for free.
  const open = (dialog: HTMLDialogElement | null) => {
    if (dialog && !dialog.open) dialog.showModal();
  };

  const run = (action: Promise<void>) => action.then(onClose, (e) => setError(errorText(e)));

  const save = (e: FormEvent) => {
    e.preventDefault();
    const startMs = editedDateTime(start.date, start.time, session.start);
    const endMs = running ? 0 : editedDateTime(end.date, end.time, session.end);
    if (startMs === null || endMs === null) {
      setChecked(true);
      setError(`${startMs === null ? "Начало" : "Конец"}: укажите дату как ДД.ММ.ГГГГ и время как ЧЧ:ММ`);
      return;
    }
    run(create ? Tracker.AddSession(task, startMs, endMs) : Tracker.UpdateSession(session.id, task, startMs, endMs));
  };

  const edit = (set: (moment: Moment) => void) => (moment: Moment) => {
    set(moment);
    setError("");
  };

  return (
    <dialog ref={open} className="dialog" aria-labelledby="dialog-title" onClose={onClose}>
      <form onSubmit={save} noValidate>
        <h2 id="dialog-title" className="dialog-title">
          {create ? "Новая сессия" : "Сессия"}
        </h2>
        <label className="field">
          <span>Задача</span>
          <input
            className="input"
            list={TASKS_DATALIST}
            placeholder="Без задачи"
            value={task}
            maxLength={200}
            spellCheck={false}
            onChange={(e) => setTask(e.target.value)}
          />
        </label>
        <MomentField label="Начало" value={start} checked={checked} onChange={edit(setStart)} />
        {running ? (
          <label className="field">
            <span>Конец</span>
            <input className="input" value="Идёт сейчас" disabled />
          </label>
        ) : (
          <MomentField label="Конец" value={end} checked={checked} onChange={edit(setEnd)} />
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="row dialog-actions">
          {confirmDelete ? (
            <>
              <span className="spacer">Удалить сессию?</span>
              <button type="button" className="button" onClick={() => setConfirmDelete(false)}>
                Нет
              </button>
              <button type="button" className="button danger" onClick={() => run(Tracker.DeleteSession(session.id))}>
                Удалить
              </button>
            </>
          ) : (
            <>
              {!create && (
                <button type="button" className="button danger-quiet" onClick={() => setConfirmDelete(true)}>
                  Удалить
                </button>
              )}
              <span className="spacer" />
              <button type="button" className="button" onClick={onClose}>
                Отмена
              </button>
              <button type="submit" className="button primary">
                {create ? "Добавить" : "Сохранить"}
              </button>
            </>
          )}
        </div>
      </form>
    </dialog>
  );
}
