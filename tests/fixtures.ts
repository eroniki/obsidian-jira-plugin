import type { RawIssue } from "../src/jira/raw";

export const SITE = "https://example.atlassian.net";

export function rawIssue(key: string, statusId = "1", category = "new", extra: Partial<NonNullable<RawIssue["fields"]>> = {}): RawIssue {
  return {
    id: key.replace(/\D/g, ""),
    key,
    fields: {
      summary: `Summary of ${key}`,
      status: { id: statusId, name: `Status ${statusId}`, statusCategory: { key: category } },
      issuetype: { name: "Task" },
      priority: { name: "Medium" },
      assignee: { displayName: "Ada Lovelace" },
      labels: [],
      updated: "2026-12-01T10:00:00.000+0000",
      ...extra,
    },
  };
}
