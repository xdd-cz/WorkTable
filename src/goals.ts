export type GoalKind = "monthly" | "weekly";

export interface Goal {
  /** 0-based line index in the year note. */
  line: number;
  text: string;
  done: boolean;
}

export interface PeriodGoals {
  monthly: Goal[];
  weekly: Goal[];
}

export interface Period {
  year: number;
  /** 0 = January. */
  monthIndex: number;
  /** 1-based week of the month, Monday start. */
  week: number;
}

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export const TASK_RE = /^(\s*[-*]\s+\[)([ xX])(\]\s+)(.*)$/;
const MONTH_HEADING_RE = /^#\s+(.+?)\s*$/;
const WEEK_HEADING_RE = /^##\s+week\s+(\d+)\s*$/i;

export function yearNotePath(year: number): string {
  return `Goals/${year}.md`;
}

export function focusNotePath(year: number): string {
  return `Focus/Focus ${year}.md`;
}

export function periodFor(date: Date): Period {
  const year = date.getFullYear();
  const monthIndex = date.getMonth();
  const first = new Date(year, monthIndex, 1);
  const offset = (first.getDay() + 6) % 7; // Monday = 0
  const week = Math.floor((date.getDate() - 1 + offset) / 7) + 1;
  return { year, monthIndex, week };
}

function monthHeadingIndex(text: string): number {
  const clean = text.trim().toLowerCase();
  return MONTH_NAMES.findIndex(
    (name) => clean === name.toLowerCase() || clean.startsWith(name.toLowerCase() + " ")
  );
}

function findMonthLine(lines: string[], monthIndex: number): number {
  for (let i = 0; i < lines.length; i++) {
    const m = MONTH_HEADING_RE.exec(lines[i]);
    if (m && monthHeadingIndex(m[1]) === monthIndex) return i;
  }
  return -1;
}

/** Index of the first month heading that comes after the given month. */
function findNextMonthLine(lines: string[], monthIndex: number, from = 0): number {
  for (let i = from; i < lines.length; i++) {
    const m = MONTH_HEADING_RE.exec(lines[i]);
    if (m && monthHeadingIndex(m[1]) > monthIndex) return i;
  }
  return -1;
}

export function parseGoals(content: string, period: Period): PeriodGoals {
  const lines = content.split("\n");
  let inMonth = false;
  let inWeekSection = false;
  let inWeek = false;
  const monthly: Goal[] = [];
  const weekly: Goal[] = [];
  const monthIndex = monthHeadingIndex(MONTH_NAMES[period.monthIndex]);

  lines.forEach((line, i) => {
    const monthHeading = MONTH_HEADING_RE.exec(line);
    if (monthHeading) {
      inMonth = monthHeadingIndex(monthHeading[1]) === monthIndex;
      inWeekSection = false;
      inWeek = false;
      return;
    }
    if (/^##\s/.test(line)) {
      inWeekSection = true;
      const weekHeading = WEEK_HEADING_RE.exec(line);
      inWeek = inMonth && !!weekHeading && Number(weekHeading[1]) === period.week;
      return;
    }
    const task = TASK_RE.exec(line);
    if (!task) return;
    const goal: Goal = { line: i, text: task[4].trim(), done: task[2] !== " " };
    if (inMonth && !inWeekSection) monthly.push(goal);
    if (inWeek) weekly.push(goal);
  });

  return { monthly, weekly };
}

function taskLine(text: string): string {
  return `- [ ] ${text}`;
}

