import { describe, expect, it } from "vitest";
import { basicAuth, JiraClient, JiraError, KANBAN_JQL, MAX_ISSUES, retryDelayMs, type HttpResponse, type Transport } from "../src/jira/client";
import { rawIssue, SITE } from "./fixtures";

const creds = { site: SITE, email: "me@example.com", token: "t0ken" };

/** A transport that answers by path and records every request. */
function fake(routes: (url: URL) => HttpResponse): { transport: Transport; calls: { url: URL; headers: Record<string, string> }[] } {
  const calls: { url: URL; headers: Record<string, string> }[] = [];
  return {
    calls,
    transport: async (url, headers) => {
      const u = new URL(url);
      calls.push({ url: u, headers });
      return routes(u);
    },
  };
}

const ok = (json: unknown): HttpResponse => ({ status: 200, json });

describe("basicAuth", () => {
  it("encodes email and token, including non-ASCII", () => {
    expect(basicAuth("me@example.com", "t0ken")).toBe(`Basic ${btoa("me@example.com:t0ken")}`);
    expect(Buffer.from(basicAuth("çağ@example.com", "x").slice(6), "base64").toString("utf8")).toBe("çağ@example.com:x");
  });
});

describe("JiraClient.get", () => {
  it("sends basic auth to the site and nowhere else", async () => {
    const f = fake(() => ok({ displayName: "Ada" }));
    expect(await new JiraClient(creds, f.transport).myself()).toBe("Ada");
    expect(f.calls[0].url.origin).toBe(SITE);
    expect(f.calls[0].url.pathname).toBe("/rest/api/3/myself");
    expect(f.calls[0].headers.Authorization).toBe(basicAuth("me@example.com", "t0ken"));
  });

  it("refuses to call without credentials", async () => {
    const f = fake(() => ok({}));
    await expect(new JiraClient({ ...creds, token: "" }, f.transport).myself()).rejects.toThrow(/API token/);
    expect(f.calls).toHaveLength(0);
  });

  it("turns Jira errors into readable messages", async () => {
    const run = (status: number, json: unknown) => new JiraClient(creds, fake(() => ({ status, json })).transport).myself();
    await expect(run(401, null)).rejects.toThrow(/email or API token/);
    await expect(run(400, { errorMessages: ["Field 'foo' does not exist"], errors: {} })).rejects.toThrow("Field 'foo' does not exist");
    await expect(run(404, null)).rejects.toThrow(/404/);
    await expect(run(500, null)).rejects.toBeInstanceOf(JiraError);
  });
});

describe("rate limiting", () => {
  it("waits and retries a 429, then succeeds", async () => {
    let n = 0;
    const f = fake(() => (++n === 1 ? { status: 429, json: null, headers: { "Retry-After": "3" } } : ok({ displayName: "Ada" })));
    const waits: number[] = [];
    const client = new JiraClient(creds, f.transport, async (ms) => void waits.push(ms));
    expect(await client.myself()).toBe("Ada");
    expect(waits).toEqual([3000]);
    expect(f.calls).toHaveLength(2);
  });

  it("gives up after two retries", async () => {
    const f = fake(() => ({ status: 429, json: null }));
    const waits: number[] = [];
    const client = new JiraClient(creds, f.transport, async (ms) => void waits.push(ms));
    await expect(client.myself()).rejects.toThrow(/rate limiting/);
    expect(waits).toEqual([1000, 2000]);
    expect(f.calls).toHaveLength(3);
  });

  it("caps the wait at ten seconds", () => {
    expect(retryDelayMs({ "retry-after": "600" }, 0)).toBe(10_000);
    expect(retryDelayMs({ "retry-after": "soon" }, 1)).toBe(2000);
  });
});

