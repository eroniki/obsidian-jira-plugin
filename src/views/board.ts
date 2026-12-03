import type { Column, Issue, StatusCategory } from "../model";

export interface IssueGroup {
  name: string;
  issues: Issue[];
}

/**
 * Put issues in the board's columns by status. Issues whose status isn't mapped to any column
 * are returned apart: Jira hides them on the board, and so does the view (it says how many).
 */
export function groupByColumns(issues: Issue[], columns: Column[]): { groups: IssueGroup[]; unmapped: Issue[] } {
  const groups = columns.map((c) => ({ name: c.name, issues: [] as Issue[] }));
  const columnOf = new Map<string, number>();
  columns.forEach((c, i) => c.statusIds.forEach((s) => columnOf.set(s, i)));
  const unmapped: Issue[] = [];
  for (const issue of issues) {
    const i = columnOf.get(issue.status.id);
    if (i === undefined) unmapped.push(issue);
    else groups[i].issues.push(issue);
  }
  return { groups, unmapped };
}

const CATEGORY_NAMES: Record<StatusCategory, string> = {
  new: "To do",
  indeterminate: "In progress",
  done: "Done",
  unknown: "Other",
};

/** Columns for a JQL list shown as a board: Jira's three status categories (and Other if needed). */
export function groupByCategory(issues: Issue[]): IssueGroup[] {
  const order: StatusCategory[] = ["new", "indeterminate", "done", "unknown"];
  return order
    .map((c) => ({ name: CATEGORY_NAMES[c], issues: issues.filter((i) => i.status.category === c) }))
    .filter((g, i) => i < 3 || g.issues.length > 0);
}

/**
 * The quick filter: every word must appear in the issue's key, summary, status, type, priority,
 * assignee or labels (case-insensitive). Quoted phrases count as one word.
 */
export function quickFilter(issues: Issue[], text: string): Issue[] {
  const words = [...text.matchAll(/"([^"]+)"|(\S+)/g)].map((m) => (m[1] ?? m[2]).toLowerCase());
  if (!words.length) return issues;
  return issues.filter((i) => {
    const hay = [i.key, i.summary, i.status.name, i.type, i.priority, i.assignee, ...i.labels]
      .filter(Boolean)
      .join("\n")
      .toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
