import { describe, expect, it } from "vitest";
import { normalizeIssues } from "../src/jira/normalize";
import { groupByCategory, groupByColumns, quickFilter } from "../src/views/board";
import { rawIssue, SITE } from "./fixtures";

const issues = normalizeIssues(SITE, [
  rawIssue("ABC-1", "1", "new", { labels: ["backend"] }),
  rawIssue("ABC-2", "2", "indeterminate", { summary: "Fix the login page", assignee: { displayName: "Grace Hopper" } }),
  rawIssue("ABC-3", "3", "done"),
  rawIssue("ABC-4", "9", "new"),
]);

describe("groupByColumns", () => {
  it("puts issues in columns by status and keeps their order", () => {
    const { groups, unmapped } = groupByColumns(issues, [
      { name: "To Do", statusIds: ["1"] },
      { name: "Doing", statusIds: ["2"] },
      { name: "Done", statusIds: ["3"] },
    ]);
    expect(groups.map((g) => [g.name, g.issues.map((i) => i.key)])).toEqual([
      ["To Do", ["ABC-1"]],
      ["Doing", ["ABC-2"]],
      ["Done", ["ABC-3"]],
    ]);
    expect(unmapped.map((i) => i.key)).toEqual(["ABC-4"]);
  });
});

describe("groupByCategory", () => {
  it("uses Jira's status categories", () => {
    expect(groupByCategory(issues).map((g) => [g.name, g.issues.length])).toEqual([
      ["To do", 2],
      ["In progress", 1],
      ["Done", 1],
    ]);
  });
});

describe("quickFilter", () => {
  it("matches every word across key, summary, assignee and labels", () => {
    expect(quickFilter(issues, "").length).toBe(4);
    expect(quickFilter(issues, "login grace").map((i) => i.key)).toEqual(["ABC-2"]);
    expect(quickFilter(issues, "BACKEND").map((i) => i.key)).toEqual(["ABC-1"]);
    expect(quickFilter(issues, '"login page"').map((i) => i.key)).toEqual(["ABC-2"]);
    expect(quickFilter(issues, "abc-3").map((i) => i.key)).toEqual(["ABC-3"]);
    expect(quickFilter(issues, "nothing-matches")).toEqual([]);
  });
});
