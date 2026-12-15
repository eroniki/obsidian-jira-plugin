import { Notice, Plugin, requestUrl, SuggestModal, type App } from "obsidian";
import { JiraClient, type Transport } from "./jira/client";
import { normalizeSite } from "./jira/site";
import { DEFAULT_SETTINGS, JiraBoardsSettingTab, type JiraBoardsSettings, type SavedView } from "./settings";
import { JiraView, VIEW_TYPE_JIRA } from "./ui/JiraView";
import { refreshBoardCanvas, showBoardCanvas, trackCanvasRenames } from "./canvas/canvasFile";
import type { CanvasBoard } from "./canvas/boardCanvas";

/** requestUrl goes through Obsidian's network layer, which avoids CORS and works on mobile. */
const obsidianTransport: Transport = async (url, headers) => {
  const res = await requestUrl({ url, method: "GET", headers, throw: false });
  let json: unknown = null;
  try {
    json = res.json;
  } catch {
    json = { message: res.text };
  }
  return { status: res.status, json, headers: res.headers };
};

export default class JiraBoardsPlugin extends Plugin {
  settings: JiraBoardsSettings = DEFAULT_SETTINGS;

  async onload(): Promise<void> {
    await this.loadSettings();
    this.registerView(VIEW_TYPE_JIRA, (leaf) => new JiraView(leaf, this));
    this.addSettingTab(new JiraBoardsSettingTab(this.app, this));
    this.addRibbonIcon("layout-dashboard", "Open Jira view", () => this.pickView());
    this.addCommand({ id: "open-view", name: "Open view", callback: () => this.pickView() });
    this.addCommand({
      id: "refresh-views",
      name: "Refresh open views",
      callback: () => this.jiraViews().forEach((v) => void v.reload()),
    });
    this.addCommand({
      id: "open-as-canvas",
      name: "Open current view as canvas",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(JiraView);
        if (!view) return false;
        if (!checking) view.openCanvas();
        return true;
      },
    });
    trackCanvasRenames(this, () => this.settings, () => this.saveData(this.settings));
  }

  /** Writes a view's canvas and opens it. */
  showCanvas(viewId: string, board: CanvasBoard): Promise<void> {
    return showBoardCanvas(this.app, this.settings, () => this.saveData(this.settings), viewId, board);
  }

  /** Updates a view's canvas, when it has one. */
  refreshCanvas(viewId: string, board: CanvasBoard): Promise<void> {
    return refreshBoardCanvas(this.app, this.settings, () => this.saveData(this.settings), viewId, board);
  }

  client(): JiraClient {
    const { site, email, token } = this.settings;
    return new JiraClient({ site: normalizeSite(site) ?? "", email, token }, obsidianTransport);
  }

  jiraViews(): JiraView[] {
    return this.app.workspace
      .getLeavesOfType(VIEW_TYPE_JIRA)
      .map((l) => l.view)
      .filter((v): v is JiraView => v instanceof JiraView);
  }

  pickView(): void {
    const views = this.settings.views;
    if (!this.settings.site || !this.settings.email || !this.settings.token) {
      new Notice("Add your Jira site, email and API token in Settings → Jira Boards first.");
      return;
    }
    if (!views.length) {
      new Notice("Add a board or a JQL list in Settings → Jira Boards first.");
      return;
    }
    if (views.length === 1) void this.openView(views[0].id);
    else new ViewPicker(this.app, views, (v) => void this.openView(v.id)).open();
  }

  async openView(id: string): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_JIRA).find((l) => l.view.getState().id === id);
    const leaf = existing ?? this.app.workspace.getLeaf("tab");
    if (!existing) await leaf.setViewState({ type: VIEW_TYPE_JIRA, active: true, state: { id } });
    await this.app.workspace.revealLeaf(leaf);
  }

  /** A board added by number gets its real name after the first load. */
  async rememberName(id: string, name: string): Promise<void> {
    const saved = this.settings.views.find((v) => v.id === id);
    if (saved?.kind === "board" && saved.name !== name && /^Board \d+$/.test(saved.name)) {
      saved.name = name;
      await this.saveData(this.settings);
    }
  }

  async loadSettings(): Promise<void> {
    const saved = (await this.loadData()) as Partial<JiraBoardsSettings> | null;
    this.settings = { ...DEFAULT_SETTINGS, ...saved };
    this.settings.views = [...(this.settings.views ?? [])];
    this.settings.canvases = { ...(this.settings.canvases ?? {}) };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    this.jiraViews().forEach((v) => v.scheduleRefresh());
  }
}

class ViewPicker extends SuggestModal<SavedView> {
  constructor(app: App, private readonly views: SavedView[], private readonly onPick: (v: SavedView) => void) {
    super(app);
    this.setPlaceholder("Pick a Jira board or list");
  }

  getSuggestions(query: string): SavedView[] {
    const q = query.toLowerCase();
    return this.views.filter((v) => v.name.toLowerCase().includes(q) || (v.jql ?? "").toLowerCase().includes(q));
  }

  renderSuggestion(v: SavedView, el: HTMLElement): void {
    el.createDiv({ text: v.name });
    el.createEl("small", { cls: "jb-muted", text: v.kind === "board" ? `Board ${v.boardId ?? ""}` : (v.jql ?? "") });
  }

  onChooseSuggestion(v: SavedView): void {
    this.onPick(v);
  }
}
