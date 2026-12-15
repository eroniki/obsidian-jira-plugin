import { ItemView, Notice, setIcon, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import type JiraBoardsPlugin from "../main";
import type { Board, Issue, Sprint } from "../model";
import type { SavedView } from "../settings";
import { clampRefreshMinutes } from "../settings";
import { groupByCategory, groupByColumns, quickFilter, type IssueGroup } from "../views/board";
import { jiraCanvas } from "../canvas/fromJira";
import type { CanvasBoard } from "../canvas/boardCanvas";
import { normalizeSite } from "../jira/site";

export const VIEW_TYPE_JIRA = "jira-boards-view";

interface State {
  id?: string;
}

type Layout = "board" | "table";

/** What one load fetched. */
interface Loaded {
  issues: Issue[];
  truncated: boolean;
  board?: Board;
  sprints?: Sprint[];
  sprintId?: number;
}

export class JiraView extends ItemView {
  private viewId = "";
  private loaded?: Loaded;
  private sprintId?: number;
  private layout: Layout = "board";
  private error?: string;
  private loading = false;
  private quick = "";
  private refreshTimer?: number;
  private loadSeq = 0;
  /** The parts a reload updates in place, so the filter box keeps focus and the view keeps its scroll. */
  private parts?: { title: HTMLElement; refresh: HTMLElement; sprintSlot: HTMLElement; goal: HTMLElement; body: HTMLElement };

  constructor(leaf: WorkspaceLeaf, private readonly plugin: JiraBoardsPlugin) {
    super(leaf);
  }

  get savedViewId(): string {
    return this.viewId;
  }

  private saved(): SavedView | undefined {
    return this.plugin.settings.views.find((v) => v.id === this.viewId);
  }

  getViewType(): string {
    return VIEW_TYPE_JIRA;
  }

  getDisplayText(): string {
    return this.saved()?.name ?? "Jira";
  }

  getIcon(): string {
    return "layout-dashboard";
  }

  getState(): Record<string, unknown> {
    return { id: this.viewId };
  }

  async setState(state: State, result: ViewStateResult): Promise<void> {
    const changed = state.id !== this.viewId;
    this.viewId = state.id ?? "";
    await super.setState(state, result);
    if (changed) {
      this.loaded = undefined;
      this.sprintId = undefined;
      this.error = undefined;
      this.layout = this.saved()?.kind === "jql" ? "table" : "board";
      await this.reload();
    } else this.render();
  }

  async onOpen(): Promise<void> {
    this.render();
    this.scheduleRefresh();
  }

  async onClose(): Promise<void> {
    if (this.refreshTimer) window.clearInterval(this.refreshTimer);
  }

  scheduleRefresh(): void {
    if (this.refreshTimer) window.clearInterval(this.refreshTimer);
    this.refreshTimer = undefined;
    const minutes = clampRefreshMinutes(this.plugin.settings.refreshMinutes);
    if (minutes > 0) {
      // Cleared in onClose and whenever the setting changes.
      this.refreshTimer = window.setInterval(() => void this.reload(), minutes * 60_000);
    }
  }

  async reload(): Promise<void> {
    const saved = this.saved();
    const seq = ++this.loadSeq;
    if (!saved) {
      this.error = "This view was removed in settings.";
      this.update();
      return;
    }
    this.loading = true;
    this.update();
    try {
      const loaded = await this.fetch(saved);
      // A newer load (a sprint picked, a manual refresh) started meanwhile: drop this reply, so a
      // late answer for the sprint just left can't show it or become the selection again.
      if (seq !== this.loadSeq) return;
      this.loaded = loaded;
      if (loaded.board) this.sprintId = loaded.sprintId;
      this.error = undefined;
      if (loaded.board) await this.plugin.rememberName(saved.id, loaded.board.name);
      const canvas = this.canvasBoard();
      if (canvas) await this.plugin.refreshCanvas(saved.id, canvas);
    } catch (e) {
      if (seq !== this.loadSeq) return;
      this.error = e instanceof Error ? e.message : String(e);
    } finally {
      if (seq === this.loadSeq) {
        this.loading = false;
        this.update();
      }
    }
  }

  private async fetch(saved: SavedView): Promise<Loaded> {
    const client = this.plugin.client();
    if (saved.kind === "jql") return client.search(saved.jql ?? "");
    return client.boardContent(saved.boardId ?? 0, this.sprintId);
  }

  /** What this view shows, as the shared board canvas (the quick filter aside). */
  private canvasBoard(): CanvasBoard | undefined {
    const saved = this.saved();
    const loaded = this.loaded;
    if (!saved || !loaded) return undefined;
    const site = normalizeSite(this.plugin.settings.site);
    const url = saved.kind === "jql" && site ? `${site}/issues/?jql=${encodeURIComponent(saved.jql ?? "")}` : undefined;
    return jiraCanvas({ name: saved.name, url, ...loaded });
  }

  /** Writes this view to a .canvas file in the vault and opens it in Obsidian's Canvas. */
  openCanvas(): void {
    const board = this.canvasBoard();
    if (!board) {
      new Notice("Load the view first.");
      return;
    }
    void this.plugin.showCanvas(this.viewId, board);
  }

  /** Builds the whole view. Reloads use update(), which leaves the filter box alone. */
  private render(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("jb-root");
    const saved = this.saved();

    const header = root.createDiv({ cls: "jb-header" });
    const titleRow = header.createDiv({ cls: "jb-title-row" });
    const title = titleRow.createEl("h3", { cls: "jb-title" });

    if (saved?.kind === "jql") {
      const toggle = titleRow.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Switch layout" } });
      setIcon(toggle, this.layout === "table" ? "columns-3" : "table");
      toggle.onclick = () => {
        this.layout = this.layout === "table" ? "board" : "table";
        this.render();
      };
    }
    const canvas = titleRow.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Open as canvas" } });
    setIcon(canvas, "layout-grid");
    canvas.onclick = () => this.openCanvas();
    const refresh = titleRow.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Refresh" } });
    setIcon(refresh, "refresh-cw");
    refresh.onclick = () => void this.reload();

    const controls = header.createDiv({ cls: "jb-filter-row" });
    const sprintSlot = controls.createDiv({ cls: "jb-sprint-slot" });
    const filter = controls.createEl("input", { cls: "jb-quick-filter", type: "search", placeholder: "Filter by key, summary, assignee, label…" });
    filter.value = this.quick;
    filter.oninput = () => {
      this.quick = filter.value;
      this.renderBody(body);
    };
    const goal = header.createDiv({ cls: "jb-muted jb-goal" });
    const body = root.createDiv({ cls: "jb-body" });
    this.parts = { title, refresh, sprintSlot, goal, body };
    this.update();
  }

  /** Refreshes the title, spinner, sprint picker, goal and body in place. */
  private update(): void {
    const parts = this.parts;
    if (!parts || !parts.body.isConnected) {
      this.render();
      return;
    }
    const { title, refresh, sprintSlot, goal, body } = parts;
    const board = this.loaded?.board;
    title.empty();
    if (board) title.createEl("a", { text: board.name, href: board.url });
    else title.setText(this.saved()?.name ?? "Jira");
    refresh.toggleClass("jb-spinning", this.loading);

    sprintSlot.empty();
    const sprints = this.loaded?.sprints;
    if (sprints?.length) {
      const select = sprintSlot.createEl("select", { cls: "dropdown" });
      for (const s of sprints) {
        const opt = select.createEl("option", { text: s.state === "active" ? `${s.name} (active)` : s.name, value: String(s.id) });
        if (s.id === this.sprintId) opt.selected = true;
      }
      select.onchange = () => {
        this.sprintId = Number(select.value);
        void this.reload();
      };
    }
    const sprint = sprints?.find((s) => s.id === this.sprintId);
    goal.setText(sprint?.goal ?? "");
    goal.toggle(!!sprint?.goal);
    this.renderBody(body);
  }

  private renderBody(body: HTMLElement): void {
    // The body scrolls (both ways on a board); a JQL table scrolls sideways in its own wrapper.
    const { scrollTop, scrollLeft } = body;
    const tableLeft = body.querySelector(".jb-table-wrap")?.scrollLeft ?? 0;
    this.fillBody(body);
    body.scrollTop = scrollTop;
    body.scrollLeft = scrollLeft;
    const table = body.querySelector(".jb-table-wrap");
    if (table) table.scrollLeft = tableLeft;
  }

  private fillBody(body: HTMLElement): void {
    body.empty();
    if (this.error) {
      body.createDiv({ cls: "jb-error", text: this.error });
      return;
    }
    const loaded = this.loaded;
    if (!loaded) {
      body.createDiv({ cls: "jb-empty", text: this.loading ? "Loading…" : "Nothing loaded yet." });
      return;
    }
    if (loaded.sprints && !loaded.sprints.length) {
      body.createDiv({ cls: "jb-empty", text: "This board has no active or future sprint." });
      return;
    }
    if (loaded.truncated) body.createDiv({ cls: "jb-warning", text: "Showing the first 1,000 issues. Narrow the query to see the rest." });
    const issues = quickFilter(loaded.issues, this.quick);

    if (loaded.board) {
      const { groups, unmapped } = groupByColumns(issues, loaded.board.columns);
      if (unmapped.length) {
        body.createDiv({
          cls: "jb-warning",
          text: `${unmapped.length} issue${unmapped.length === 1 ? " has a status" : "s have statuses"} that no board column shows.`,
        });
      }
      this.renderColumns(body, groups);
    } else if (this.layout === "board") this.renderColumns(body, groupByCategory(issues));
    else this.renderTable(body, issues);
  }

  private renderColumns(body: HTMLElement, groups: IssueGroup[]): void {
    const boardEl = body.createDiv({ cls: "jb-board" });
    for (const group of groups) {
      const col = boardEl.createDiv({ cls: "jb-column" });
      const head = col.createDiv({ cls: "jb-column-header" });
      head.createSpan({ text: group.name });
      head.createSpan({ cls: "jb-count", text: String(group.issues.length) });
      const cards = col.createDiv({ cls: "jb-cards" });
      for (const issue of group.issues) this.renderCard(cards, issue);
    }
  }

  private renderCard(parent: HTMLElement, issue: Issue): void {
    const card = parent.createDiv({ cls: "jb-card" });
    const meta = card.createDiv({ cls: "jb-card-meta" });
    meta.createEl("a", { text: issue.key, href: issue.url, cls: "jb-key" });
    if (issue.type) meta.createSpan({ text: issue.type });
    if (issue.priority) meta.createSpan({ cls: "jb-priority", text: issue.priority });
    card.createDiv({ cls: "jb-card-title", text: issue.summary });
    const foot = card.createDiv({ cls: "jb-card-foot" });
    foot.createSpan({ cls: `jb-status is-${issue.status.category}`, text: issue.status.name });
    if (issue.assignee) foot.createSpan({ cls: "jb-muted", text: issue.assignee });
    if (issue.labels.length) {
      const labels = card.createDiv({ cls: "jb-labels" });
      for (const l of issue.labels) labels.createSpan({ cls: "jb-label", text: l });
    }
  }

  private renderTable(body: HTMLElement, issues: Issue[]): void {
    if (!issues.length) {
      body.createDiv({ cls: "jb-empty", text: "No issues." });
      return;
    }
    const wrap = body.createDiv({ cls: "jb-table-wrap" });
    const table = wrap.createEl("table", { cls: "jb-table" });
    const head = table.createEl("thead").createEl("tr");
    for (const h of ["Key", "Summary", "Status", "Type", "Priority", "Assignee", "Updated"]) head.createEl("th", { text: h });
    const tbody = table.createEl("tbody");
    for (const issue of issues) {
      const row = tbody.createEl("tr");
      row.createEl("td").createEl("a", { text: issue.key, href: issue.url });
      row.createEl("td", { text: issue.summary, cls: "jb-summary-cell" });
      row.createEl("td").createSpan({ cls: `jb-status is-${issue.status.category}`, text: issue.status.name });
      row.createEl("td", { text: issue.type ?? "" });
      row.createEl("td", { text: issue.priority ?? "" });
      row.createEl("td", { text: issue.assignee ?? "" });
      row.createEl("td", { text: issue.updated ? issue.updated.slice(0, 10) : "" });
    }
  }
}
