# Contributing

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

## Set up

```bash
npm ci
npm run dev     # rebuilds main.js on change
```

Link the repository folder into a test vault as `<vault>/.obsidian/plugins/jira-boards/`
(or copy `main.js`, `manifest.json` and `styles.css` there) and reload Obsidian.

Never put real issue keys, summaries, people or site names in tests, fixtures, screenshots or issues.
Tests use `example.atlassian.net` and made-up `ABC-1` keys.

## Before you open a pull request

```bash
npm run lint    # ESLint with eslint-plugin-obsidianmd, the rules Obsidian's review bot uses
npm test        # unit tests (vitest)
npm run build   # type check and production build
```

CI runs the same three. Please:

- keep pull requests to one change, with tests for new behaviour in `tests/`;
- add a line to `CHANGELOG.md` under **Unreleased**;
- update the README when a setting or command changes.

[@eroniki](https://github.com/eroniki) reviews every pull request (see `.github/CODEOWNERS`).

## Code layout

| Folder | What's there |
| --- | --- |
| `src/jira/` | The REST client, response shapes (`raw.ts`), `normalize.ts` (responses into `src/model.ts`) and site/board URL parsing |
| `src/views/` | Grouping issues into board columns and the quick filter |
| `src/ui/` | The board and table view |

Logic that doesn't need Obsidian lives in plain functions so it can be tested without it.

## Versions and releases

The project follows [Semantic Versioning](https://semver.org/). See
[Releasing](README.md#releasing) for what counts as a breaking change and how a release is cut.
