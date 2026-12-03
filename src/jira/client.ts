import type { Board, Issue, Sprint } from "../model";
import { normalizeBoard, normalizeIssues, normalizeSprints } from "./normalize";
import type { RawBoard, RawBoardConfig, RawError, RawIssue, RawIssuePage, RawJqlPage, RawSprintPage } from "./raw";

export interface HttpResponse {
  status: number;
  json: unknown;
  /** Response headers, lower-case names. Only retry-after is read. */
  headers?: Record<string, string>;
}

/** What a board view shows: the board, its sprints when it has them, and the issues. */
export interface BoardContent {
  board: Board;
  /** Set when the board runs sprints; empty when it has none active or planned. */
  sprints?: Sprint[];
  /** The sprint whose issues are shown. */
  sprintId?: number;
  issues: Issue[];
  truncated: boolean;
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

/** Retries after a 429, and the longest wait between them. */
const RATE_LIMIT_RETRIES = 2;
const MAX_RETRY_WAIT_MS = 10_000;

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/** How long to wait before retry number `attempt` (0-based): Retry-After when given, else 1 s, 2 s… */
export function retryDelayMs(headers: Record<string, string> | undefined, attempt: number): number {
  const header = Object.entries(headers ?? {}).find(([k]) => k.toLowerCase() === "retry-after")?.[1];
  const seconds = header !== undefined ? Number(header) : NaN;
  const ms = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : 1000 * 2 ** attempt;
  return Math.min(ms, MAX_RETRY_WAIT_MS);
}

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
  constructor(
    private readonly creds: Credentials,
    private readonly transport: Transport,
    private readonly sleep: (ms: number) => Promise<void> = wait,
  ) {}

  async get<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
    const { site, email, token } = this.creds;
    if (!site || !email || !token) {
      throw new JiraError("Add your Jira site, email and API token in the plugin settings.");
    }
    const url = `${site}${path}${query(params)}`;
    const headers = { Authorization: basicAuth(email, token), Accept: "application/json" };
    let res = await this.transport(url, headers);
    for (let attempt = 0; res.status === 429 && attempt < RATE_LIMIT_RETRIES; attempt++) {
      await this.sleep(retryDelayMs(res.headers, attempt));
      res = await this.transport(url, headers);
    }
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
      if (page?.isLast === true || !nextPageToken || !page?.issues?.length) break;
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
      // Some responses leave isLast out; a short page is then the last one.
      if (page?.isLast === true || !got.length || (page?.isLast !== false && got.length < 50)) break;
      startAt += got.length;
    }
    const sprints = normalizeSprints(values);
    return [...sprints.filter((s) => s.state === "active"), ...sprints.filter((s) => s.state !== "active")];
  }

  /**
   * A board's content. Company-managed boards say "scrum" or "kanban"; team-managed boards say
   * "simple" whether or not they run sprints, so for those the sprints decide: a board with
   * active or future sprints shows a sprint, any other shows open and recently updated issues.
   */
  async boardContent(boardId: number, sprintId?: number): Promise<BoardContent> {
    const board = await this.board(boardId);
    const sprints = board.type === "kanban" ? undefined : await this.sprintsIfSupported(boardId, board.type === "scrum");
    if (!sprints || (!sprints.length && board.type !== "scrum")) {
      return { board, ...(await this.boardIssues(boardId, KANBAN_JQL)) };
    }
    const chosen = sprints.some((s) => s.id === sprintId) ? sprintId : sprints[0]?.id;
    if (chosen === undefined) return { board, sprints, issues: [], truncated: false };
    return { board, sprints, sprintId: chosen, ...(await this.sprintIssues(boardId, chosen)) };
  }

  /** Sprints, or undefined when Jira says the board has sprints turned off (400). */
  private async sprintsIfSupported(boardId: number, required: boolean): Promise<Sprint[] | undefined> {
    try {
      return await this.sprints(boardId);
    } catch (e) {
      if (!required && e instanceof JiraError && e.status === 400) return undefined;
      throw e;
    }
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
    const pageSize = 100;
    let more = true;
    for (let startAt = 0; more && raws.length < MAX_ISSUES; ) {
      const page = await this.get<RawIssuePage>(path, { ...params, fields: ISSUE_FIELDS.join(","), startAt, maxResults: pageSize });
      const got = page?.issues ?? [];
      raws.push(...got);
      startAt += got.length;
      // Jira may leave total or isLast out, and may cap the page below what was asked,
      // so a page is the last one only when it says so, the total is reached, or it comes back short.
      const total = typeof page?.total === "number" ? page.total : undefined;
      more =
        got.length > 0 &&
        page?.isLast !== true &&
        (total !== undefined ? startAt < total : got.length >= Math.min(pageSize, page?.maxResults ?? pageSize));
    }
    return { issues: normalizeIssues(this.creds.site, raws.slice(0, MAX_ISSUES)), truncated: more || raws.length > MAX_ISSUES };
  }
}