describe("JiraClient.search", () => {
  it("follows nextPageToken and asks only for the fields it shows", async () => {
    const f = fake((u) =>
      u.searchParams.get("nextPageToken")
        ? ok({ issues: [rawIssue("ABC-2")], isLast: true })
        : ok({ issues: [rawIssue("ABC-1")], nextPageToken: "p2", isLast: false }),
    );
    const res = await new JiraClient(creds, f.transport).search("project = ABC ORDER BY rank");
    expect(res.issues.map((i) => i.key)).toEqual(["ABC-1", "ABC-2"]);
    expect(res.truncated).toBe(false);
    expect(f.calls).toHaveLength(2);
    expect(f.calls[0].url.pathname).toBe("/rest/api/3/search/jql");
    expect(f.calls[0].url.searchParams.get("jql")).toBe("project = ABC ORDER BY rank");
    expect(f.calls[0].url.searchParams.get("fields")).toContain("summary");
  });

  it("keeps paging when a page leaves isLast out", async () => {
    const f = fake((u) =>
      u.searchParams.get("nextPageToken") ? ok({ issues: [rawIssue("ABC-2")] }) : ok({ issues: [rawIssue("ABC-1")], nextPageToken: "p2" }),
    );
    const res = await new JiraClient(creds, f.transport).search("x");
    expect(res.issues.map((i) => i.key)).toEqual(["ABC-1", "ABC-2"]);
  });

  it("stops at the limit and says so", async () => {
    let n = 0;
    const f = fake(() => ok({ issues: [rawIssue(`ABC-${++n}`), rawIssue(`ABC-${++n}`)], nextPageToken: "more", isLast: false }));
    const res = await new JiraClient(creds, f.transport).search("x", 3);
    expect(res.issues).toHaveLength(3);
    expect(res.truncated).toBe(true);
  });
});

describe("agile endpoints", () => {
  it("loads a board with its columns", async () => {
    const f = fake((u) =>
      u.pathname.endsWith("/configuration")
        ? ok({ columnConfig: { columns: [{ name: "To Do", statuses: [{ id: "1" }] }] } })
        : ok({ id: 4, name: "Team", type: "kanban" }),
    );
    const board = await new JiraClient(creds, f.transport).board(4);
    expect(board.name).toBe("Team");
    expect(board.columns).toEqual([{ name: "To Do", statusIds: ["1"] }]);
  });

  it("lists active sprints before future ones, across pages", async () => {
    const f = fake((u) =>
      u.searchParams.get("startAt") === "0"
        ? ok({ values: [{ id: 2, name: "S2", state: "future" }], isLast: false })
        : ok({ values: [{ id: 1, name: "S1", state: "active" }], isLast: true }),
    );
    const sprints = await new JiraClient(creds, f.transport).sprints(4);
    expect(sprints.map((s) => s.name)).toEqual(["S1", "S2"]);
    expect(f.calls[0].url.searchParams.get("state")).toBe("active,future");
  });

  it("pages board issues by startAt and passes the kanban refinement", async () => {
    const f = fake((u) =>
      u.searchParams.get("startAt") === "0"
        ? ok({ issues: [rawIssue("ABC-1"), rawIssue("ABC-2")], total: 3 })
        : ok({ issues: [rawIssue("ABC-3")], total: 3 }),
    );
    const res = await new JiraClient(creds, f.transport).boardIssues(4, KANBAN_JQL);
    expect(res.issues.map((i) => i.key)).toEqual(["ABC-1", "ABC-2", "ABC-3"]);
    expect(f.calls[1].url.searchParams.get("startAt")).toBe("2");
    expect(f.calls[0].url.searchParams.get("jql")).toBe(KANBAN_JQL);
  });

  it("pages past 100 issues when Jira leaves total out", async () => {
    let n = 0;
    const f = fake((u) => {
      const size = u.searchParams.get("startAt") === "200" ? 30 : 100;
      return ok({ issues: Array.from({ length: size }, () => rawIssue(`ABC-${++n}`)) });
    });
    const res = await new JiraClient(creds, f.transport).boardIssues(4);
    expect(res.issues).toHaveLength(230);
    expect(res.truncated).toBe(false);
    expect(f.calls).toHaveLength(3);
  });

  it("keeps paging when Jira caps the page size below what was asked", async () => {
    let n = 0;
    const f = fake((u) =>
      u.searchParams.get("startAt") === "50"
        ? ok({ issues: [rawIssue(`ABC-${++n}`)], maxResults: 50 })
        : ok({ issues: Array.from({ length: 50 }, () => rawIssue(`ABC-${++n}`)), maxResults: 50 }),
    );
    expect((await new JiraClient(creds, f.transport).boardIssues(4)).issues).toHaveLength(51);
  });

  it("stops on isLast even when the page is full", async () => {
    const f = fake(() => ok({ issues: Array.from({ length: 100 }, (_, i) => rawIssue(`ABC-${i + 1}`)), isLast: true }));
    await new JiraClient(creds, f.transport).boardIssues(4);
    expect(f.calls).toHaveLength(1);
  });

  it("caps sprint issues at MAX_ISSUES", async () => {
    let n = 0;
    const f = fake(() => ok({ issues: Array.from({ length: 100 }, () => rawIssue(`ABC-${++n}`)), total: 5000 }));
    const res = await new JiraClient(creds, f.transport).sprintIssues(4, 1);
    expect(res.issues).toHaveLength(MAX_ISSUES);
    expect(res.truncated).toBe(true);
    expect(f.calls[0].url.pathname).toBe("/rest/agile/1.0/board/4/sprint/1/issue");
  });
});

