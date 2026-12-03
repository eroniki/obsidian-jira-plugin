import { describe, expect, it } from "vitest";
import { boardUrl, issueUrl, normalizeSite, parseBoardId } from "../src/jira/site";

describe("normalizeSite", () => {
  it("accepts a bare name, a host or a full address", () => {
    expect(normalizeSite("example")).toBe("https://example.atlassian.net");
    expect(normalizeSite("example.atlassian.net")).toBe("https://example.atlassian.net");
    expect(normalizeSite(" https://Example.atlassian.net/jira/software/projects/ABC/boards/3 ")).toBe("https://example.atlassian.net");
    expect(normalizeSite("https://legacy.jira.com")).toBe("https://legacy.jira.com");
  });

  it("refuses other hosts and plain http", () => {
    expect(normalizeSite("")).toBeUndefined();
    expect(normalizeSite("http://example.atlassian.net")).toBeUndefined();
    expect(normalizeSite("https://jira.example.com")).toBeUndefined();
    expect(normalizeSite("https://example.atlassian.net.evil.test")).toBeUndefined();
  });
});

describe("parseBoardId", () => {
  it("reads board addresses and numbers", () => {
    expect(parseBoardId("12")).toBe(12);
    expect(parseBoardId("https://example.atlassian.net/jira/software/projects/ABC/boards/12")).toBe(12);
    expect(parseBoardId("https://example.atlassian.net/jira/software/c/projects/ABC/boards/7/backlog")).toBe(7);
    expect(parseBoardId("https://example.atlassian.net/secure/RapidBoard.jspa?rapidView=42&view=planning")).toBe(42);
  });

  it("refuses anything else", () => {
    expect(parseBoardId("")).toBeUndefined();
    expect(parseBoardId("0")).toBeUndefined();
    expect(parseBoardId("https://example.atlassian.net/browse/ABC-1")).toBeUndefined();
  });
});

describe("links", () => {
  it("builds issue and board links", () => {
    expect(issueUrl("https://example.atlassian.net", "ABC-1")).toBe("https://example.atlassian.net/browse/ABC-1");
    expect(boardUrl("https://example.atlassian.net", 3)).toBe("https://example.atlassian.net/secure/RapidBoard.jspa?rapidView=3");
  });
});