function normalizeLines(lines: string[]): string[] {
  const out: string[] = [];
  for (const line of lines) {
    if (line.trim() === "") {
      if (out.length === 0 || out[out.length - 1] === "") continue;
      out.push("");
    } else {
      out.push(line);
    }
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  return out;
}

function ensureMonth(lines: string[], monthIndex: number): number {
  const found = findMonthLine(lines, monthIndex);
  if (found !== -1) return found;
  const heading = `# ${MONTH_NAMES[monthIndex]}`;
  const before = findNextMonthLine(lines, monthIndex);
  if (before !== -1) {
    lines.splice(before, 0, heading, "");
    return before;
  }
  if (lines.length && lines[lines.length - 1].trim() !== "") lines.push("");
  lines.push(heading, "");
  return lines.length - 2;
}

function nextMonthFrom(lines: string[], from: number): number {
  for (let i = from; i < lines.length; i++) {
    if (MONTH_HEADING_RE.test(lines[i])) return i;
  }
  return -1;
}

function ensureWeek(lines: string[], monthLine: number, week: number): number {
  const monthEnd = nextMonthFrom(lines, monthLine + 1);
  const end = monthEnd === -1 ? lines.length : monthEnd;
  let insertAt = end;
  for (let i = monthLine + 1; i < end; i++) {
    const m = WEEK_HEADING_RE.exec(lines[i]);
    if (!m) continue;
    const n = Number(m[1]);
    if (n === week) return i;
    if (n > week && insertAt === end) insertAt = i;
  }
  const heading = `## week ${week}`;
  lines.splice(insertAt, 0, heading, "");
  return insertAt;
}

export function addGoal(
  content: string,
  period: Period,
  kind: GoalKind,
  text: string
): string {
  const clean = text.trim();
  if (!clean) return content;
  const lines = content.split("\n");
  const monthLine = ensureMonth(lines, period.monthIndex);
  let monthEnd = nextMonthFrom(lines, monthLine + 1);
  const monthLimit = monthEnd === -1 ? lines.length : monthEnd;

  if (kind === "monthly") {
    let lastTask = -1;
    for (let i = monthLine + 1; i < monthLimit; i++) {
      if (/^##\s/.test(lines[i])) break;
      if (TASK_RE.test(lines[i])) lastTask = i;
    }
    lines.splice(lastTask !== -1 ? lastTask + 1 : monthLine + 1, 0, taskLine(clean));
  } else {
    const weekLine = ensureWeek(lines, monthLine, period.week);
    monthEnd = nextMonthFrom(lines, monthLine + 1);
    const end = monthEnd === -1 ? lines.length : monthEnd;
    let weekEnd = end;
    for (let i = weekLine + 1; i < end; i++) {
      if (/^##?\s/.test(lines[i])) {
        weekEnd = i;
        break;
      }
    }
    let lastTask = -1;
    for (let i = weekLine + 1; i < weekEnd; i++) {
      if (TASK_RE.test(lines[i])) lastTask = i;
    }
    lines.splice(lastTask !== -1 ? lastTask + 1 : weekLine + 1, 0, taskLine(clean));
  }

  return normalizeLines(lines).join("\n") + "\n";
}

export function toggleGoal(content: string, line: number): string {
  const lines = content.split("\n");
  if (line < 0 || line >= lines.length) return content;
  const m = TASK_RE.exec(lines[line]);
  if (!m) return content;
  lines[line] = `${m[1]}${m[2] === " " ? "x" : " "}${m[3]}${m[4]}`;
  return lines.join("\n");
}

export function renameGoal(content: string, line: number, text: string): string {
  const clean = text.trim();
  const lines = content.split("\n");
  if (!clean || line < 0 || line >= lines.length) return content;
  const m = TASK_RE.exec(lines[line]);
  if (!m) return content;
  lines[line] = `${m[1]}${m[2]}${m[3]}${clean}`;
  return lines.join("\n");
}

/** Move a goal task line to the position of another goal line. */
export function moveGoal(content: string, fromLine: number, toLine: number): string {
  const lines = content.split("\n");
  if (
    fromLine === toLine ||
    fromLine < 0 ||
    toLine < 0 ||
    fromLine >= lines.length ||
    toLine >= lines.length ||
    !TASK_RE.test(lines[fromLine]) ||
    !TASK_RE.test(lines[toLine])
  ) {
    return content;
  }
  const [moved] = lines.splice(fromLine, 1);
  lines.splice(toLine, 0, moved);
  return lines.join("\n");
}

export function deleteGoal(content: string, line: number): string {
  const lines = content.split("\n");
  if (line < 0 || line >= lines.length || !TASK_RE.test(lines[line])) return content;
  lines.splice(line, 1);
  return normalizeLines(lines).join("\n") + "\n";
}

export function completion(goals: Goal[]): number {
  if (goals.length === 0) return 0;
  return Math.round((goals.filter((g) => g.done).length / goals.length) * 100);
}
