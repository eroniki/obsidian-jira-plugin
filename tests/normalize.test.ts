import { describe, expect, it } from "vitest";
import { normalizeBoard, normalizeIssue, normalizeIssues, normalizeSprints } from "../src/jira/normalize";
import { rawIssue, SITE } from "./fixtures";

describe("normalizeIssue", () => {
  it("maps the fields the views show", () => {
    const issue = normalizeIssue(SITE, rawIssue("ABC-1", "3", "indeterminate", { labels: ["ui"], parent: { key: "ABC-0" } }));
    expect(issue).toEqual({
      id: "1",
      key: "ABC-1",
      url: `${SITE}/browse/ABC-1`,
      summary: "Summary of ABC-1",
      status: { id: "3", name: "Status 3", category: "indeterminate" },
      type: "Task",
      priority: "Medium",
      assignee: "Ada Lovelace",
      labels: ["ui"],
      updated: "2026-12-01T10:00:00.000+0000",
      parentKey: "ABC-0",
    });
  });

  it("copes with missing and null fields", () => {
    expect(normalizeIssue(SITE, {})).toBeUndefined();
    const issue = normalizeIssue(SITE, { key: "ABC-2", fields: { summary: null, assignee: null, labels: null, priority: null } });
    expect(issue?.summary).toBe("");
    expect(issue?.assignee).toBeUndefined();
    expect(issue?.labels).toEqual([]);
    expect(issue?.status.category).toBe("unknown");
  });

  it("drops duplicates across pages", () => {
    const issues = normalizeIssues(SITE, [rawIssue("ABC-1"), rawIssue("ABC-2"), rawIssue("ABC-1")]);
    expect(issues.map((i) => i.key)).toEqual(["ABC-1", "ABC-2"]);
  });
});

describe("normalizeBoard", () => {
  it("keeps columns and their statuses in order", () => {
    const board = normalizeBoard(
      SITE,
      5,
      { id: 5, name: "Team board", type: "scrum" },
      { columnConfig: { columns: [{ name: "To Do", statuses: [{ id: "1" }] }, { name: "Done", statuses: [{ id: "3" }, {}] }] } },
    );
    expect(board).toEqual({
      id: 5,
      name: "Team board",
      type: "scrum",
      columns: [
        { name: "To Do", statusIds: ["1"] },
        { name: "Done", statusIds: ["3"] },
      ],
      url: `${SITE}/secure/RapidBoard.jspa?rapidView=5`,
    });
  });
});

describe("normalizeSprints", () => {
  it("skips sprints without an id", () => {
    expect(normalizeSprints([{ id: 1, name: "S1", state: "active" }, { name: "no id" }])).toEqual([
      { id: 1, name: "S1", state: "active", startDate: undefined, endDate: undefined, goal: undefined },
    ]);
  });
});
