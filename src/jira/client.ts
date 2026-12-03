import type { Board, Issue, Sprint } from "../model";
import { normalizeBoard, normalizeIssues, normalizeSprints } from "./normalize";
import type { RawBoard, RawBoardConfig, RawError, RawIssue, RawIssuePage, RawJqlPage, RawSprintPage } from "./raw";

export interface HttpResponse {
  status: number;
  json: unknown;
}

/** Minimal GET transport so the client can run inside Obsidian (requestUrl) or in tests. */
export type Transport = (url: string, headers: Record<string, string>) => Promise<HttpResponse>;

export interface Credentials {
  /** Site origin from normalizeSite(), e.g. https://acme.atlassian.net */
  site: string;
  email: string;
  token: string;
}

export class JiraError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "JiraError";
  }
}

/** The fields every view shows. Asking for fewer keeps responses small. */
export const ISSUE_FIELDS = ["summary", "status", "issuetype", "priority", "assignee", "labels", "updated", "parent"];

/** Stop after this many issues, so a broad query can't stall the view. */
export const MAX_ISSUES = 1000;

/** Kanban boards keep done issues forever; show the open ones and those that changed lately. */
export const KANBAN_JQL = "statusCategory != Done OR updated >= -14d";

/** Basic auth value for an Atlassian account email and API token (UTF-8 safe). */
export function basicAuth(email: string, token: string): string {
  const bytes = new TextEncoder().encode(`${email}:${token}`);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return `Basic ${btoa(bin)}`;
}

function query(params: Record<string, string | number | undefined>): string {
  const parts = Object.entries(params)
    .filter((e): e is [string, string | number] => e[1] !== undefined && e[1] !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join("&")}` : "";
}

function errorText(body: unknown): string | undefined {
  const e = body as RawError | null;
  const parts = [...(e?.errorMessages ?? []), ...Object.values(e?.errors ?? {})];
  if (parts.length) return parts.join("; ");
  return typeof e?.message === "string" ? e.message : undefined;
}

export class JiraClient {
  constructor(private readonly creds: Credentials, private readonly transport: Transport) {}

  async get<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
    const { site, email, token } = this.creds;
    if (!site || !email || !token) {
      throw new JiraError("Add your Jira site, email and API token in the plugin settings.");
    }
    const res = await this.transport(`${site}${path}${query(params)}`, {
      Authorization: basicAuth(email, token),
      Accept: "application/json",
    });
    if (res.status === 401) throw new JiraError("Jira rejected the email or API token (401). Check them in settings.", 401);
    if (res.status === 403) throw new JiraError(errorText(res.json) ?? "Your Jira account can't see this (403).", 403);
    if (res.status === 404) throw new JiraError(errorText(res.json) ?? "Not found on this Jira site (404).", 404);
    if (res.status === 429) throw new JiraError("Jira is rate limiting requests (429). Try again in a minute.", 429);
    if (res.status >= 400) throw new JiraError(errorText(res.json) ?? `Jira returned HTTP ${res.status}`, res.status);
    return res.json as T;
  }

  /** The signed-in account's display name; used to test the connection. */
  async myself(): Promise<string> {
    const me = await this.get<{ displayName?: string; emailAddress?: string }>("/rest/api/3/myself");
    return me?.displayName ?? me?.emailAddress ?? "";
  }

  /** Issues matching a JQL query, in the query's order. */
  async search(jql: string, limit = MAX_ISSUES): Promise<{ issues: Issue[]; truncated: boolean }> {
    const raws: RawIssue[] = [];
    let nextPageToken: string | undefined;
    let truncated = false;
    for (;;) {
      const page = await this.get<RawJqlPage>("/rest/api/3/search/jql", {
        jql,
        fields: ISSUE_FIELDS.join(","),
        maxResults: 100,
        nextPageToken,
      });
      raws.push(...(page?.issues ?? []));
      nextPageToken = page?.nextPageToken;
      if (page?.isLast !== false || !nextPageToken || !page?.issues?.length) break;
      if (raws.length >= limit) {
        truncated = true;
        break;
      }
    }
    return { issues: normalizeIssues(this.creds.site, raws.slice(0, limit)), truncated: truncated || raws.length > limit };
  }

  async board(id: number): Promise<Board> {
    const [raw, config] = await Promise.all([
      this.get<RawBoard>(`/rest/agile/1.0/board/${id}`),
      this.get<RawBoardConfig>(`/rest/agile/1.0/board/${id}/configuration`),
    ]);
    return normalizeBoard(this.creds.site, id, raw ?? {}, config ?? {});
  }

  /** Active sprints first, then future ones, as Jira orders them. */
  async sprints(boardId: number): Promise<Sprint[]> {
    const values: NonNullable<RawSprintPage["values"]> = [];
    for (let startAt = 0; startAt < 1000; ) {
      const page = await this.get<RawSprintPage>(`/rest/agile/1.0/board/${boardId}/sprint`, {
        state: "active,future",
        startAt,
        maxResults: 50,
      });
      const got = page?.values ?? [];
      values.push(...got);
      if (page?.isLast !== false || !got.length) break;
      startAt += got.length;
    }
    const sprints = normalizeSprints(values);
    return [...sprints.filter((s) => s.state === "active"), ...sprints.filter((s) => s.state !== "active")];
  }

  /** A sprint's issues in rank order. */
  sprintIssues(boardId: number, sprintId: number): Promise<{ issues: Issue[]; truncated: boolean }> {
    return this.pagedIssues(`/rest/agile/1.0/board/${boardId}/sprint/${sprintId}/issue`, {});
  }

  /** Issues on a board (its filter, plus an optional JQL refinement) in rank order. */
  boardIssues(boardId: number, jql?: string): Promise<{ issues: Issue[]; truncated: boolean }> {
    return this.pagedIssues(`/rest/agile/1.0/board/${boardId}/issue`, { jql });
  }

  private async pagedIssues(
    path: string,
    params: Record<string, string | undefined>,
  ): Promise<{ issues: Issue[]; truncated: boolean }> {
    const raws: RawIssue[] = [];
    let total = 0;
    for (let startAt = 0; startAt < MAX_ISSUES; ) {
      const page = await this.get<RawIssuePage>(path, { ...params, fields: ISSUE_FIELDS.join(","), startAt, maxResults: 100 });
      const got = page?.issues ?? [];
      raws.push(...got);
      total = page?.total ?? raws.length;
      startAt += got.length;
      if (!got.length || startAt >= total) break;
    }
    return { issues: normalizeIssues(this.creds.site, raws.slice(0, MAX_ISSUES)), truncated: total > MAX_ISSUES };
  }
}
