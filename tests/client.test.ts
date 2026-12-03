import { describe, expect, it } from "vitest";
import { basicAuth, JiraClient, JiraError, KANBAN_JQL, MAX_ISSUES, type HttpResponse, type Transport } from "../src/jira/client";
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

  it("caps sprint issues at MAX_ISSUES", async () => {
    let n = 0;
    const f = fake(() => ok({ issues: Array.from({ length: 100 }, () => rawIssue(`ABC-${++n}`)), total: 5000 }));
    const res = await new JiraClient(creds, f.transport).sprintIssues(4, 1);
    expect(res.issues).toHaveLength(MAX_ISSUES);
    expect(res.truncated).toBe(true);
    expect(f.calls[0].url.pathname).toBe("/rest/agile/1.0/board/4/sprint/1/issue");
  });
});
