import { createContext, useContext } from "react";
import type { Lang } from "./time";

// Times stay 24-hour and dates day-first in both languages, matching the
// numeric fields of the session dialog; hence en-GB rather than en-US.
const formats = (locale: string) => ({
  timeOfDay: new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
  dayMonth: new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }),
  fullDay: new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }),
});

const ru = {
  lang: "ru" as Lang,
  ...formats("ru"),
  weekdays: ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"],

  sections: "Разделы",
  now: "Сейчас",
  week: "Неделя",
  settings: "Настройки",
  dismissError: "Скрыть ошибку",

  idleTitle: (away: string) => `Вас не было ${away}`,
  idleText: (since: string, task: string) => `Таймер на паузе с ${since}. Продолжить ${task ? `«${task}»` : "работу"}?`,
  resume: "Продолжить",
  dismissIdle: "Не нужно",
  countAway: "Засчитать отсутствие как работу",

  runningSince: (time: string) => `Идёт с ${time}`,
  paused: "На паузе",
  stopped: "Остановлен",
  currentSession: (elapsed: string) => `Текущая сессия: ${elapsed}`,
  task: "Задача",
  taskPlaceholder: "Над чем работаете? (необязательно)",
  noTask: "Без задачи",
  start: "Старт",
  stop: "Стоп",
  switchTask: "Переключить задачу",
  today: "Сегодня",
  recentTasks: "Недавние задачи",
  recent: "Недавние",
  switchTo: "Переключиться",
  hotkeyBroken: "Горячая клавиша не работает, см. настройки",
  hotkeyHint: "старт / стоп из любого окна",

  previousWeek: "Предыдущая неделя",
  nextWeek: "Следующая неделя",
  thisWeek: "Эта неделя",
  lastWeek: "Прошлая неделя",
  timeByDay: "Время по дням",
  wholeWeek: "Вся неделя",
  weekTasks: "Задачи за неделю",
  emptyWeek: "За эту неделю записей нет",
  emptyDay: "В этот день записей нет",
  sessions: "Сессии",
  add: "Добавить",
  untilNow: "сейчас",
  edit: "Изменить",

  session: "Сессия",
  newSession: "Новая сессия",
  startField: "Начало",
  endField: "Конец",
  stillRunning: "Идёт сейчас",
  dateFormat: "ДД.ММ.ГГГГ",
  timeFormat: "ЧЧ:ММ",
  dateOf: (field: string) => `${field}: дата, ДД.ММ.ГГГГ`,
  timeOf: (field: string) => `${field}: время, ЧЧ:ММ`,
  invalidMoment: (field: string) => `${field}: укажите дату как ДД.ММ.ГГГГ и время как ЧЧ:ММ`,
  confirmDelete: "Удалить сессию?",
  no: "Нет",
  delete: "Удалить",
  cancel: "Отмена",
  save: "Сохранить",

  idlePause: "Пауза при бездействии",
  minutes: "мин",
  idleHint: "Сколько ждать без клавиатуры и мыши, прежде чем остановить таймер. 0: не останавливать.",
  autoResume: "Продолжать автоматически",
  autoResumeHint: "Когда вы возвращаетесь, таймер запускается сам, без вопроса.",
  hotkey: "Горячая клавиша старт / стоп",
  hotkeyFormat: "Нажмите сочетание с Ctrl или Alt: буква, цифра или F1–F24.",
  hotkeyInactive: (reason: string) => `Сейчас не работает: ${reason}`,
  startWithWindows: "Запускать вместе с Windows",
  language: "Язык",
  saved: "Сохранено",

  errors: {
    overlap: "Сессия пересекается с другой",
    futureEnd: "Сессия не может заканчиваться в будущем",
    startAfterEnd: "Начало должно быть раньше конца",
    noEnd: "У завершённой сессии должно быть время конца",
    hotkeyModifier: "Сочетание должно включать Ctrl или Alt",
    hotkeyKey: "Сочетание должно заканчиваться буквой, цифрой или F1–F24",
    unknownModifier: "Неизвестный модификатор: используйте Ctrl, Alt, Shift",
    hotkeyTaken: "Это сочетание уже занято другим приложением",
    unsupportedKey: "Эту клавишу нельзя использовать в глобальном сочетании",
    noIdlePause: "Пауза уже снята, засчитывать нечего",
    idleMinutes: "Минуты бездействия: от 0 до 1440",
    unknownLanguage: "Неизвестный язык",
  },
};

export type Dict = typeof ru;

