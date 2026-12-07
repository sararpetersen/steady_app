import { useState, Fragment } from "react";
import { useLang } from "../i18n/LangContext";
import { useToday } from "../hooks/useToday";
import { Reorder } from "motion/react";
import { Plus, X, CheckCircle2, Check, Pencil, Repeat, ChevronDown, ChevronUp, ListTree, ListChecks, Info } from "lucide-react";
import { ReorderRow } from "./ui/ReorderRow";
import { IconButton } from "./ui/IconButton";
import { AnimatedCollapse } from "./AnimatedCollapse";

export type TaskRecurrence = "daily" | "weekly" | "monthly";

export interface SubTask {
  id: number;
  text: string;
  done: boolean;
}

// "De 10 H'er" — a structure/predictability framework already used by Danish pædagoger
// (schools, bosteder, kommunale støttepersoner) working with autism/ADHD, not something
// invented for this app. Answering these ahead of time is what reduces the anxiety of not
// knowing what a task actually involves — same underlying goal Steady already has, just
// giving it a named, recognized shape. Every field is optional; skip whatever doesn't apply.
export const TEN_H_KEYS = ["what", "why", "how", "where", "when", "howLong", "who", "howMuch", "help", "after"] as const;
export type TenHKey = (typeof TEN_H_KEYS)[number];
export type TenHPrep = Partial<Record<TenHKey, string>>;

export function hasPrepContent(prep: TenHPrep | undefined): boolean {
  if (!prep) return false;
  return TEN_H_KEYS.some((k) => (prep[k] ?? "").trim().length > 0);
}

export function emptyPrep(): Record<TenHKey, string> {
  return { what: "", why: "", how: "", where: "", when: "", howLong: "", who: "", howMuch: "", help: "", after: "" };
}

export interface Task {
  id: number;
  text: string;
  done: boolean;
  // Absent = one-off task, cleared once completed (existing behavior). When set, the
  // task is never removed at day rollover — it just resets to undone on its cadence
  // instead (see App.tsx's rollover effect).
  recurrence?: TaskRecurrence;
  // Which weekday(s) (0 = Sunday ... 6 = Saturday) a "weekly" task resets on — defaults to
  // the day it was created, but can include any combination (e.g. a task due Mon+Wed+Fri
  // resets — and needs doing again — on each of those days).
  weeklyWeekdays?: number[];
  // The first date on which a recurring task may be due. For weekly tasks this is also
  // the cadence anchor, so "every 5 weeks starting 24 August" stays on that sequence.
  // Older saved tasks omit this and retain their original scheduling behaviour.
  recurrenceStartDate?: string;
  // How many weeks between occurrences — 1 (or absent) = every week, 2 = every other
  // week, etc. Measured from weeklyAnchorDate so editing other fields later doesn't
  // shift the cadence.
  weeklyIntervalWeeks?: number;
  // The date this weekly cadence was set up — the fixed reference point "week 0" is
  // counted from, so "every 2 weeks" stays anchored instead of drifting on every edit.
  weeklyAnchorDate?: string;
  // Which day(s)-of-month (1-31) a "monthly" task resets on — e.g. rent on the 1st,
  // a bill on the 15th. A day that doesn't exist in a given month (31 in April) just
  // doesn't fire that month rather than shifting to another date.
  monthlyDays?: number[];
  // Individual occurrences dismissed via "Delete just today" (Reminders-style) — the
  // series keeps recurring, but these specific dates are skipped as if never scheduled.
  // Stale (past) entries are pruned at rollover in App.tsx so this can't grow forever.
  skippedDates?: string[];
  // Set at rollover when a recurring task's day passed without being completed: the date
  // that was missed. Keeps the task on today's list until it's completed, skipped, or its
  // next scheduled day arrives. Stays set for the rest of the day it's completed on.
  carriedOverFrom?: string;
  // Optional breakdown for a task that needs more specificity than one checkbox covers —
  // same pattern as Routine steps' sub-steps. Independent of the parent task's own done
  // state, so checking sub-steps doesn't auto-complete the parent.
  subtasks?: SubTask[];
  // Optional "De 10 H'er" breakdown — answers to a fixed set of orienting questions
  // (what/why/how/where/when/...), filled in ahead of time to make the task itself less
  // ambiguous. Independent of subtasks: this is about understanding the task, not splitting
  // it into pieces.
  prep?: TenHPrep;
}

function startOfWeekMs(dateStr: string): number {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() - d.getDay());
  return d.getTime();
}

function weeksBetween(fromStr: string, toStr: string): number {
  const msPerWeek = 7 * 24 * 60 * 60 * 1000;
  return Math.round((startOfWeekMs(toStr) - startOfWeekMs(fromStr)) / msPerWeek);
}

// A one-off or "daily" task is always today's business. A "weekly"/"monthly" task only is
// on the day(s) it's scheduled for — otherwise it'd sit in the list looking like it's due
// today when it's really due some other day/date.
export function isTaskScheduledToday(task: Task, todayStr: string): boolean {
  if (!task.recurrence) return true;
  if (task.skippedDates?.includes(todayStr)) return false;
  if (task.recurrenceStartDate && todayStr < task.recurrenceStartDate) return false;
  if (task.recurrence === "daily") return true;
  const today = new Date(`${todayStr}T00:00:00`);
  if (task.recurrence === "weekly") {
    if (!task.weeklyWeekdays?.includes(today.getDay())) return false;
    const interval = task.weeklyIntervalWeeks ?? 1;
    if (interval <= 1) return true;
    const anchor = task.recurrenceStartDate ?? task.weeklyAnchorDate ?? todayStr;
    const diff = weeksBetween(anchor, todayStr);
    return ((diff % interval) + interval) % interval === 0;
  }
  return task.monthlyDays?.includes(today.getDate()) ?? false;
}

export function isTaskOnTodaysList(task: Task, todayStr: string): boolean {
  if (isTaskScheduledToday(task, todayStr)) return true;
  return !!task.recurrence && !!task.carriedOverFrom && !task.skippedDates?.includes(todayStr);
}

const toDateKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// The latest scheduled date from `fromStr` up to, but not including, `todayStr`.
function lastScheduledBefore(task: Task, fromStr: string, todayStr: string): string | null {
  const cursor = new Date(`${todayStr}T00:00:00`);
  for (let i = 0; i < 366; i += 1) {
    cursor.setDate(cursor.getDate() - 1);
    const key = toDateKey(cursor);
    if (key < fromStr) return null;
    if (isTaskScheduledToday(task, key)) return key;
  }
  return null;
}

