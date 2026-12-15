import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import type JiraBoardsPlugin from "./main";
import { normalizeSite, parseBoardId } from "./jira/site";
import { clampRefreshMinutes } from "./refresh";
import { DEFAULT_CANVAS_FOLDER, type CanvasSettings } from "./canvas/canvasFile";

export { clampRefreshMinutes, MAX_REFRESH_MINUTES } from "./refresh";

export interface SavedView {
  /** Stable id, so open tabs survive renames and reordering. */
  id: string;
  name: string;
  kind: "board" | "jql";
  boardId?: number;
  jql?: string;
}

export interface JiraBoardsSettings extends CanvasSettings {
  /** https://<site>.atlassian.net */
  site: string;
  email: string;
  token: string;
  views: SavedView[];
  /** Minutes between automatic refreshes of open views; 0 disables. */
  refreshMinutes: number;
}

export const DEFAULT_SETTINGS: JiraBoardsSettings = {
  site: "",
  email: "",
  token: "",
  views: [],
  refreshMinutes: 0,
  canvasFolder: DEFAULT_CANVAS_FOLDER,
  canvases: {},
};

/** 0 (off) or at least one minute, so a typo like 0.001 can't hammer the Jira API. */
export function newViewId(existing: SavedView[]): string {
  for (;;) {
    const id = Math.random().toString(36).slice(2, 10);
    if (!existing.some((v) => v.id === id)) return id;
  }
}

export class JiraBoardsSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: JiraBoardsPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const settings = this.plugin.settings;

    new Setting(containerEl)
      .setName("Jira site")
      .setDesc("Your Jira Cloud address, such as https://your-team.atlassian.net.")
      .addText((text) =>
        text
          .setPlaceholder("https://your-team.atlassian.net")
          .setValue(settings.site)
          .onChange(async (value) => {
            settings.site = normalizeSite(value) ?? value.trim();
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Email")
      .setDesc("The email address of your Atlassian account.")
      .addText((text) =>
        text.setValue(settings.email).onChange(async (value) => {
          settings.email = value.trim();
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("API token")
      .setDesc(
        "Create one at id.atlassian.com → Security → API tokens. It's stored in plain text in this vault's plugin data, " +
          "and the plugin only reads from Jira.",
      )
      .addText((text) => {
        text.inputEl.type = "password";
        text.setValue(settings.token).onChange(async (value) => {
          settings.token = value.trim();
          await this.plugin.saveSettings();
        });
      })
      .addButton((b) =>
        b.setButtonText("Test").onClick(async () => {
          if (!normalizeSite(settings.site)) {
            new Notice("That doesn't look like a Jira Cloud site address.");
            return;
          }
          try {
            const name = await this.plugin.client().myself();
            new Notice(`Connected to Jira as ${name || "your account"}.`);
          } catch (e) {
            new Notice(`Couldn't connect: ${e instanceof Error ? e.message : String(e)}`, 8000);
          }
        }),
      );

    new Setting(containerEl)
      .setName("Auto refresh")
      .setDesc("Minutes between automatic refreshes of open views, at most 1440 (one day). 0 turns it off.")
      .addText((text) =>
        text.setValue(String(settings.refreshMinutes)).onChange(async (value) => {
          settings.refreshMinutes = clampRefreshMinutes(Number(value));
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Canvas folder")
      .setDesc("Where \u201cOpen as canvas\u201d puts board canvases. Each canvas updates when its board refreshes; your own notes and arrows on it are kept.")
      .addText((text) =>
        text
          .setPlaceholder(DEFAULT_CANVAS_FOLDER)
          .setValue(settings.canvasFolder)
          .onChange(async (value) => {
            settings.canvasFolder = value.trim();
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl).setName("Views").setHeading();

    for (const [index, view] of settings.views.entries()) {
      new Setting(containerEl)
        .setName(view.name)
        .setDesc(view.kind === "board" ? `Board ${view.boardId ?? "?"}` : (view.jql ?? ""))
        .addButton((b) => b.setButtonText("Open").onClick(() => void this.plugin.openView(view.id)))
        .addExtraButton((b) =>
          b
            .setIcon("trash")
            .setTooltip("Remove")
            .onClick(async () => {
              settings.views.splice(index, 1);
              await this.plugin.saveSettings();
              this.display();
            }),
        );
    }

    let boardDraft = "";
    new Setting(containerEl)
      .setName("Add a board")
      .setDesc("Paste a board's address from Jira, or its number. Scrum boards open on the active sprint.")
      .addText((text) => text.setPlaceholder("https://your-team.atlassian.net/jira/software/projects/KEY/boards/1").onChange((v) => (boardDraft = v)))
      .addButton((b) =>
        b
          .setButtonText("Add")
          .setCta()
          .onClick(async () => {
            const boardId = parseBoardId(boardDraft);
            if (!boardId) {
              new Notice("That doesn't look like a Jira board address or number.");
              return;
            }
            if (settings.views.some((v) => v.kind === "board" && v.boardId === boardId)) {
              new Notice("That board is already in the list.");
              return;
            }
            settings.views.push({ id: newViewId(settings.views), name: `Board ${boardId}`, kind: "board", boardId });
            await this.plugin.saveSettings();
            this.display();
          }),
      );

    let nameDraft = "";
    let jqlDraft = "";
    new Setting(containerEl)
      .setName("Add a JQL list")
      .setDesc("Any Jira search, such as: assignee = currentUser() AND statusCategory != Done ORDER BY priority DESC")
      .addText((text) => text.setPlaceholder("Name").onChange((v) => (nameDraft = v)))
      .addText((text) => text.setPlaceholder("JQL").onChange((v) => (jqlDraft = v)))
      .addButton((b) =>
        b
          .setButtonText("Add")
          .setCta()
          .onClick(async () => {
            const jql = jqlDraft.trim();
            if (!jql) {
              new Notice("Type a JQL query first.");
              return;
            }
            settings.views.push({ id: newViewId(settings.views), name: nameDraft.trim() || jql, kind: "jql", jql });
            await this.plugin.saveSettings();
            this.display();
          }),
      );
  }
}
