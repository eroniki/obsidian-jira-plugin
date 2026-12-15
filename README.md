# Jira Boards for Obsidian

See your Jira Cloud boards, sprints and saved searches in an Obsidian tab, next to your notes.

> Status: early (0.x), **read-only**. Boards, sprints and JQL lists work. Editing, items as notes and backlinks
> are planned, following the [GitHub Projects](https://github.com/eroniki/obsidian-github-projects) plugin.

## Before you install

- **Needs a Jira Cloud site and an Atlassian API token.** Sites on `*.atlassian.net` work.
  Jira Data Center and Server aren't supported yet.
- **Network use.** The plugin talks only to your own Jira site, and only when you open or refresh a view or test
  the connection. Nothing is sent anywhere else, and there is no telemetry.
- **It only reads Jira.** Nothing in this version changes anything in Jira. It writes to your vault only when you
  open a view as canvas: one canvas file per view, in the folder you choose.
- **Your token is stored in plain text** in `.obsidian/plugins/jira-boards/data.json`. See [SECURITY.md](SECURITY.md).

## Install

Not in Obsidian's community directory yet. To install by hand, download `main.js`, `manifest.json` and `styles.css`
from the [latest release](https://github.com/eroniki/obsidian-jira-plugin/releases/latest) into
`<vault>/.obsidian/plugins/jira-boards/`, then enable the plugin.

## Features

- **Boards**: open a scrum or kanban board in a tab, with the board's own columns and status mapping. A team-managed
  board counts as scrum when it has active or future sprints, and as kanban otherwise.
  - Scrum boards open on the active sprint; a picker switches between active and future sprints, and the sprint goal shows under it.
  - Kanban boards show open issues and those updated in the last 14 days (`statusCategory != Done OR updated >= -14d`).
- **JQL lists**: any Jira search as a table (key, summary, status, type, priority, assignee, updated), or as a board
  grouped by status category (To do, In progress, Done).
- A quick filter box that matches words in the key, summary, status, type, priority, assignee and labels.
- Click an issue key to open it in Jira.
- Auto refresh, off by default, at most once a minute and at least once a day.
- Works on desktop and mobile.

### Plans

- Move issues between columns, edit fields
- Items as notes: one note per issue with its fields in frontmatter, for Dataview and Bases
- Backlinks: notes that mention an issue key show on its card
- Backlog view, epics, Jira Data Center

## Setup

1. Create an API token at <https://id.atlassian.com/manage-profile/security/api-tokens>.
2. In Obsidian, open **Settings → Jira Boards** and enter your site (for example `https://your-team.atlassian.net`),
   your Atlassian account email and the token. **Test** checks the connection.
3. Add views:
   - **Add a board**: paste the board's address from Jira (`…/jira/software/projects/KEY/boards/12`) or its number.
   - **Add a JQL list**: give it a name and a query, such as
     `assignee = currentUser() AND statusCategory != Done ORDER BY priority DESC`.
4. Run **Jira Boards: Open view** or click the ribbon icon.

A view shows at most 1,000 issues and says so when there are more.

## Board canvas

The **layout-grid** button in a view's header, or the command **Open current view as canvas**, writes the view to a canvas file
in your vault (folder **Board canvases**, changeable in settings) and opens it in Obsidian's own Canvas. Columns
are groups, issues are cards with their key, title, labels, fields and assignees, done cards are green, and
swimlanes stack under each other. The canvas updates each time the view refreshes. Your own notes, cards and
arrows on it are kept, and a card you moved stays where you put it until the view changes. Delete the canvas
file to stop the updates.

The GitHub Projects, GitLab Boards and Jira Boards plugins share this canvas code, so a board looks the same
whichever service it comes from. `src/canvas/boardCanvas.ts`, `src/canvas/canvasFile.ts` and
`tests/boardCanvas.test.ts` are identical in all three repositories; change them in all three together.

## Development

```bash
npm ci
npm run dev     # rebuilds main.js on change
npm run lint    # ESLint with Obsidian's plugin rules
npm test        # unit tests
npm run build   # type check and production build
```

Symlink or copy `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/jira-boards/` to try it.
See [CONTRIBUTING.md](CONTRIBUTING.md).

## Releasing

Versions follow [Semantic Versioning](https://semver.org/). While the version is 0.x, a breaking change bumps the
minor version; from 1.0.0 it bumps the major version. Breaking means a user has to do something after updating:

- a setting is renamed or removed without migrating it;
- a command id changes (that drops the user's hotkey for it);
- `minAppVersion` goes up.

New features bump the minor version, fixes the patch version.

To release:

1. Move the **Unreleased** entries in `CHANGELOG.md` under a new version heading with today's date, and commit
   (`npm version` refuses to run with uncommitted changes).
2. `npm version patch` (or `minor` / `major`). This updates `package.json`, `manifest.json` and `versions.json`,
   commits, and tags the commit with the bare version (`0.1.1`, no `v`), which is what Obsidian expects.
3. `git push --follow-tags`. The release workflow checks the versions match, runs lint, tests and build, and opens a
   draft GitHub release with `main.js`, `manifest.json` and `styles.css` attached.
4. Read the draft and publish it.

## License

MIT
