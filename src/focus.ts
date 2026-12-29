export interface FocusSession {
  date: string;
  time: string;
  activity: string;
  minutes: number;
}

const DATE_HEADING_RE = /^###\s+(\d{4}-\d{2}-\d{2})\s*$/;
const SESSION_RE = /^\s*[-*]\s+(\d{1,2}:\d{2})\s+(.+?)\s+(\d+)\s*m\s*$/i;

/**
 * Focus note format (Focus/Focus 2026.md):
 *
 * ### 2026-12-27
 * - 09:30 Coding 12m
 */
export function parseFocus(content: string): FocusSession[] {
  const sessions: FocusSession[] = [];
  let date = "";
  for (const line of content.split("\n")) {
    const d = DATE_HEADING_RE.exec(line);
    if (d) {
      date = d[1];
      continue;
    }
    const s = SESSION_RE.exec(line);
    if (!s || !date) continue;
    const [h, m] = s[1].split(":").map(Number);
    sessions.push({
      date,
      time: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
      activity: s[2].trim(),
      minutes: Number(s[3]),
    });
  }
  return sessions;
}

/** Newest first: by date, then by time. */
export function recentSessions(content: string, count: number): FocusSession[] {
  return parseFocus(content)
    .slice()
    .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`))
    .slice(0, count);
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0) return `${h}H ${m}M`;
  return `${m}M`;
}

export function formatClock(date: Date): string {
  let h = date.getHours();
  const suffix = h >= 12 ? "PM" : "AM";
  h = h % 12;
  if (h === 0) h = 12;
  const m = String(date.getMinutes()).padStart(2, "0");
  return `${String(h).padStart(2, "0")}:${m} ${suffix}`;
}
