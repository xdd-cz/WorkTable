import { ItemView, TFile, TFolder, WorkspaceLeaf, normalizePath } from "obsidian";
import {
  Goal,
  GoalKind,
  MONTH_NAMES,
  Period,
  PeriodGoals,
  addGoal,
  completion,
  deleteGoal,
  focusNotePath,
  moveGoal,
  parseGoals,
  periodFor,
  renameGoal,
  toggleGoal,
  yearNotePath,
} from "./goals";
import { FocusSession, formatClock, formatDuration, recentSessions } from "./focus";

export const VIEW_TYPE_HOME = "work-table-home";

const MAX_ROWS = 4;
const CANVAS_WIDTH = 1280;
const CANVAS_HEIGHT = 832;
const PROJECTS_FOLDER = "Projects";
const LAYOUT_KEY = "work-table-layout";
// Part of an object that must stay inside the safe zone (34%). The other 66%
// acts as an imaginary padding that may hang outside the safe zone.
const KEEP_INSIDE = 0.34;

type Point = { x: number; y: number };

interface ProjectEntry {
  name: string;
  path: string;
}

interface HomeData {
  period: Period;
  goals: PeriodGoals;
  yearPath: string;
  projects: ProjectEntry[];
  recent: FocusSession[];
}

type Screen = { kind: "home" } | { kind: "placeholder"; goalKind: GoalKind };

