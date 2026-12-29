// The backend reports validation problems in English; anything not listed here is shown as is.
const errorTranslations: [RegExp, string][] = [
  [/overlaps another/, "Сессия пересекается с другой"],
  [/cannot end in the future/, "Сессия не может заканчиваться в будущем"],
  [/must start before it ends/, "Начало должно быть раньше конца"],
  [/needs an end time/, "У завершённой сессии должно быть время конца"],
  [/must include Ctrl or Alt/, "Сочетание должно включать Ctrl или Alt"],
  [/must end with a letter/, "Сочетание должно заканчиваться буквой, цифрой или F1–F24"],
  [/unknown modifier/, "Неизвестный модификатор: используйте Ctrl, Alt, Shift"],
  [/already registered/, "Это сочетание уже занято другим приложением"],
  [/not supported as a global shortcut/, "Эту клавишу нельзя использовать в глобальном сочетании"],
  [/no idle pause to count/, "Пауза уже снята, засчитывать нечего"],
  [/idle minutes must be between/, "Минуты бездействия: от 0 до 1440"],
];

export function errorText(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  return errorTranslations.find(([pattern]) => pattern.test(message))?.[1] ?? message;
}

export const timeOfDay = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });
export const taskLabel = (task: string) => task || "Без задачи";
export const TASKS_DATALIST = "recent-tasks";