// Moves a recurring task from the last day the app saw (`previous`) to `today`.
export function rollOverRecurringTask(task: Task, previous: string | null, today: string): Task {
  // A completed task has already covered `previous`, so only later days can be missed.
  let from = previous;
  if (previous && task.done) {
    const dayAfter = new Date(`${previous}T00:00:00`);
    dayAfter.setDate(dayAfter.getDate() + 1);
    from = toDateKey(dayAfter);
  }
  // Must be worked out before old skipped dates are pruned, so a skipped day isn't "missed".
  const missed = from && from < today ? lastScheduledBefore(task, from, today) : null;

  const skips = task.skippedDates?.filter((d) => d >= today);
  const next: Task = skips?.length !== task.skippedDates?.length ? { ...task, skippedDates: skips } : { ...task };
  const reset = () => {
    next.done = false;
    if (next.subtasks) next.subtasks = next.subtasks.map((s) => ({ ...s, done: false }));
  };

  if (isTaskScheduledToday(next, today)) {
    delete next.carriedOverFrom;
    if (next.done) reset();
  } else if (missed) {
    if (next.done) reset();
    next.carriedOverFrom = missed;
  } else if (next.done) {
    delete next.carriedOverFrom;
  }
  return next;
}

function nextScheduledDate(task: Task, fromDate: string): string | null {
  if (!task.recurrence) return null;
  const cursor = new Date(`${fromDate}T00:00:00`);
  // Five years covers even the sparsest supported combination (31st + long intervals)
  // without risking an unbounded loop if saved data is malformed.
  for (let i = 0; i < 366 * 5; i += 1) {
    const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;
    if (isTaskScheduledToday(task, key)) return key;
    cursor.setDate(cursor.getDate() + 1);
  }
  return null;
}

interface Props {
  tasks: Task[];
  setTasks: (updater: Task[] | ((prev: Task[]) => Task[])) => void;
  nextId: number;
  setNextId: (updater: number | ((prev: number) => number)) => void;
}