const en: Dict = {
  lang: "en",
  ...formats("en-GB"),
  weekdays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],

  sections: "Sections",
  now: "Now",
  week: "Week",
  settings: "Settings",
  dismissError: "Dismiss error",

  idleTitle: (away) => `You were away for ${away}`,
  idleText: (since, task) => `Paused since ${since}. ${task ? `Resume “${task}”?` : "Resume tracking?"}`,
  resume: "Resume",
  dismissIdle: "Not now",
  countAway: "Count time away as work",

  runningSince: (time) => `Running since ${time}`,
  paused: "Paused",
  stopped: "Stopped",
  currentSession: (elapsed) => `Current session: ${elapsed}`,
  task: "Task",
  taskPlaceholder: "What are you working on? (optional)",
  noTask: "No task",
  start: "Start",
  stop: "Stop",
  switchTask: "Switch task",
  today: "Today",
  recentTasks: "Recent tasks",
  recent: "Recent",
  switchTo: "Switch to",
  hotkeyBroken: "Hotkey isn't working, see Settings",
  hotkeyHint: "start / stop from anywhere",

  previousWeek: "Previous week",
  nextWeek: "Next week",
  thisWeek: "This week",
  lastWeek: "Last week",
  timeByDay: "Time by day",
  wholeWeek: "Whole week",
  weekTasks: "Tasks for the week",
  emptyWeek: "Nothing tracked this week",
  emptyDay: "Nothing tracked this day",
  sessions: "Sessions",
  add: "Add",
  untilNow: "now",
  edit: "Edit",

  session: "Session",
  newSession: "New session",
  startField: "Start",
  endField: "End",
  stillRunning: "Still running",
  dateFormat: "DD.MM.YYYY",
  timeFormat: "HH:MM",
  dateOf: (field) => `${field} date, DD.MM.YYYY`,
  timeOf: (field) => `${field} time, HH:MM`,
  invalidMoment: (field) => `${field}: enter the date as DD.MM.YYYY and the time as HH:MM`,
  confirmDelete: "Delete this session?",
  no: "No",
  delete: "Delete",
  cancel: "Cancel",
  save: "Save",

  idlePause: "Pause when idle",
  minutes: "min",
  idleHint: "How long to wait without keyboard or mouse input before pausing. 0 turns it off.",
  autoResume: "Resume automatically",
  autoResumeHint: "When you come back, tracking restarts without asking.",
  hotkey: "Start / stop hotkey",
  hotkeyFormat: "Press a combination with Ctrl or Alt plus a letter, a digit or F1–F24.",
  hotkeyInactive: (reason) => `Not active: ${reason}`,
  startWithWindows: "Start with Windows",
  language: "Language",
  saved: "Saved",

  errors: {
    overlap: "This session overlaps another one",
    futureEnd: "A session can't end in the future",
    startAfterEnd: "The start must be before the end",
    noEnd: "A finished session needs an end time",
    hotkeyModifier: "The hotkey must include Ctrl or Alt",
    hotkeyKey: "The hotkey must end with a letter, a digit or F1–F24",
    unknownModifier: "Unknown modifier: use Ctrl, Alt or Shift",
    hotkeyTaken: "This hotkey is already taken by another app",
    unsupportedKey: "This key can't be used in a global hotkey",
    noIdlePause: "The pause is already over, nothing to count",
    idleMinutes: "Idle minutes must be between 0 and 1440",
    unknownLanguage: "Unknown language",
  },
};

export const dictionaries: Record<Lang, Dict> = { ru, en };

/** Shown in their own language, whatever the current one is. */
export const languageNames: Record<Lang, string> = { ru: "Русский", en: "English" };

const LangContext = createContext<Dict>(ru);
export const LangProvider = LangContext.Provider;
export const useT = () => useContext(LangContext);

// Backend errors arrive as English sentences written for logs; any that is not
// listed here is shown as is.
const errorPatterns: [RegExp, keyof Dict["errors"]][] = [
  [/overlaps another/, "overlap"],
  [/cannot end in the future/, "futureEnd"],
  [/must start before it ends/, "startAfterEnd"],
  [/needs an end time/, "noEnd"],
  [/must include Ctrl or Alt/, "hotkeyModifier"],
  [/must end with a letter/, "hotkeyKey"],
  [/unknown modifier/, "unknownModifier"],
  [/already registered/, "hotkeyTaken"],
  [/not supported as a global shortcut/, "unsupportedKey"],
  [/no idle pause to count/, "noIdlePause"],
  [/idle minutes must be between/, "idleMinutes"],
  [/unknown language/, "unknownLanguage"],
];

export function errorText(e: unknown, t: Dict): string {
  const message = e instanceof Error ? e.message : String(e);
  const known = errorPatterns.find(([pattern]) => pattern.test(message));
  return known ? t.errors[known[1]] : message;
}