describe("JiraClient.boardContent", () => {
  /** A board of the given type; sprints is the sprint list, or a status code for the sprint call. */
  function boardSite(type: string, sprints: unknown[] | number) {
    return fake((u) => {
      const path = u.pathname;
      if (path.endsWith("/configuration")) return ok({ columnConfig: { columns: [{ name: "To Do", statuses: [{ id: "1" }] }] } });
      if (path.endsWith("/sprint")) {
        return typeof sprints === "number"
          ? { status: sprints, json: { errorMessages: ["The board does not support sprints"] } }
          : ok({ values: sprints, isLast: true });
      }
      if (path.includes("/sprint/")) return ok({ issues: [rawIssue("ABC-1")], total: 1 });
      if (path.endsWith("/issue")) return ok({ issues: [rawIssue("ABC-2")], total: 1 });
      return ok({ id: 4, name: "Team", type });
    });
  }
  const active = { id: 7, name: "S7", state: "active" };

  it("shows the active sprint of a team-managed board that runs sprints", async () => {
    const f = boardSite("simple", [active]);
    const res = await new JiraClient(creds, f.transport).boardContent(4);
    expect(res.sprintId).toBe(7);
    expect(res.sprints?.map((s) => s.name)).toEqual(["S7"]);
    expect(res.issues.map((i) => i.key)).toEqual(["ABC-1"]);
  });

  it("treats a team-managed board without sprints as kanban", async () => {
    for (const sprints of [[], 400]) {
      const f = boardSite("simple", sprints);
      const res = await new JiraClient(creds, f.transport).boardContent(4);
      expect(res.sprints).toBeUndefined();
      expect(res.issues.map((i) => i.key)).toEqual(["ABC-2"]);
      expect(f.calls.at(-1)?.url.searchParams.get("jql")).toBe(KANBAN_JQL);
    }
  });

  it("never asks a kanban board for sprints", async () => {
    const f = boardSite("kanban", [active]);
    await new JiraClient(creds, f.transport).boardContent(4);
    expect(f.calls.some((c) => c.url.pathname.endsWith("/sprint"))).toBe(false);
  });

  it("keeps the chosen sprint, and says when a scrum board has none", async () => {
    const two = [active, { id: 8, name: "S8", state: "future" }];
    expect((await new JiraClient(creds, boardSite("scrum", two).transport).boardContent(4, 8)).sprintId).toBe(8);
    expect((await new JiraClient(creds, boardSite("scrum", two).transport).boardContent(4, 99)).sprintId).toBe(7);
    const none = await new JiraClient(creds, boardSite("scrum", []).transport).boardContent(4);
    expect(none.sprints).toEqual([]);
    expect(none.issues).toEqual([]);
  });

  it("reports a scrum board's sprint error instead of hiding it", async () => {
    await expect(new JiraClient(creds, boardSite("scrum", 400).transport).boardContent(4)).rejects.toBeInstanceOf(JiraError);
  });
});
