import type { Board, Issue, Sprint } from "../model";
import { groupByCategory, groupByColumns } from "../views/board";
import type { CanvasBoard, CanvasCard, CanvasColumn } from "./boardCanvas";

/** One Jira issue as a card of the shared board canvas. */
export function issueCard(issue: Issue): CanvasCard {
  return {
    id: issue.id,
    key: issue.key,
    title: issue.summary,
    url: issue.url,
    state: issue.status.category === "done" ? "done" : "open",
    kind: issue.type,
    labels: issue.labels.map((name) => ({ name })),
    assignees: issue.assignee ? [issue.assignee] : [],
    fields: [
      { name: "Status", value: issue.status.name },
      { name: "Priority", value: issue.priority ?? "" },
      { name: "Parent", value: issue.parentKey ?? "" },
    ],
  };
}

/** Category colors for a JQL list drawn as a board: in progress yellow, done green. */
const CATEGORY_COLORS: Record<string, string> = { "In progress": "3", Done: "4" };

export interface JiraCanvasInput {
  /** The saved view's name (JQL lists have no board name). */
  name: string;
  issues: Issue[];
  truncated: boolean;
  board?: Board;
  sprints?: Sprint[];
  sprintId?: number;
  /** Link for a JQL list: the search on the Jira site. */
  url?: string;
}

/** A board, or a JQL list grouped by status category, as the shared board canvas. */
export function jiraCanvas(input: JiraCanvasInput): CanvasBoard {
  const notes: string[] = [];
  let columns: CanvasColumn[];
  if (input.board) {
    const { groups, unmapped } = groupByColumns(input.issues, input.board.columns);
    columns = groups.map((g, i) => ({ id: `${i}:${g.name}`, title: g.name, cards: g.issues.map(issueCard) }));
    const sprint = input.sprints?.find((s) => s.id === input.sprintId);
    if (sprint) notes.push(sprint.goal ? `${sprint.name}: ${sprint.goal}` : sprint.name);
    if (unmapped.length) notes.push(`${unmapped.length} issue${unmapped.length === 1 ? " is" : "s are"} in no board column.`);
  } else {
    columns = groupByCategory(input.issues).map((g) => ({
      id: g.name,
      title: g.name,
      color: CATEGORY_COLORS[g.name],
      cards: g.issues.map(issueCard),
    }));
  }
  if (input.truncated) notes.push("Showing the first 1,000 issues.");
  return {
    title: input.board?.name ?? input.name,
    url: input.board?.url ?? input.url,
    source: "Jira",
    subtitle: notes.join(" ") || undefined,
    lanes: [{ id: "all", columns }],
  };
}