export function TaskList({ tasks, setTasks, nextId, setNextId }: Props) {
  const t = useLang();
  const today = useToday();
  const todayDate = new Date(`${today}T00:00:00`);
  const todayWeekday = todayDate.getDay();
  const todayDayOfMonth = todayDate.getDate();
  const [newText, setNewText] = useState("");
  const [newRecurrence, setNewRecurrence] = useState<TaskRecurrence | undefined>(undefined);
  const [newWeekdays, setNewWeekdays] = useState<number[]>([todayWeekday]);
  const [newWeeklyInterval, setNewWeeklyInterval] = useState(1);
  const [newMonthlyDays, setNewMonthlyDays] = useState<number[]>([todayDayOfMonth]);
  const [newStartDate, setNewStartDate] = useState(today);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [editRecurrence, setEditRecurrence] = useState<TaskRecurrence | undefined>(undefined);
  const [editWeekdays, setEditWeekdays] = useState<number[]>([todayWeekday]);
  const [editWeeklyInterval, setEditWeeklyInterval] = useState(1);
  const [editMonthlyDays, setEditMonthlyDays] = useState<number[]>([todayDayOfMonth]);
  const [editStartDate, setEditStartDate] = useState(today);
  const [newSubtaskDraft, setNewSubtaskDraft] = useState("");
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const [prepExpandedIds, setPrepExpandedIds] = useState<Set<number>>(new Set());
  const [otherOpen, setOtherOpen] = useState(false);
  const [newPrep, setNewPrep] = useState<Record<TenHKey, string>>(emptyPrep());
  const [editPrep, setEditPrep] = useState<Record<TenHKey, string>>(emptyPrep());
  // Same modal-over-inline-editing pattern as the Repeat picker above, for the same reason —
  // 10 optional fields would overwhelm the row's own layout if shown inline.
  const [prepModalOpen, setPrepModalOpen] = useState<"new" | "edit" | null>(null);
  const modalPrep = prepModalOpen === "new" ? newPrep : editPrep;
  const setModalPrep = prepModalOpen === "new" ? setNewPrep : setEditPrep;
  // The weekday/day-of-month picker used to expand inline inside the row it belonged to,
  // which fought with the row's own flex layout (drag handle, checkbox, edit/delete
  // buttons) and produced broken-looking spacing once the picker grew wide. Moving it into
  // its own modal — like Reminders' "Repeat" screen — sidesteps that entirely: the picker
  // now lives in a fixed-width dialog with no relationship to any row's layout.
  const [recurrenceModalOpen, setRecurrenceModalOpen] = useState<"new" | "edit" | null>(null);
  const modalRecurrence = recurrenceModalOpen === "new" ? newRecurrence : editRecurrence;
  const setModalRecurrence = recurrenceModalOpen === "new" ? setNewRecurrence : setEditRecurrence;
  const modalWeekdays = recurrenceModalOpen === "new" ? newWeekdays : editWeekdays;
  const setModalWeekdays = recurrenceModalOpen === "new" ? setNewWeekdays : setEditWeekdays;
  const modalWeeklyInterval = recurrenceModalOpen === "new" ? newWeeklyInterval : editWeeklyInterval;
  const setModalWeeklyInterval = recurrenceModalOpen === "new" ? setNewWeeklyInterval : setEditWeeklyInterval;
  const modalMonthlyDays = recurrenceModalOpen === "new" ? newMonthlyDays : editMonthlyDays;
  const setModalMonthlyDays = recurrenceModalOpen === "new" ? setNewMonthlyDays : setEditMonthlyDays;
  const modalStartDate = recurrenceModalOpen === "new" ? newStartDate : editStartDate;
  const setModalStartDate = recurrenceModalOpen === "new" ? setNewStartDate : setEditStartDate;

  const toggleDay = (days: number[], day: number): number[] => {
    const without = days.filter((d) => d !== day);
    // Keep at least one day selected — an empty set would never reset.
    if (without.length === days.length) return [...days, day].sort((a, b) => a - b);
    return without.length > 0 ? without : days;
  };

  const recurrenceLabel = (recurrence: TaskRecurrence | undefined) => {
    if (recurrence === "daily") return t.tasks.repeatDaily;
    if (recurrence === "weekly") return t.tasks.repeatWeekly;
    if (recurrence === "monthly") return t.tasks.repeatMonthly;
    return t.tasks.repeatNone;
  };

  const recurrenceBadge = (recurrence: TaskRecurrence | undefined) => {
    if (recurrence === "daily") return t.tasks.repeatDailyBadge;
    if (recurrence === "weekly") return t.tasks.repeatWeeklyBadge;
    if (recurrence === "monthly") return t.tasks.repeatMonthlyBadge;
    return null;
  };

  const WeekdayPicker = ({ value, onChange }: { value: number[]; onChange: (days: number[]) => void }) => (
    <div className="flex items-center gap-1 flex-wrap" role="group" aria-label={t.tasks.repeatWeekly}>
      {t.tasks.weekdaysShort.map((label, day) => (
        <button
          key={day}
          type="button"
          onClick={() => onChange(toggleDay(value, day))}
          aria-pressed={value.includes(day)}
          aria-label={t.tasks.weekdaysFull[day]}
          className="rounded-full flex items-center justify-center hover:opacity-85 flex-shrink-0"
          style={{
            width: 36,
            height: 36,
            fontSize: "0.75rem",
            fontWeight: 700,
            backgroundColor: value.includes(day) ? "var(--primary)" : "var(--surface-1)",
            color: value.includes(day) ? "var(--primary-foreground)" : "var(--muted-foreground)",
            transition: "all 0.15s",
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );

  // Reminders offers "This Event" vs "All Future Events" when you delete a recurring
  // item — offer the same split here (only where a "today" occurrence actually exists;
  // the "Other recurring tasks" section has no today instance to single out).
  const DeleteConfirm = ({ task, showOccurrenceOption }: { task: Task; showOccurrenceOption?: boolean }) => (
    <div className="rounded-lg px-3 py-2 flex flex-col gap-2" style={{ backgroundColor: "var(--surface-2)" }}>
      <span style={{ fontSize: "0.78rem", color: "var(--foreground)" }}>
        {showOccurrenceOption ? t.tasks.deleteRecurringChoice : t.tasks.deleteRecurringConfirm}
      </span>
      <div className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center">
        {showOccurrenceOption && (
          <button
            onClick={() => {
              skipToday(task.id);
              setPendingDeleteId(null);
            }}
            className="w-full sm:w-auto rounded-lg px-3 py-2 hover:opacity-85"
            style={{
              backgroundColor: "var(--surface-1)",
              color: "var(--foreground)",
              fontSize: "0.8rem",
              fontWeight: 700,
              transition: "opacity 0.15s",
            }}
          >
            {t.tasks.deleteOccurrenceOnly}
          </button>
        )}
        <button
          onClick={() => {
            remove(task.id);
            setPendingDeleteId(null);
          }}
          className="w-full sm:w-auto rounded-lg px-3 py-2 hover:opacity-85"
          style={{ backgroundColor: "var(--destructive)", color: "var(--destructive-foreground)", fontSize: "0.8rem", fontWeight: 700, transition: "opacity 0.15s" }}
        >
          {showOccurrenceOption ? t.tasks.deleteWholeSeries : t.tasks.deleteRecurringYes}
        </button>
        <button
          onClick={() => setPendingDeleteId(null)}
          className="w-full sm:w-auto rounded-lg px-3 py-2 border border-border text-foreground hover:bg-muted"
          style={{ fontSize: "0.8rem", fontWeight: 600, transition: "background-color 0.15s" }}
        >
          {t.tasks.deleteRecurringNo}
        </button>
      </div>
    </div>
  );

  const MonthDayPicker = ({ value, onChange }: { value: number[]; onChange: (days: number[]) => void }) => (
    <div
      className="grid gap-1"
      style={{ gridTemplateColumns: "repeat(7, minmax(0, 1fr))", maxWidth: 280 }}
      role="group"
      aria-label={t.tasks.repeatMonthly}
    >
      {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
        <button
          key={day}
          type="button"
          onClick={() => onChange(toggleDay(value, day))}
          aria-pressed={value.includes(day)}
          aria-label={t.tasks.dayOfMonthLabel(day)}
          className="rounded-lg flex items-center justify-center hover:opacity-85"
          style={{
            width: 32,
            height: 32,
            fontSize: "0.7rem",
            fontWeight: 700,
            backgroundColor: value.includes(day) ? "var(--primary)" : "var(--surface-1)",
            color: value.includes(day) ? "var(--primary-foreground)" : "var(--muted-foreground)",
            transition: "all 0.15s",
          }}
        >
          {day}
        </button>
      ))}
    </div>
  );

  // Completing a task is one-way — once checked off, tapping it again does nothing.
  // Undoing a mistake means deleting the task (or, for recurring ones, waiting for the
  // next cycle to reset it), rather than freely toggling done/undone back and forth.
  const toggle = (id: number) => setTasks((prev) => prev.map((task) => (task.id === id && !task.done ? { ...task, done: true } : task)));

  const remove = (id: number) => setTasks((prev) => prev.filter((task) => task.id !== id));

  // Reminders-style "delete this occurrence" — dismisses just today's instance (it won't
  // show again until the series naturally schedules it in the future) without touching
  // the recurrence rule itself.
  const skipToday = (id: number) =>
    setTasks((prev) => prev.map((task) => (task.id === id ? { ...task, skippedDates: [...(task.skippedDates ?? []), today], carriedOverFrom: undefined } : task)));

  // Deleting a recurring task removes the whole series, not just today's occurrence —
  // easy to do by accident when you're really just trying to clear a completed item.
  // Gate it behind a confirm step instead of skipping straight to the destructive action.
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);
  const requestRemove = (task: Task) => {
    if (task.recurrence) {
      setPendingDeleteId(task.id);
    } else {
      remove(task.id);
    }
  };

  const startEditing = (task: Task) => {
    setEditingId(task.id);
    setEditText(task.text);
    setEditRecurrence(task.recurrence);
    setEditWeekdays(task.weeklyWeekdays && task.weeklyWeekdays.length > 0 ? task.weeklyWeekdays : [todayWeekday]);
    setEditWeeklyInterval(task.weeklyIntervalWeeks ?? 1);
    setEditMonthlyDays(task.monthlyDays && task.monthlyDays.length > 0 ? task.monthlyDays : [todayDayOfMonth]);
    setEditStartDate(task.recurrenceStartDate ?? task.weeklyAnchorDate ?? today);
    setEditPrep({ ...emptyPrep(), ...task.prep });
  };

  const saveEdit = (id: number) => {
    const text = editText.trim();
    if (!text) return;
    const recurrenceFields = {
      recurrence: editRecurrence,
      recurrenceStartDate: editRecurrence ? editStartDate : undefined,
      weeklyWeekdays: editRecurrence === "weekly" ? editWeekdays : undefined,
      weeklyIntervalWeeks: editRecurrence === "weekly" ? editWeeklyInterval : undefined,
      weeklyAnchorDate: editRecurrence === "weekly" ? editStartDate : undefined,
      monthlyDays: editRecurrence === "monthly" ? editMonthlyDays : undefined,
    };
    // A changed schedule makes the old missed date meaningless; a renamed task keeps it.
    const scheduleKey = (x: Partial<Task>) =>
      JSON.stringify([x.recurrence, x.recurrenceStartDate, x.weeklyWeekdays, x.weeklyIntervalWeeks ?? 1, x.monthlyDays]);
    const keepCarry = (task: Task) =>
      scheduleKey(task) === scheduleKey({ ...recurrenceFields, recurrenceStartDate: task.recurrenceStartDate && recurrenceFields.recurrenceStartDate })
        ? task.carriedOverFrom
        : undefined;
    setTasks((prev) =>
      prev.map((task) =>
        task.id === id
          ? { ...task, text, ...recurrenceFields, carriedOverFrom: keepCarry(task), prep: hasPrepContent(editPrep) ? editPrep : undefined }
          : task,
      ),
    );
    // Same reasoning as add(): an edit that moves a task's schedule off today would
    // otherwise make it look like the edit deleted the task.
    if (editRecurrence && !isTaskScheduledToday({ id, text, done: false, ...recurrenceFields }, today)) setOtherOpen(true);
    setEditingId(null);
  };

  const toggleExpanded = (id: number) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const togglePrepExpanded = (id: number) => {
    setPrepExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const addSubtask = (taskId: number, text: string) => {
    setTasks((prev) =>
      prev.map((task) => (task.id === taskId ? { ...task, subtasks: [...(task.subtasks ?? []), { id: nextId, text, done: false }] } : task)),
    );
    setNextId((n) => n + 1);
  };

  const toggleSubtask = (taskId: number, subId: number) => {
    setTasks((prev) =>
      prev.map((task) =>
        task.id === taskId ? { ...task, subtasks: task.subtasks?.map((s) => (s.id === subId ? { ...s, done: !s.done } : s)) } : task,
      ),
    );
  };

  const deleteSubtask = (taskId: number, subId: number) => {
    setTasks((prev) => prev.map((task) => (task.id === taskId ? { ...task, subtasks: task.subtasks?.filter((s) => s.id !== subId) } : task)));
  };

  const add = () => {
    const trimmed = newText.trim();
    if (!trimmed) return;
    const newTask: Task = {
      id: nextId,
      text: trimmed,
      done: false,
      recurrence: newRecurrence,
      recurrenceStartDate: newRecurrence ? newStartDate : undefined,
      weeklyWeekdays: newRecurrence === "weekly" ? newWeekdays : undefined,
      weeklyIntervalWeeks: newRecurrence === "weekly" ? newWeeklyInterval : undefined,
      weeklyAnchorDate: newRecurrence === "weekly" ? newStartDate : undefined,
      monthlyDays: newRecurrence === "monthly" ? newMonthlyDays : undefined,
      prep: hasPrepContent(newPrep) ? newPrep : undefined,
    };
    setTasks((prev) => [...prev, newTask]);
    // A recurring task whose schedule doesn't include today lands in the "Recurring tasks"
    // section below instead of today's list — expand it so adding one doesn't look like it
    // just vanished (that section is collapsed by default).
    if (newRecurrence && !isTaskScheduledToday(newTask, today)) setOtherOpen(true);
    setNextId((n) => n + 1);
    setNewText("");
    setNewRecurrence(undefined);
    setNewWeekdays([todayWeekday]);
    setNewWeeklyInterval(1);
    setNewMonthlyDays([todayDayOfMonth]);
    setNewStartDate(today);
    setNewPrep(emptyPrep());
  };

  const modalTask: Task = {
    id: -1,
    text: "",
    done: false,
    recurrence: modalRecurrence,
    recurrenceStartDate: modalRecurrence ? modalStartDate : undefined,
    weeklyWeekdays: modalRecurrence === "weekly" ? modalWeekdays : undefined,
    weeklyIntervalWeeks: modalRecurrence === "weekly" ? modalWeeklyInterval : undefined,
    weeklyAnchorDate: modalRecurrence === "weekly" ? modalStartDate : undefined,
    monthlyDays: modalRecurrence === "monthly" ? modalMonthlyDays : undefined,
  };
  const modalNextDate = nextScheduledDate(modalTask, today);
  const formatDueDate = (date: string) =>
    new Intl.DateTimeFormat(t.dateLocale, { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${date}T00:00:00`));

  // Split off weekly/monthly tasks that aren't scheduled for today — they stay in storage
  // (and stay editable/deletable below) but don't clutter today's list looking like they're due.
  const todayTasks = tasks.filter((task) => isTaskOnTodaysList(task, today));
  const otherRecurringTasks = tasks.filter((task) => !isTaskOnTodaysList(task, today));

  const remaining = todayTasks.filter((task) => !task.done).length;

  // Completed tasks sink to the bottom instead of staying scattered wherever
  // they were checked off — sort is stable, so drag order within each group holds.
  const sortedTasks = [...todayTasks].sort((a, b) => Number(a.done) - Number(b.done));

  // The reorder list only contains today's tasks, so its result must be merged back into
  // the full list — saving it directly would delete every task not scheduled for today
  // (e.g. a recurring task due on other weekdays).
  const reorderToday = (next: Task[]) =>
    setTasks((prev) => {
      const reorderedIds = new Set(next.map((task) => task.id));
      let i = 0;
      return prev.map((task) => (reorderedIds.has(task.id) ? next[i++] : task));
    });

  const weekdaysBadge = (days: number[] | undefined) => (days ?? []).map((d) => t.tasks.weekdaysAbbr[d]).join(", ");

  const recurrenceTitle = (task: Task) => {
    if (task.recurrence === "weekly" && (task.weeklyIntervalWeeks ?? 1) > 1) {
      return `${t.tasks.repeatWeekly} (${t.tasks.everyNWeeks(task.weeklyIntervalWeeks ?? 1)})`;
    }
    return recurrenceLabel(task.recurrence);
  };

  // A weekday name is only unambiguous within the past week; older misses get a date.
  const missedDayLabel = (date: string) => {
    const missed = new Date(`${date}T00:00:00`);
    const daysAgo = Math.round((todayDate.getTime() - missed.getTime()) / 86400000);
    return daysAgo < 7
      ? t.tasks.weekdaysAbbr[missed.getDay()]
      : new Intl.DateTimeFormat(t.dateLocale, { day: "numeric", month: "short" }).format(missed);
  };

  const dueBadge = (task: Task) => {
    const next = nextScheduledDate(task, today);
    const nextLabel = next ? formatDueDate(next) : "";
    if (task.recurrence === "daily") return `${nextLabel} · ${t.tasks.repeatDailyBadge}`;
    if (task.recurrence === "monthly") return `${nextLabel} · ${t.tasks.repeatMonthlyBadge}`;
    const days = weekdaysBadge(task.weeklyWeekdays);
    const interval = task.weeklyIntervalWeeks ?? 1;
    const cadence = interval > 1 ? t.tasks.everyNWeeks(interval) : days;
    return `${nextLabel} · ${cadence}`;
  };

  return (
    <div className="steady-card bg-card rounded-2xl p-5 border border-border">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-foreground text-lg">{t.tasks.heading}</h2>
        {todayTasks.length > 0 &&
          (remaining === 0 ? (
            <span
              className="rounded-full px-3 py-1 flex items-center gap-1.5"
              style={{ backgroundColor: "var(--green-bg)", color: "var(--green-text)", fontSize: "0.85rem", fontWeight: 700 }}
            >
              <CheckCircle2 size={14} />
              {t.tasks.allDone}
            </span>
          ) : (
            <span
              className="rounded-full px-3 py-1"
              style={{ backgroundColor: "var(--green-bg)", color: "var(--green-text)", fontSize: "0.85rem", fontWeight: 700 }}
            >
              {remaining} {t.tasks.left}
            </span>
          ))}
      </div>
      <p className="text-muted-foreground mb-4 text-sm sm:text-base">{t.tasks.description}</p>

      {tasks.length === 0 && (
        <div className="text-center py-6">
          <img src="/sprout6.webp" alt="" aria-hidden="true" className="mx-auto mb-3" style={{ width: 72, height: 72, objectFit: "contain" }} />
          <div className="space-y-1">
            <p className="text-foreground" style={{ fontWeight: 700 }}>
              {t.tasks.emptyTitle}
            </p>
            <p className="text-muted-foreground" style={{ fontSize: "0.88rem" }}>
              {t.tasks.emptySubtitle}
            </p>
          </div>
        </div>
      )}

      {tasks.length > 0 && todayTasks.length === 0 && (
        <p className="text-muted-foreground text-center py-4" style={{ fontSize: "0.88rem" }}>
          {t.tasks.noneToday}
        </p>
      )}

      {/* Open and completed tasks are separate lists, so the "Completed" heading doesn't
          have to sit inside a list and break its structure for screen readers. */}
      {[sortedTasks.filter((task) => !task.done), sortedTasks.filter((task) => task.done)].map((group, groupIndex) =>
        group.length === 0 ? null : (
          <Fragment key={groupIndex}>
            {groupIndex === 1 && (
              <h3
                className="text-muted-foreground"
                style={{ fontSize: "0.75rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", margin: "12px 0 8px 4px" }}
              >
                {t.tasks.completedHeading}
              </h3>
            )}
            <Reorder.Group axis="y" values={group} onReorder={reorderToday} className="space-y-2 mb-4">
              {group.map((task) => (
            <ReorderRow
              key={task.id}
              value={task}
              values={group}
              onReorder={reorderToday}
              moveUpLabel={t.common.moveUp}
              moveDownLabel={t.common.moveDown}
              dragDisabled={editingId === task.id}
              className="flex items-center flex-wrap gap-1 rounded-xl hover:brightness-95 py-2 group"
              style={{
                backgroundColor: task.done ? "var(--green-bg)" : "var(--surface-1)",
              }}
            >
              {pendingDeleteId !== task.id && (
                <button
                  onClick={() => toggle(task.id)}
                  disabled={task.done}
                  aria-pressed={task.done}
                  className="flex-shrink-0 rounded-full flex items-center justify-center disabled:cursor-default"
                  style={{ width: 44, height: 44 }}
                  aria-label={task.done ? t.tasks.completedHeading : t.tasks.markComplete}
                >
                  <span
                    className="rounded-full border-2 flex items-center justify-center"
                    style={{
                      width: 28,
                      height: 28,
                      borderColor: task.done ? "var(--primary)" : "var(--muted-foreground)",
                      backgroundColor: task.done ? "var(--primary)" : "transparent",
                      transition: "background-color 0.2s, border-color 0.2s",
                    }}
                  >
                    {task.done && (
                      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                        <path d="M2.5 7L5.5 10L11.5 4" stroke="var(--primary-foreground)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                  </span>
                </button>
              )}
              {pendingDeleteId === task.id ? null : editingId === task.id ? (
                <div className="flex-1 min-w-0 flex items-center gap-1.5" style={{ flexBasis: 140 }}>
                  <input
                    autoFocus
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") saveEdit(task.id);
                      if (e.key === "Escape") setEditingId(null);
                    }}
                    className="flex-1 min-w-0 rounded-lg px-3 py-1 border border-primary bg-input-background text-foreground outline-none focus:ring-2 focus:ring-inset focus:ring-primary"
                  />
                  <button
                    onClick={() => setRecurrenceModalOpen("edit")}
                    className="flex-shrink-0 rounded-lg p-1.5 border-2 hover:opacity-85"
                    style={{
                      borderColor: editRecurrence ? "var(--primary)" : "var(--border)",
                      backgroundColor: editRecurrence ? "var(--green-bg)" : "transparent",
                      color: editRecurrence ? "var(--green-text)" : "var(--muted-foreground)",
                      transition: "all 0.15s",
                    }}
                    aria-label={recurrenceLabel(editRecurrence)}
                    title={recurrenceLabel(editRecurrence)}
                  >
                    <Repeat size={14} aria-hidden="true" />
                  </button>
                  <button
                    onClick={() => setPrepModalOpen("edit")}
                    className="flex-shrink-0 rounded-lg p-1.5 border-2 hover:opacity-85"
                    style={{
                      borderColor: hasPrepContent(editPrep) ? "var(--primary)" : "var(--border)",
                      backgroundColor: hasPrepContent(editPrep) ? "var(--green-bg)" : "transparent",
                      color: hasPrepContent(editPrep) ? "var(--green-text)" : "var(--muted-foreground)",
                      transition: "all 0.15s",
                    }}
                    aria-label={t.tasks.prep.buttonLabel}
                    title={t.tasks.prep.buttonLabel}
                  >
                    <ListChecks size={14} aria-hidden="true" />
                  </button>
                </div>
              ) : (
                // Name and recurrence badge stack instead of sharing a row — on narrow phones,
                // splitting the width between them left almost nothing for the name itself.
                // Stacking gives the name the row's full width, which it truncates within
                // (rather than wrapping) — a single clean ellipsis line reads better here
                // than the name growing to multiple lines.
                <div className="flex-1 min-w-0 flex flex-col gap-0.5" style={{ flexBasis: 140 }}>
                  <span
                    className="truncate steady-truncate-compact"
                    style={{
                      color: task.done ? "var(--green-text)" : "var(--foreground)",
                      textDecoration: task.done ? "line-through" : "none",
                    }}
                  >
                    {task.text}
                  </span>
                  {task.recurrence && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 flex-shrink-0 self-start max-w-full"
                      style={{ backgroundColor: "var(--surface-2)", color: "var(--muted-foreground)", fontSize: "0.7rem", fontWeight: 700 }}
                      title={recurrenceTitle(task)}
                    >
                      <Repeat size={10} aria-hidden="true" />
                      {recurrenceBadge(task.recurrence)}
                      {task.carriedOverFrom && ` · ${t.tasks.carriedOverFrom(missedDayLabel(task.carriedOverFrom))}`}
                    </span>
                  )}
                </div>
              )}
              {pendingDeleteId === task.id ? (
                <div className="flex-1 min-w-0">
                  <DeleteConfirm task={task} showOccurrenceOption />
                </div>
              ) : (
                <div className="flex items-center gap-1 flex-shrink-0 pr-1">
                  {editingId !== task.id && (task.subtasks?.length ?? 0) > 0 && (
                    <IconButton
                      size="pill"
                      tone="default"
                      onClick={() => toggleExpanded(task.id)}
                      aria-label={`${t.tasks.subtasksLabel}: ${task.subtasks!.filter((s) => s.done).length}/${task.subtasks!.length}`}
                      aria-expanded={expandedIds.has(task.id)}
                      style={{ fontSize: "0.75rem", fontWeight: 700 }}
                    >
                      <ListTree size={13} aria-hidden="true" />
                      {task.subtasks!.filter((s) => s.done).length}/{task.subtasks!.length}
                    </IconButton>
                  )}
                  {editingId !== task.id && hasPrepContent(task.prep) && (
                    <IconButton
                      size="pill"
                      tone="default"
                      onClick={() => togglePrepExpanded(task.id)}
                      aria-label={t.tasks.prep.viewHeading}
                      aria-expanded={prepExpandedIds.has(task.id)}
                      style={{ fontSize: "0.75rem", fontWeight: 700 }}
                    >
                      <Info size={13} aria-hidden="true" />
                    </IconButton>
                  )}
                  {(!task.done || editingId === task.id) && (
                    <IconButton
                      size="pill"
                      tone="primary"
                      onClick={() => (editingId === task.id ? saveEdit(task.id) : startEditing(task))}
                      style={{ fontSize: "0.78rem", fontWeight: 700 }}
                      aria-label={`${editingId === task.id ? t.tasks.saveEdit : t.tasks.edit}: ${task.text}`}
                    >
                      {editingId === task.id ? (
                        <Check size={16} />
                      ) : (
                        <>
                          <Pencil size={14} className="sm:hidden" />
                          <span className="hidden sm:inline">{t.tasks.editLabel}</span>
                        </>
                      )}
                    </IconButton>
                  )}
                  <IconButton size="md" tone="destructive" onClick={() => requestRemove(task)} aria-label={`${t.tasks.remove}: ${task.text}`}>
                    <X size={16} />
                  </IconButton>
                </div>
              )}
              {/* flexBasis 100% forces this onto its own row within the flex-wrap parent —
                same pattern as Routines' sub-step panel. */}
              {editingId === task.id && (
                <div className="space-y-1.5 pl-7 pr-2" style={{ flexBasis: "100%" }}>
                  <p style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--muted-foreground)" }}>{t.tasks.subtasksLabel}</p>
                  {task.subtasks?.map((sub) => (
                    <div key={sub.id} className="flex items-center gap-2">
                      <button
                        onClick={() => toggleSubtask(task.id, sub.id)}
                        aria-pressed={sub.done}
                        aria-label={sub.text}
                        className="flex-shrink-0 rounded-full border-2 flex items-center justify-center"
                        style={{
                          width: 18,
                          height: 18,
                          borderColor: sub.done ? "var(--primary)" : "var(--muted-foreground)",
                          backgroundColor: sub.done ? "var(--primary)" : "transparent",
                        }}
                      >
                        {sub.done && <Check size={11} color="var(--primary-foreground)" />}
                      </button>
                      <span
                        className="flex-1 min-w-0 truncate"
                        style={{ fontSize: "0.88rem", textDecoration: sub.done ? "line-through" : "none" }}
                      >
                        {sub.text}
                      </span>
                      <IconButton
                        size="sm"
                        tone="destructive"
                        onClick={() => deleteSubtask(task.id, sub.id)}
                        aria-label={`${t.tasks.remove}: ${sub.text}`}
                      >
                        <X size={12} />
                      </IconButton>
                    </div>
                  ))}
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newSubtaskDraft}
                      onChange={(e) => setNewSubtaskDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter") return;
                        const trimmed = newSubtaskDraft.trim();
                        if (!trimmed) return;
                        addSubtask(task.id, trimmed);
                        setNewSubtaskDraft("");
                      }}
                      placeholder={t.tasks.addSubtaskPlaceholder}
                      className="flex-1 min-w-0 rounded-lg px-3 py-1 border border-border bg-input-background text-foreground placeholder:text-muted-foreground outline-none focus:ring-2 focus:ring-inset focus:ring-primary"
                      style={{ fontSize: "0.85rem" }}
                    />
                    <button
                      onClick={() => {
                        const trimmed = newSubtaskDraft.trim();
                        if (!trimmed) return;
                        addSubtask(task.id, trimmed);
                        setNewSubtaskDraft("");
                      }}
                      className="rounded-lg px-2.5 border border-border text-muted-foreground hover:bg-muted flex-shrink-0"
                      aria-label={t.tasks.addSubtaskPlaceholder.replace("…", "")}
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>
              )}
              {editingId !== task.id && expandedIds.has(task.id) && (task.subtasks?.length ?? 0) > 0 && (
                <div className="space-y-1.5 pl-7 pr-2" style={{ flexBasis: "100%" }}>
                  {task.subtasks?.map((sub) => (
                    <div key={sub.id} className="flex items-center gap-2">
                      <button
                        onClick={() => toggleSubtask(task.id, sub.id)}
                        aria-pressed={sub.done}
                        aria-label={sub.text}
                        className="flex-shrink-0 rounded-full border-2 flex items-center justify-center"
                        style={{
                          width: 18,
                          height: 18,
                          borderColor: sub.done ? "var(--primary)" : "var(--muted-foreground)",
                          backgroundColor: sub.done ? "var(--primary)" : "transparent",
                        }}
                      >
                        {sub.done && <Check size={11} color="var(--primary-foreground)" />}
                      </button>
                      <span
                        className="flex-1 min-w-0 truncate"
                        style={{
                          fontSize: "0.88rem",
                          color: "var(--muted-foreground)",
                          textDecoration: sub.done ? "line-through" : "none",
                        }}
                      >
                        {sub.text}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {editingId !== task.id && prepExpandedIds.has(task.id) && hasPrepContent(task.prep) && (
                <div className="space-y-2 pl-7 pr-2" style={{ flexBasis: "100%" }}>
                  {TEN_H_KEYS.filter((k) => (task.prep?.[k] ?? "").trim().length > 0).map((k) => (
                    <div key={k}>
                      <p style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--muted-foreground)" }}>{t.tasks.prep.fields[k]}</p>
                      <p style={{ fontSize: "0.88rem", color: "var(--foreground)", whiteSpace: "pre-wrap" }}>{task.prep![k]}</p>
                    </div>
                  ))}
                </div>
              )}
            </ReorderRow>
              ))}
            </Reorder.Group>
          </Fragment>
        ),
      )}

      {todayTasks.length > 0 && remaining === 0 && (
        <div className="rounded-xl px-4 py-3 flex items-center gap-3 mb-4" style={{ backgroundColor: "var(--orange-bg)" }}>
          <CheckCircle2
            size={20}
            style={{
              color: "var(--orange-text)",
              flexShrink: 0,
            }}
          />
          <p
            style={{
              color: "var(--orange-text)",
              fontWeight: 700,
              fontSize: "0.95rem",
            }}
          >
            {t.tasks.allDoneMessage}
          </p>
        </div>
      )}

      {otherRecurringTasks.length > 0 && (
        <div className="rounded-xl border border-border overflow-hidden mb-4">
          <button
            onClick={() => setOtherOpen((o) => !o)}
            aria-expanded={otherOpen}
            className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-muted text-left"
            style={{ transition: "background-color 0.15s" }}
          >
            <span className="text-muted-foreground" style={{ fontSize: "0.82rem", fontWeight: 700 }}>
              {t.tasks.otherRecurringHeading} ({otherRecurringTasks.length})
            </span>
            {otherOpen ? <ChevronUp size={16} className="text-muted-foreground" /> : <ChevronDown size={16} className="text-muted-foreground" />}
          </button>
          <AnimatedCollapse open={otherOpen}>
            <div className="px-3 pb-3 space-y-1.5">
              {otherRecurringTasks.map((task) => (
                <div key={task.id} className="flex flex-col gap-1 rounded-lg px-2 py-2" style={{ backgroundColor: "var(--surface-1)" }}>
                  {pendingDeleteId === task.id ? (
                    <DeleteConfirm task={task} />
                  ) : (
                    <div className="flex items-center flex-wrap gap-2">
                      {editingId === task.id ? (
                        <div className="flex-1 min-w-0 flex items-center gap-1.5" style={{ flexBasis: 140 }}>
                          <input
                            autoFocus
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") saveEdit(task.id);
                              if (e.key === "Escape") setEditingId(null);
                            }}
                            className="flex-1 min-w-0 rounded-lg px-3 py-1 border border-primary bg-input-background text-foreground outline-none focus:ring-2 focus:ring-inset focus:ring-primary"
                          />
                          <button
                            onClick={() => setRecurrenceModalOpen("edit")}
                            className="flex-shrink-0 rounded-lg p-1.5 border-2 hover:opacity-85"
                            style={{
                              borderColor: editRecurrence ? "var(--primary)" : "var(--border)",
                              backgroundColor: editRecurrence ? "var(--green-bg)" : "transparent",
                              color: editRecurrence ? "var(--green-text)" : "var(--muted-foreground)",
                              transition: "all 0.15s",
                            }}
                            aria-label={recurrenceLabel(editRecurrence)}
                            title={recurrenceLabel(editRecurrence)}
                          >
                            <Repeat size={14} aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <span className="flex-1 min-w-0 text-foreground truncate" style={{ opacity: 0.85, flexBasis: 140 }}>
                          {task.text}
                        </span>
                      )}
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <IconButton
                          size="pill"
                          tone="primary"
                          onClick={() => (editingId === task.id ? saveEdit(task.id) : startEditing(task))}
                          style={{ fontSize: "0.78rem", fontWeight: 700 }}
                          aria-label={`${editingId === task.id ? t.tasks.saveEdit : t.tasks.edit}: ${task.text}`}
                        >
                          {editingId === task.id ? (
                            <Check size={16} />
                          ) : (
                            <>
                              <Pencil size={14} className="sm:hidden" />
                              <span className="hidden sm:inline">{t.tasks.editLabel}</span>
                            </>
                          )}
                        </IconButton>
                        <IconButton size="md" tone="destructive" onClick={() => requestRemove(task)} aria-label={`${t.tasks.remove}: ${task.text}`}>
                          <X size={16} />
                        </IconButton>
                      </div>
                    </div>
                  )}
                  {editingId !== task.id && pendingDeleteId !== task.id && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 self-start max-w-full min-w-0"
                      style={{ backgroundColor: "var(--surface-2)", color: "var(--muted-foreground)", fontSize: "0.7rem", fontWeight: 700 }}
                    >
                      <span className="truncate">
                        {t.tasks.otherRecurringDue} {dueBadge(task)}
                      </span>
                    </span>
                  )}
                </div>
              ))}
            </div>
          </AnimatedCollapse>
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={newText}
          onChange={(e) => setNewText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          placeholder={t.tasks.placeholder}
          className="flex-1 min-w-0 rounded-xl px-4 py-3 border border-border bg-input-background text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
          style={{ transition: "border-color 0.15s" }}
        />
        <div className="flex gap-2">
        <button
          onClick={() => setRecurrenceModalOpen("new")}
          className="rounded-xl px-3 py-3 border-2 flex items-center gap-1.5 hover:opacity-85 flex-shrink-0"
          style={{
            borderColor: newRecurrence ? "var(--primary)" : "var(--border)",
            backgroundColor: newRecurrence ? "var(--green-bg)" : "transparent",
            color: newRecurrence ? "var(--green-text)" : "var(--muted-foreground)",
            fontWeight: 700,
            fontSize: "0.8rem",
            transition: "all 0.15s",
          }}
          aria-label={recurrenceLabel(newRecurrence)}
          title={recurrenceLabel(newRecurrence)}
        >
          <Repeat size={16} aria-hidden="true" />
          {newRecurrence && <span className="hidden sm:inline">{recurrenceBadge(newRecurrence)}</span>}
        </button>
        <button
          onClick={() => setPrepModalOpen("new")}
          className="rounded-xl px-3 py-3 border-2 flex items-center gap-1.5 hover:opacity-85 flex-shrink-0"
          style={{
            borderColor: hasPrepContent(newPrep) ? "var(--primary)" : "var(--border)",
            backgroundColor: hasPrepContent(newPrep) ? "var(--green-bg)" : "transparent",
            color: hasPrepContent(newPrep) ? "var(--green-text)" : "var(--muted-foreground)",
            fontWeight: 700,
            fontSize: "0.8rem",
            transition: "all 0.15s",
          }}
          aria-label={t.tasks.prep.buttonLabel}
          title={t.tasks.prep.buttonLabel}
        >
          <ListChecks size={16} aria-hidden="true" />
        </button>
        <button
          onClick={add}
          aria-label={t.tasks.add}
          className="rounded-xl px-4 py-3 bg-primary text-primary-foreground flex items-center gap-2 hover:opacity-90 flex-shrink-0"
          style={{
            fontWeight: 700,
            transition: "opacity 0.15s",
          }}
        >
          <Plus size={18} />
          <span className="hidden sm:inline">{t.tasks.add}</span>
        </button>
        </div>
      </div>

      {recurrenceModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4"
          style={{ backgroundColor: "rgba(0,0,0,0.45)" }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setRecurrenceModalOpen(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="repeat-dialog-title"
            className="w-full max-w-sm rounded-2xl border border-border flex flex-col steady-modal-dialog"
            style={{ backgroundColor: "var(--card)" }}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
              <h3 id="repeat-dialog-title" className="text-foreground" style={{ fontFamily: "var(--app-font-heading, Nunito)" }}>
                {t.tasks.repeatModalTitle}
              </h3>
              <IconButton size="md" onClick={() => setRecurrenceModalOpen(null)} aria-label={t.tasks.repeatModalDone}>
                <X size={18} />
              </IconButton>
            </div>
            <div className="overflow-y-auto px-5 py-4 space-y-1" style={{ overflowX: "hidden", WebkitOverflowScrolling: "touch" }}>
              <div role="radiogroup" aria-label={t.tasks.repeatModalTitle} className="space-y-1">
                {([undefined, "weekly", "monthly"] as const).map((option) => {
                  const active = modalRecurrence === option;
                  return (
                    <button
                      key={option ?? "none"}
                      role="radio"
                      aria-checked={active}
                      onClick={() => setModalRecurrence(option)}
                      className="w-full flex items-center justify-between rounded-xl px-3 py-2.5 hover:bg-muted text-left"
                      style={{ backgroundColor: active ? "var(--green-bg)" : "transparent", transition: "background-color 0.15s" }}
                    >
                      <span style={{ color: active ? "var(--green-text)" : "var(--foreground)", fontWeight: active ? 700 : 500 }}>
                        {recurrenceLabel(option)}
                      </span>
                      {active && <Check size={16} style={{ color: "var(--green-text)" }} aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
              {modalRecurrence && (
                <div className="pt-3 space-y-2">
                  <label htmlFor="recurrence-start-date" className="block text-foreground" style={{ fontSize: "0.85rem", fontWeight: 700 }}>
                    {t.tasks.firstDueLabel}
                  </label>
                  <input
                    id="recurrence-start-date"
                    type="date"
                    value={modalStartDate}
                    min={today}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      if (!nextDate) return;
                      setModalStartDate(nextDate);
                      const date = new Date(`${nextDate}T00:00:00`);
                      if (modalRecurrence === "weekly") {
                        setModalWeekdays([date.getDay()]);
                      } else if (modalRecurrence === "monthly") {
                        setModalMonthlyDays([date.getDate()]);
                      }
                    }}
                    className="w-full rounded-xl px-3 py-2.5 border border-border bg-input-background text-foreground outline-none focus:border-primary"
                    style={{ boxSizing: "border-box", maxWidth: "100%", WebkitAppearance: "none" }}
                  />
                  {modalNextDate && (
                    <p
                      className="rounded-lg px-3 py-2"
                      style={{ backgroundColor: "var(--green-bg)", color: "var(--green-text)", fontSize: "0.85rem", fontWeight: 700 }}
                    >
                      {t.tasks.nextOccurrenceLabel}: {formatDueDate(modalNextDate)}
                    </p>
                  )}
                </div>
              )}
              {modalRecurrence === "weekly" && (
                <div className="pt-3 space-y-3">
                  <WeekdayPicker value={modalWeekdays} onChange={setModalWeekdays} />
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-muted-foreground" style={{ fontSize: "0.85rem" }}>
                      {t.tasks.repeatEveryLabel}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setModalWeeklyInterval((n) => Math.max(1, n - 1))}
                        disabled={modalWeeklyInterval <= 1}
                        aria-label={t.tasks.decreaseInterval}
                        className="rounded-lg flex items-center justify-center hover:opacity-85 disabled:opacity-40"
                        style={{
                          width: 32,
                          height: 32,
                          fontSize: "1rem",
                          fontWeight: 700,
                          backgroundColor: "var(--surface-1)",
                          color: "var(--foreground)",
                        }}
                      >
                        −
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={52}
                        value={modalWeeklyInterval}
                        onChange={(e) => {
                          const value = Number(e.target.value);
                          if (Number.isFinite(value)) setModalWeeklyInterval(Math.min(52, Math.max(1, value)));
                        }}
                        aria-label={t.tasks.intervalWeeksLabel}
                        className="rounded-lg border border-border bg-input-background text-foreground no-spinner"
                        style={{ width: 52, height: 32, textAlign: "center", fontWeight: 700, boxSizing: "border-box", MozAppearance: "textfield" }}
                      />
                      <button
                        type="button"
                        onClick={() => setModalWeeklyInterval((n) => Math.min(52, n + 1))}
                        disabled={modalWeeklyInterval >= 52}
                        aria-label={t.tasks.increaseInterval}
                        className="rounded-lg flex items-center justify-center hover:opacity-85 disabled:opacity-40"
                        style={{
                          width: 32,
                          height: 32,
                          fontSize: "1rem",
                          fontWeight: 700,
                          backgroundColor: "var(--surface-1)",
                          color: "var(--foreground)",
                        }}
                      >
                        +
                      </button>
                    </div>
                    <span className="text-muted-foreground" style={{ fontSize: "0.85rem" }}>
                      {modalWeeklyInterval === 1 ? t.tasks.weekSingular : t.tasks.weeksPlural}
                    </span>
                  </div>
                </div>
              )}
              {modalRecurrence === "monthly" && (
                <div className="pt-3">
                  <MonthDayPicker value={modalMonthlyDays} onChange={setModalMonthlyDays} />
                </div>
              )}
            </div>
            <div className="px-5 py-4 border-t border-border flex-shrink-0">
              <button
                onClick={() => setRecurrenceModalOpen(null)}
                className="w-full rounded-xl py-3 bg-primary text-primary-foreground hover:opacity-90"
                style={{ fontWeight: 700, transition: "opacity 0.15s" }}
              >
                {t.tasks.repeatModalDone}
              </button>
            </div>
          </div>
        </div>
      )}

      {prepModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4"
          style={{ backgroundColor: "rgba(0,0,0,0.45)" }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setPrepModalOpen(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="prep-dialog-title"
            className="w-full max-w-sm rounded-2xl border border-border flex flex-col steady-modal-dialog"
            style={{ backgroundColor: "var(--card)" }}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
              <h3 id="prep-dialog-title" className="text-foreground" style={{ fontFamily: "var(--app-font-heading, Nunito)" }}>
                {t.tasks.prep.modalTitle}
              </h3>
              <IconButton size="md" onClick={() => setPrepModalOpen(null)} aria-label={t.tasks.prep.modalDone}>
                <X size={18} />
              </IconButton>
            </div>
            <div className="overflow-y-auto px-5 py-4 space-y-3" style={{ overflowX: "hidden", WebkitOverflowScrolling: "touch" }}>
              <p className="text-muted-foreground" style={{ fontSize: "0.85rem", lineHeight: 1.5 }}>{t.tasks.prep.modalIntro}</p>
              {TEN_H_KEYS.map((k) => (
                <div key={k}>
                  <label
                    htmlFor={`prep-field-${k}`}
                    className="block text-foreground mb-1"
                    style={{ fontSize: "0.82rem", fontWeight: 700 }}
                  >
                    {t.tasks.prep.fields[k]}
                  </label>
                  <input
                    id={`prep-field-${k}`}
                    type="text"
                    value={modalPrep[k]}
                    onChange={(e) => setModalPrep((prev) => ({ ...prev, [k]: e.target.value }))}
                    className="w-full rounded-xl px-3 py-2.5 border border-border bg-input-background text-foreground outline-none focus:border-primary"
                    style={{ boxSizing: "border-box", fontSize: "0.9rem" }}
                  />
                </div>
              ))}
            </div>
            <div className="px-5 py-4 border-t border-border flex-shrink-0">
              <button
                onClick={() => setPrepModalOpen(null)}
                className="w-full rounded-xl py-3 bg-primary text-primary-foreground hover:opacity-90"
                style={{ fontWeight: 700, transition: "opacity 0.15s" }}
              >
                {t.tasks.prep.modalDone}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
