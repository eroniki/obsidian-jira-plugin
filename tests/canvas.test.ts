import { describe, expect, it } from "vitest";
import { normalizeIssues } from "../src/jira/normalize";
import { issueCard, jiraCanvas } from "../src/canvas/fromJira";
import { buildCanvas } from "../src/canvas/boardCanvas";
import { rawIssue, SITE } from "./fixtures";

const issues = normalizeIssues(SITE, [
  rawIssue("ABC-1", "1", "new", { labels: ["backend"] }),
  rawIssue("ABC-2", "2", "indeterminate", { assignee: { displayName: "Grace Hopper" } }),
  rawIssue("ABC-3", "3", "done"),
  rawIssue("ABC-4", "9", "new"),
]);

describe("Jira on the board canvas", () => {
  it("maps an issue to a card", () => {
    const card = issueCard(issues[1]);
    expect(card).toMatchObject({ key: "ABC-2", state: "open", assignees: ["Grace Hopper"] });
    expect(issueCard(issues[2]).state).toBe("done");
    expect(issueCard(issues[0]).labels).toEqual([{ name: "backend" }]);
  });

  it("uses the board's columns, and says which issues no column shows", () => {
    const board = {
      id: 1,
      name: "Team",
      type: "scrum",
      url: `${SITE}/board/1`,
      columns: [
        { name: "To Do", statusIds: ["1"] },
        { name: "Doing", statusIds: ["2"] },
        { name: "Done", statusIds: ["3"] },
      ],
    };
    const c = jiraCanvas({
      name: "Board 1",
      issues,
      truncated: false,
      board,
      sprints: [{ id: 7, name: "Sprint 7", state: "active", goal: "Ship it" }],
      sprintId: 7,
    });
    expect(c.title).toBe("Team");
    expect(c.subtitle).toBe("Sprint 7: Ship it 1 issue is in no board column.");
    expect(c.lanes[0].columns.map((col) => [col.title, col.cards.map((k) => k.key)])).toEqual([
      ["To Do", ["ABC-1"]],
      ["Doing", ["ABC-2"]],
      ["Done", ["ABC-3"]],
    ]);
    expect(buildCanvas(c).nodes.filter((n) => n.type === "group").map((g) => g.label)).toEqual(["To Do (1)", "Doing (1)", "Done (1)"]);
  });

  it("draws a JQL list by status category", () => {
    const c = jiraCanvas({ name: "Mine", issues, truncated: true, url: `${SITE}/issues/?jql=x` });
    expect(c.lanes[0].columns.map((col) => [col.title, col.color, col.cards.length])).toEqual([
      ["To do", undefined, 2],
      ["In progress", "3", 1],
      ["Done", "4", 1],
    ]);
    expect(c.subtitle).toBe("Showing the first 1,000 issues.");
  });
});
