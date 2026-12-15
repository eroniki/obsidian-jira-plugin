# Changelog

All notable changes to this plugin are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/) as described in [Releasing](README.md#releasing).

## [Unreleased]

## [0.2.0] - 2026-12-15

### Added

- **Open as canvas**: writes the view to a canvas file and opens it in Obsidian's Canvas, columns as groups and
  issues as cards, the same look as the GitLab, GitHub and Jira board plugins. The canvas updates when the view
  refreshes and keeps your own notes and arrows on it.

## [0.1.0] - 2026-12-05

### Added

- Open a Jira Cloud scrum or kanban board in a tab, with the board's columns. Scrum boards open on the active sprint,
  with a sprint picker and the sprint goal. Team-managed boards open on their sprints when they run any.
- JQL lists as a table or grouped by status category.
- A quick filter, links to each issue in Jira, auto refresh and a connection test in settings. Auto refresh keeps
  the filter box's focus and the view's scroll position, and waits and retries when Jira rate limits.

[Unreleased]: https://github.com/eroniki/obsidian-jira-plugin/compare/0.2.0...HEAD
[0.2.0]: https://github.com/eroniki/obsidian-jira-plugin/compare/0.1.0...0.2.0
[0.1.0]: https://github.com/eroniki/obsidian-jira-plugin/releases/tag/0.1.0