export class HomeView extends ItemView {
  private screen: Screen = { kind: "home" };
  private editing: GoalKind | null = null;
  private showAllProjects = false;
  private writing = false;
  private renderSeq = 0;
  private reloadTimer: number | null = null;
  private doneTimers: Partial<Record<GoalKind, number>> = {};
  // The done-sink delay is per card (weekly / monthly). A tick in one card
  // must not change the order of the other card.
  private doneSortAt: Record<GoalKind, number> = { weekly: 0, monthly: 0 };
  private resizeObserver: ResizeObserver | null = null;
  private scale = 1;
  private offsets: Record<string, Point> = {};
  // Extra rotation in degrees, added on top of the design angle of an object.
  private rotations: Record<string, number> = {};
  // Goals that were just ticked. Their strike line animates once.
  private strikeIn = new Set<string>();
  // Goals that were just unticked. Their strike line leaves once.
  private strikeOut = new Set<string>();
  // Lit segment count of each progress bar at the last render, so a click
  // only animates the segments that just turned on.
  private litCount: Record<string, number> = {};
  private suppressClick = false;
  private projectsHeight = 0;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_HOME;
  }

  getDisplayText(): string {
    return "Work Table";
  }

  getIcon(): string {
    return "table-2";
  }

  async onOpen(): Promise<void> {
    this.contentEl.addClass("wt-host");
    try {
      const saved = JSON.parse(window.localStorage.getItem(this.layoutKey()) ?? "{}");
      if (saved && typeof saved === "object") this.offsets = saved as Record<string, Point>;
    } catch {
      this.offsets = {};
    }
    try {
      const saved = JSON.parse(window.localStorage.getItem(this.rotationKey()) ?? "{}");
      if (saved && typeof saved === "object") this.rotations = saved as Record<string, number>;
    } catch {
      this.rotations = {};
    }

    this.registerEvent(this.app.vault.on("modify", (f) => this.onVaultChange(f.path)));
    this.registerEvent(this.app.vault.on("create", (f) => this.onVaultChange(f.path)));
    this.registerEvent(this.app.vault.on("delete", (f) => this.onVaultChange(f.path)));
    this.registerEvent(
      this.app.vault.on("rename", (f, oldPath) => {
        this.onVaultChange(f.path);
        this.onVaultChange(oldPath);
      })
    );

    this.registerInterval(
      window.setInterval(() => {
        const el = this.contentEl.querySelector<HTMLElement>(".wt-phone-clock");
        if (el) el.textContent = this.clockText();
      }, 10000)
    );

    this.resizeObserver = new ResizeObserver(() => this.applyScale());
    this.resizeObserver.observe(this.contentEl);

    await this.render();
  }

  async onClose(): Promise<void> {
    if (this.reloadTimer !== null) window.clearTimeout(this.reloadTimer);
    for (const timer of Object.values(this.doneTimers)) {
      if (timer !== undefined) window.clearTimeout(timer);
    }
    this.doneTimers = {};
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }

  private onVaultChange(path: string): void {
    if (this.writing || !this.isRelevant(path)) return;
    if (this.reloadTimer !== null) window.clearTimeout(this.reloadTimer);
    this.reloadTimer = window.setTimeout(() => {
      this.reloadTimer = null;
      void this.render();
    }, 150);
  }

  private isRelevant(path: string): boolean {
    const year = new Date().getFullYear();
    return (
      path === normalizePath(yearNotePath(year)) ||
      path === normalizePath(focusNotePath(year)) ||
      path.startsWith(PROJECTS_FOLDER + "/")
    );
  }

  private async loadData(): Promise<HomeData> {
    const now = new Date();
    const period = periodFor(now);
    const yearPath = normalizePath(yearNotePath(period.year));

    let goals: PeriodGoals = { monthly: [], weekly: [] };
    const yearFile = this.app.vault.getAbstractFileByPath(yearPath);
    if (yearFile instanceof TFile) {
      goals = parseGoals(await this.app.vault.cachedRead(yearFile), period);
    }

    let recent: FocusSession[] = [];
    const focusFile = this.app.vault.getAbstractFileByPath(
      normalizePath(focusNotePath(period.year))
    );
    if (focusFile instanceof TFile) {
      recent = recentSessions(await this.app.vault.cachedRead(focusFile), 2);
    }

    return { period, goals, yearPath, projects: this.loadProjects(), recent };
  }

  private loadProjects(): ProjectEntry[] {
    const folder = this.app.vault.getAbstractFileByPath(PROJECTS_FOLDER);
    if (!(folder instanceof TFolder)) return [];
    const projects: ProjectEntry[] = [];
    for (const child of folder.children) {
      if (!(child instanceof TFolder)) continue;
      const note = this.app.vault.getAbstractFileByPath(
        normalizePath(`${PROJECTS_FOLDER}/${child.name}/${child.name}.md`)
      );
      if (note instanceof TFile) projects.push({ name: child.name, path: note.path });
    }
    return projects.sort((a, b) => a.name.localeCompare(b.name));
  }

  // Done goals sink to the bottom of their card only after they stay done for
  // 2.5 seconds. Unticking cancels the wait, so the goal stays where it is.
  private scheduleDoneSort(kind: GoalKind, willBeDone: boolean): void {
    const existing = this.doneTimers[kind];
    if (existing !== undefined) {
      window.clearTimeout(existing);
      delete this.doneTimers[kind];
    }
    if (!willBeDone) {
      this.doneSortAt[kind] = 0;
      return;
    }
    this.doneSortAt[kind] = Date.now() + 2500;
    this.doneTimers[kind] = window.setTimeout(() => {
      delete this.doneTimers[kind];
      void this.render();
    }, 2500);
  }

  private orderGoals(kind: GoalKind, goals: Goal[]): Goal[] {
    if (Date.now() < this.doneSortAt[kind]) return goals;
    // Stable: done goals go last, open goals keep their note order.
    return [...goals.filter((g) => !g.done), ...goals.filter((g) => g.done)];
  }

  private async render(): Promise<void> {
    const seq = ++this.renderSeq;
    const data = await this.loadData();
    if (seq !== this.renderSeq) return;

    const root = this.contentEl;
    root.empty();
    root.addClass("wt-host");

    const stage = root.createDiv({ cls: "wt-stage" });
    // Full-bleed overlay on the stage background. It is stretched over the
    // whole pane (never letterboxed) and sits under the canvas.
    stage.createDiv({ cls: "wt-art wt-stage-overlay" });

    if (this.screen.kind === "placeholder") {
      this.renderPlaceholder(stage, this.screen.goalKind);
      return;
    }

    const canvas = stage.createDiv({ cls: "wt-canvas" });
    this.renderDecor(canvas);
    canvas.createEl("h1", { cls: "wt-welcome", text: "Welcome back" });
    this.renderProgress(canvas, "This week", "wt-pill-week", completion(data.goals.weekly));
    this.renderProgress(canvas, "This month", "wt-pill-month", completion(data.goals.monthly));
    this.renderGoalCard(canvas, "weekly", "Weekly goal", "wt-card-weekly", data.goals.weekly, data);
    this.renderGoalCard(canvas, "monthly", "Monthly goal", "wt-card-monthly", data.goals.monthly, data);
    this.renderProjectsCard(canvas, data);
    this.renderPhone(canvas, data.recent);
    this.applyOffsets(canvas);
    const projectsCard = canvas.querySelector<HTMLElement>(".wt-card-projects");
    if (projectsCard) {
      const canvasRect = canvas.getBoundingClientRect();
      const s = canvasRect.width / CANVAS_WIDTH;
      const height = s > 0 ? projectsCard.getBoundingClientRect().height / s : 0;
      // When "Show all" grows the card, keep it fully inside so no row is cut.
      const grew = this.projectsHeight > 0 && height > this.projectsHeight + 0.5;
      this.clampElement(canvas, projectsCard, grew);
      this.projectsHeight = height;
    }
    this.attachDrag(canvas);
    this.attachRotateHandles(canvas);
    this.applyOffsets(canvas);
    this.applyScale();
    // Only the goals changed in the last step animate their strike line.
    this.strikeIn.clear();
    this.strikeOut.clear();
  }

  private applyScale(): void {
    const root = this.contentEl;
    const canvas = root.querySelector<HTMLElement>(".wt-canvas");
    if (!canvas) return;
    const w = root.clientWidth;
    const h = root.clientHeight;
    if (w === 0 || h === 0) return;
    const scale = Math.min(1, w / CANVAS_WIDTH, h / CANVAS_HEIGHT);
    this.scale = scale;
    const left = Math.max(0, (w - CANVAS_WIDTH * scale) / 2);
    const top = Math.max(0, (h - CANVAS_HEIGHT * scale) / 2);
    canvas.style.left = `${left}px`;
    canvas.style.top = `${top}px`;
    canvas.style.transform = `scale(${scale})`;
  }

  private applyOffsets(canvas: HTMLElement): void {
    canvas.querySelectorAll<HTMLElement>("[data-drag]").forEach((el) => {
      const key = el.dataset.drag ?? "";
      const off = this.offsets[key];
      el.style.translate = off ? `${off.x}px ${off.y}px` : "";
      const rot = this.rotations[key];
      el.style.setProperty("--wt-rot-extra", rot ? `${rot}deg` : "0deg");
    });
  }

  private rotationKey(): string {
    return `${LAYOUT_KEY}-rotation-${this.app.vault.getName()}`;
  }

  private saveRotations(): void {
    try {
      window.localStorage.setItem(this.rotationKey(), JSON.stringify(this.rotations));
    } catch {
      // Layout save is optional.
    }
  }

  private applyRotation(el: HTMLElement, deg: number): void {
    el.style.setProperty("--wt-rot-extra", `${deg}deg`);
  }

  // A small invisible zone in each corner. Drag a corner to turn the object
  // around its centre; the pointer shows a round arrow there. The slab group
  // keeps its shape clip, so it can move but not turn.
  private attachRotateHandles(canvas: HTMLElement): void {
    canvas.querySelectorAll<HTMLElement>("[data-drag]").forEach((el) => {
      const key = el.dataset.drag ?? "";
      if (key === "projects-art") return;
      if (el.querySelector(":scope > .wt-rot-handles")) return;
      const wrap = el.createDiv({ cls: "wt-rot-handles" });
      for (const corner of ["tl", "tr", "br", "bl"]) {
        const handle = wrap.createDiv({ cls: `wt-rot-handle wt-rot-${corner}` });
        handle.setAttr("role", "button");
        handle.setAttr("aria-label", "Rotate");
        handle.addEventListener("pointerdown", (e) => this.startRotate(canvas, el, e));
      }
    });
  }

  private startRotate(canvas: HTMLElement, el: HTMLElement, e: PointerEvent): void {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const canvasRect = canvas.getBoundingClientRect();
    if (canvasRect.width === 0) return;
    const s = canvasRect.width / CANVAS_WIDTH;
    const rect = el.getBoundingClientRect();
    const cx = (rect.left + rect.width / 2 - canvasRect.left) / s;
    const cy = (rect.top + rect.height / 2 - canvasRect.top) / s;
    const angleAt = (ev: PointerEvent): number => {
      const x = (ev.clientX - canvasRect.left) / s;
      const y = (ev.clientY - canvasRect.top) / s;
      return (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
    };
    const key = el.dataset.drag ?? "";
    const startRot = this.rotations[key] ?? 0;
    let prev = angleAt(e);
    let total = 0;
    let next = startRot;
    el.addClass("wt-rotating");
    this.suppressClick = true;

    const onMove = (ev: PointerEvent): void => {
      const a = angleAt(ev);
      let d = a - prev;
      if (d > 180) d -= 360;
      if (d < -180) d += 360;
      total += d;
      prev = a;
      next = startRot + total;
      this.applyRotation(el, next);
    };

    const onUp = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      el.removeClass("wt-rotating");
      this.rotations[key] = Math.round(next * 10) / 10;
      this.saveRotations();
      window.setTimeout(() => {
        this.suppressClick = false;
      }, 80);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  private layoutKey(): string {
    return `${LAYOUT_KEY}-${this.app.vault.getName()}`;
  }

  private saveOffsets(): void {
    try {
      window.localStorage.setItem(this.layoutKey(), JSON.stringify(this.offsets));
    } catch {
      // Layout save is optional.
    }
  }

  // Clamp a saved element position. With keepInside=false the drag rule is
  // used: at least KEEP_INSIDE (34%) of the box stays inside the safe zone on
  // the side opposite to the drag. With keepInside=true the full box is forced
  // back inside (used when the Projects card grows with "Show all").
  private clampElement(canvas: HTMLElement, el: HTMLElement | null, keepInside: boolean): void {
    if (!el) return;
    const key = el.dataset.drag ?? "";
    const canvasRect = canvas.getBoundingClientRect();
    if (canvasRect.width === 0) return;
    const s = canvasRect.width / CANVAS_WIDTH;
    const r = el.getBoundingClientRect();
    const left = (r.left - canvasRect.left) / s;
    const top = (r.top - canvasRect.top) / s;
    const right = (r.right - canvasRect.left) / s;
    const bottom = (r.bottom - canvasRect.top) / s;
    const w = right - left;
    const h = bottom - top;
    let adjX = 0;
    let adjY = 0;
    if (keepInside) {
      if (w <= CANVAS_WIDTH) {
        if (left < 0) adjX = -left;
        else if (right > CANVAS_WIDTH) adjX = CANVAS_WIDTH - right;
      }
      if (h <= CANVAS_HEIGHT) {
        if (top < 0) adjY = -top;
        else if (bottom > CANVAS_HEIGHT) adjY = CANVAS_HEIGHT - bottom;
      }
    } else {
      if (right < KEEP_INSIDE * w) adjX = KEEP_INSIDE * w - right;
      else if (left > CANVAS_WIDTH - KEEP_INSIDE * w) adjX = CANVAS_WIDTH - KEEP_INSIDE * w - left;
      if (bottom < KEEP_INSIDE * h) adjY = KEEP_INSIDE * h - bottom;
      else if (top > CANVAS_HEIGHT - KEEP_INSIDE * h) adjY = CANVAS_HEIGHT - KEEP_INSIDE * h - top;
    }
    if (adjX === 0 && adjY === 0) return;
    const off = this.offsets[key] ?? { x: 0, y: 0 };
    off.x += adjX;
    off.y += adjY;
    this.offsets[key] = off;
    el.style.translate = `${off.x}px ${off.y}px`;
    this.saveOffsets();
  }

  private attachDrag(canvas: HTMLElement): void {
    canvas.addEventListener("click", (e) => {
      if (!this.suppressClick) return;
      this.suppressClick = false;
      e.stopPropagation();
      e.preventDefault();
    }, true);

    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement;
      const el = target.closest<HTMLElement>("[data-drag]");
      if (!el) return;
      if (target.closest("button, input, a, textarea, select, .wt-rot-handle")) return;
      // Goal rows are HTML5-draggable in edit mode; do not also drag the card.
      if (target.closest(".wt-goal-edit")) return;
      const canvasRect = canvas.getBoundingClientRect();
      if (canvasRect.width === 0) return;
      const s = canvasRect.width / CANVAS_WIDTH;
      const key = el.dataset.drag ?? "";
      const startOff = { ...(this.offsets[key] ?? { x: 0, y: 0 }) };
      const startRect = el.getBoundingClientRect();
      const startLeft = (startRect.left - canvasRect.left) / s - startOff.x;
      const startTop = (startRect.top - canvasRect.top) / s - startOff.y;
      const startRight = (startRect.right - canvasRect.left) / s - startOff.x;
      const startBottom = (startRect.bottom - canvasRect.top) / s - startOff.y;
      const startX = e.clientX;
      const startY = e.clientY;
      let moved = false;
      let next = startOff;

      const onMove = (ev: PointerEvent): void => {
        const dx = (ev.clientX - startX) / s;
        const dy = (ev.clientY - startY) / s;
        if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
        if (!moved) {
          moved = true;
          el.addClass("wt-dragging");
        }
        // Drag padding rule: an object may leave the safe zone, but 34% of
        // its box must stay inside. When dragging down, the top edge stops at
        // 34% of the object above the bottom of the zone (same for the other
        // three sides).
        const w = startRight - startLeft;
        const h = startBottom - startTop;
        let nx = startOff.x + dx;
        let ny = startOff.y + dy;
        nx = Math.min(
          Math.max(nx, KEEP_INSIDE * w - startRight),
          CANVAS_WIDTH - KEEP_INSIDE * w - startLeft
        );
        ny = Math.min(
          Math.max(ny, KEEP_INSIDE * h - startBottom),
          CANVAS_HEIGHT - KEEP_INSIDE * h - startTop
        );
        next = { x: nx, y: ny };
        el.style.translate = `${nx}px ${ny}px`;
      };

      const onUp = (): void => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        el.removeClass("wt-dragging");
        if (!moved) return;
        this.offsets[key] = next;
        this.saveOffsets();
        this.suppressClick = true;
        window.setTimeout(() => {
          this.suppressClick = false;
        }, 80);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
      e.preventDefault();
    });
  }

  private clockText(): string {
    return formatClock(new Date()).replace(" ", "\n");
  }

  private renderDecor(canvas: HTMLElement): void {
    canvas.createDiv({ cls: "wt-art wt-art-deco-grid" });
    const tile = canvas.createDiv({ cls: "wt-art wt-art-deco-tile" });
    tile.setAttr("data-drag", "tile");
    const art = canvas.createDiv({ cls: "wt-drag-group" });
    art.setAttr("data-drag", "projects-art");
    art.createDiv({ cls: "wt-art wt-art-deco-projects" });
    art.createDiv({ cls: "wt-word", text: "Projects" });
  }

  private renderProgress(
    parent: HTMLElement,
    label: string,
    cls: string,
    percent: number
  ): void {
    const pill = parent.createDiv({ cls: `wt-pill ${cls}` });
    pill.setAttr("data-drag", cls);
    pill.setAttr("title", `${percent}% done`);
    pill.setAttr("aria-label", `${label}: ${percent}% done`);
    // Design: 15 segments in a dark navy box; the label is drawn over the bar.
    const bar = pill.createDiv({ cls: "wt-pill-bar" });
    const total = 15;
    const lit = Math.round((percent / 100) * total);
    const before = this.litCount[cls] ?? lit;
    for (let i = 0; i < total; i++) {
      const on = i < lit;
      const grow = on && i >= before;
      const seg = bar.createDiv({ cls: `wt-seg${on ? " is-on" : ""}${grow ? " wt-seg-grow" : ""}` });
      // Only the segments that just turned on run the short fade in.
      if (grow) seg.setAttr("style", `--i: ${i - before}`);
    }
    this.litCount[cls] = lit;
    pill.createSpan({ cls: "wt-pill-label", text: label });
  }

  private renderGoalCard(
    parent: HTMLElement,
    kind: GoalKind,
    title: string,
    cls: string,
    goals: Goal[],
    data: HomeData
  ): void {
    const editing = this.editing === kind;
    const card = parent.createDiv({
      cls: `wt-card ${cls}${editing ? " wt-editing" : ""}`,
    });
    card.setAttr("data-drag", cls);
    card.createEl("h2", { cls: "wt-card-title", text: title });

    const ordered = this.orderGoals(kind, goals);
    const list = card.createDiv({ cls: "wt-goals" });
    if (goals.length === 0) {
      const empty = kind === "weekly" ? "No goals for this week yet." : "No goals for this month yet.";
      list.createDiv({ cls: "wt-empty", text: empty });
    }
    for (const goal of ordered.slice(0, MAX_ROWS)) {
      if (editing) this.renderGoalEditRow(list, goal, data, kind);
      else this.renderGoalRow(list, goal, data, kind);
    }
    // Only open goals count for the "more" line. If the only goal that does
    // not fit is done, the line is not needed.
    const hiddenOpen = ordered.slice(MAX_ROWS).filter((g) => !g.done).length;
    if (hiddenOpen > 0) {
      list.createDiv({
        cls: "wt-more",
        text: `${hiddenOpen} more goal${hiddenOpen === 1 ? "" : "s"}...`,
      });
    }

    if (editing) {
      const addRow = card.createDiv({ cls: "wt-add-row" });
      const input = addRow.createEl("input", {
        cls: "wt-input",
        attr: { type: "text", placeholder: "Add a goal..." },
      });
      const addBtn = addRow.createEl("button", { cls: "wt-link-btn", text: "Add" });
      const commit = async (): Promise<void> => {
        const value = input.value.trim();
        if (!value) return;
        input.value = "";
        await this.updateYear((content) => addGoal(content, data.period, kind, value));
      };
      addBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        void commit();
      });
      input.addEventListener("click", (e) => e.stopPropagation());
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          void commit();
        } else if (e.key === "Escape") {
          this.editing = null;
          void this.render();
        }
      });
    }

    const footer = card.createDiv({ cls: "wt-card-footer" });
    if (editing) {
      const done = footer.createEl("button", { cls: "wt-link-btn", text: "Done" });
      done.addEventListener("click", (e) => {
        e.stopPropagation();
        this.editing = null;
        void this.render();
      });
    } else {
      const edit = footer.createEl("button", { cls: "wt-link-btn", text: "Edit" });
      edit.addEventListener("click", (e) => {
        e.stopPropagation();
        this.editing = kind;
        void this.render();
      });
      const view = footer.createEl("button", { cls: "wt-link-btn", text: "View" });
      view.addEventListener("click", (e) => {
        e.stopPropagation();
        void this.openNote(data.yearPath);
      });
    }

    card.addEventListener("click", (e) => {
      if (this.editing) return;
      const target = e.target as HTMLElement;
      if (target.closest("button, input, .wt-rot-handle")) return;
      this.screen = { kind: "placeholder", goalKind: kind };
      void this.render();
    });
  }

  private renderGoalRow(list: HTMLElement, goal: Goal, data: HomeData, kind: GoalKind): void {
    const row = list.createDiv({ cls: "wt-goal-row" });
    const box = row.createEl("button", {
      cls: `wt-checkbox${goal.done ? " is-done" : ""}`,
      attr: { type: "button", "aria-label": goal.done ? "Mark as not done" : "Mark as done" },
    });
    const fresh = goal.done && this.strikeIn.has(`${kind}:${goal.line}`);
    const leaving = !goal.done && this.strikeOut.has(`${kind}:${goal.line}`);
    row.createSpan({
      cls: `wt-goal-text${goal.done ? " is-done" : ""}${fresh ? " wt-strike-in" : ""}${
        leaving ? " wt-unstrike" : ""
      }`,
      text: goal.text,
    });
    box.addEventListener("click", (e) => {
      e.stopPropagation();
      if (goal.done) this.strikeOut.add(`${kind}:${goal.line}`);
      else this.strikeIn.add(`${kind}:${goal.line}`);
      this.scheduleDoneSort(kind, !goal.done);
      void this.updateYear((content) => toggleGoal(content, goal.line), data.period);
    });
  }

  private renderGoalEditRow(
    list: HTMLElement,
    goal: Goal,
    data: HomeData,
    kind: GoalKind
  ): void {
    const row = list.createDiv({ cls: "wt-goal-row wt-goal-edit" });
    const box = row.createEl("button", {
      cls: `wt-checkbox${goal.done ? " is-done" : ""}`,
      attr: { type: "button", "aria-label": goal.done ? "Mark as not done" : "Mark as done" },
    });
    box.addEventListener("click", (e) => {
      e.stopPropagation();
      this.scheduleDoneSort(kind, !goal.done);
      void this.updateYear((content) => toggleGoal(content, goal.line), data.period);
    });

    // Drag a goal row onto another row to change the order in the note.
    row.setAttr("draggable", "true");
    row.setAttr("title", "Drag to reorder");
    row.addEventListener("dragstart", (e) => {
      if ((e.target as HTMLElement).closest("input, button")) {
        e.preventDefault();
        return;
      }
      if (e.dataTransfer) {
        e.dataTransfer.setData("text/plain", String(goal.line));
        e.dataTransfer.effectAllowed = "move";
      }
      row.addClass("wt-goal-dragging");
    });
    row.addEventListener("dragend", () => row.removeClass("wt-goal-dragging"));
    row.addEventListener("dragover", (e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      row.addClass("wt-goal-over");
    });
    row.addEventListener("dragleave", () => row.removeClass("wt-goal-over"));
    row.addEventListener("drop", (e) => {
      e.preventDefault();
      row.removeClass("wt-goal-over");
      const raw = e.dataTransfer?.getData("text/plain") ?? "";
      const from = Number(raw);
      if (!Number.isInteger(from) || from === goal.line) return;
      void this.updateYear((content) => moveGoal(content, from, goal.line), data.period);
    });

    const input = row.createEl("input", { cls: "wt-input", attr: { type: "text" } });
    input.value = goal.text;
    input.addEventListener("click", (e) => e.stopPropagation());
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        input.blur();
      } else if (e.key === "Escape") {
        input.value = goal.text;
        input.blur();
      }
    });
    input.addEventListener("blur", () => {
      const value = input.value.trim();
      if (value === goal.text) return;
      if (!value) {
        input.value = goal.text;
        return;
      }
      void this.updateYear((content) => renameGoal(content, goal.line, value), data.period);
    });

    const del = row.createEl("button", {
      cls: "wt-delete-btn",
      text: "×",
      attr: { type: "button", "aria-label": "Delete goal" },
    });
    del.addEventListener("mousedown", (e) => e.preventDefault());
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      void this.updateYear((content) => deleteGoal(content, goal.line), data.period);
    });
  }

  private renderProjectsCard(parent: HTMLElement, data: HomeData): void {
    const card = parent.createDiv({ cls: "wt-card wt-card-projects" });
    card.setAttr("data-drag", "wt-card-projects");
    card.createEl("h2", { cls: "wt-card-title", text: "Projects" });
    const list = card.createDiv({ cls: "wt-goals" });

    if (data.projects.length === 0) {
      list.createDiv({ cls: "wt-empty", text: "No projects yet." });
    }
    const shown = this.showAllProjects ? data.projects : data.projects.slice(0, MAX_ROWS);
    for (const project of shown) {
      const row = list.createDiv({ cls: "wt-goal-row wt-project-row" });
      row.createSpan({ cls: "wt-goal-text wt-project-name", text: project.name });
      row.addEventListener("click", (e) => {
        e.stopPropagation();
        void this.openNote(project.path);
      });
    }
    if (data.projects.length > MAX_ROWS) {
      const more = list.createDiv({
        cls: "wt-more wt-more-btn",
        text: this.showAllProjects
          ? "Show less"
          : `${data.projects.length - MAX_ROWS} more projects...`,
      });
      more.addEventListener("click", (e) => {
        e.stopPropagation();
        this.showAllProjects = !this.showAllProjects;
        void this.render();
      });
    }
  }

  private renderPhone(parent: HTMLElement, recent: FocusSession[]): void {
    const phone = parent.createDiv({ cls: "wt-phone" });
    phone.setAttr("data-drag", "phone");
    phone.createDiv({ cls: "wt-phone-clock", text: this.clockText() });
    phone.createDiv({ cls: "wt-phone-label", text: "Recent" });
    const list = phone.createDiv({ cls: "wt-phone-list" });
    if (recent.length === 0) {
      list.createDiv({ cls: "wt-phone-empty", text: "No sessions yet" });
    }
    for (const session of recent) {
      const row = list.createDiv({ cls: "wt-phone-row" });
      row.createSpan({ cls: "wt-phone-activity", text: session.activity });
      row.createSpan({ cls: "wt-phone-duration", text: formatDuration(session.minutes) });
    }
  }

  private renderPlaceholder(stage: HTMLElement, kind: GoalKind): void {
    const title = kind === "weekly" ? "Weekly goal" : "Monthly goal";
    const box = stage.createDiv({ cls: "wt-placeholder" });
    box.createEl("h2", { cls: "wt-placeholder-title", text: title });
    box.createDiv({ cls: "wt-placeholder-text", text: `${title} page is not built yet.` });
    const back = box.createEl("button", { cls: "wt-back-btn", text: "Back to home" });
    back.addEventListener("click", () => {
      this.screen = { kind: "home" };
      this.editing = null;
      void this.render();
    });
  }

  private async updateYear(
    mutate: (content: string) => string,
    periodArg?: Period
  ): Promise<void> {
    const period = periodArg ?? periodFor(new Date());
    const path = normalizePath(yearNotePath(period.year));
    this.writing = true;
    try {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile) {
        await this.app.vault.process(file, (content) => mutate(content));
      } else {
        await this.ensureFolder("Goals");
        const seed = `# ${MONTH_NAMES[period.monthIndex]}\n`;
        await this.app.vault.create(path, mutate(seed));
      }
    } finally {
      this.writing = false;
    }
    await this.render();
  }

  private async ensureFolder(folder: string): Promise<void> {
    if (this.app.vault.getAbstractFileByPath(folder)) return;
    await this.app.vault.createFolder(folder);
  }

  private async openNote(path: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) {
      await this.app.workspace.getLeaf(false).openFile(file);
    }
  }
}
