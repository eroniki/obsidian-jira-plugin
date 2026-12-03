import type { Board, Issue, Sprint, StatusCategory } from "../model";
import type { RawBoard, RawBoardConfig, RawIssue, RawSprintPage } from "./raw";
import { boardUrl, issueUrl } from "./site";

const CATEGORIES: StatusCategory[] = ["new", "indeterminate", "done"];

function category(key: string | undefined): StatusCategory {
  return CATEGORIES.find((c) => c === key) ?? "unknown";
}

export function normalizeIssue(site: string, raw: RawIssue): Issue | undefined {
  if (!raw.key) return undefined;
  const f = raw.fields ?? {};
  return {
    id: raw.id ?? raw.key,
    key: raw.key,
    url: issueUrl(site, raw.key),
    summary: f.summary ?? "",
    status: {
      id: f.status?.id ?? "",
      name: f.status?.name ?? "",
      category: category(f.status?.statusCategory?.key),
    },
    type: f.issuetype?.name ?? undefined,
    priority: f.priority?.name ?? undefined,
    assignee: f.assignee?.displayName ?? undefined,
    labels: f.labels ?? [],
    updated: f.updated ?? undefined,
    parentKey: f.parent?.key ?? undefined,
  };
}

export function normalizeIssues(site: string, raws: RawIssue[]): Issue[] {
  const out: Issue[] = [];
  const seen = new Set<string>();
  for (const raw of raws) {
    const issue = normalizeIssue(site, raw);
    // Pages can overlap if an issue moves while we read; keep the first copy.
    if (issue && !seen.has(issue.key)) {
      seen.add(issue.key);
      out.push(issue);
    }
  }
  return out;
}

export function normalizeBoard(site: string, id: number, raw: RawBoard, config: RawBoardConfig): Board {
  const columns = (config.columnConfig?.columns ?? []).map((c) => ({
    name: c.name ?? "",
    statusIds: (c.statuses ?? []).map((s) => s.id).filter((s): s is string => !!s),
  }));
  return { id, name: raw.name ?? config.name ?? `Board ${id}`, type: raw.type ?? "kanban", columns, url: boardUrl(site, id) };
}

export function normalizeSprints(values: RawSprintPage["values"]): Sprint[] {
  const out: Sprint[] = [];
  for (const v of values ?? []) {
    if (typeof v.id !== "number") continue;
    const state = v.state === "active" || v.state === "future" || v.state === "closed" ? v.state : "future";
    out.push({ id: v.id, name: v.name ?? `Sprint ${v.id}`, state, startDate: v.startDate, endDate: v.endDate, goal: v.goal });
  }
  return out;
}
