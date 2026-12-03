/**
 * Turn what the user typed into a Jira Cloud site origin: "acme", "acme.atlassian.net" and
 * "https://acme.atlassian.net/jira/..." all become "https://acme.atlassian.net".
 * Returns undefined for anything that isn't an https Jira Cloud site.
 */
export function normalizeSite(input: string): string | undefined {
  let s = input.trim();
  if (!s) return undefined;
  if (/^[a-z0-9][a-z0-9-]*$/i.test(s)) s = `${s}.atlassian.net`;
  if (!/^[a-z]+:\/\//i.test(s)) s = `https://${s}`;
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:") return undefined;
  const host = url.hostname.toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*\.(atlassian\.net|jira\.com)$/.test(host)) return undefined;
  return `https://${host}`;
}

/**
 * A board id from a board URL or a bare number:
 * ".../jira/software/projects/KEY/boards/12", ".../secure/RapidBoard.jspa?rapidView=12" or "12".
 */
export function parseBoardId(input: string): number | undefined {
  const s = input.trim();
  const m = /^(\d+)$/.exec(s) ?? /\/boards\/(\d+)/.exec(s) ?? /[?&]rapidView=(\d+)/.exec(s);
  if (!m) return undefined;
  const id = Number(m[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

export function issueUrl(site: string, key: string): string {
  return `${site}/browse/${encodeURIComponent(key)}`;
}

/** The board's own page; Jira redirects this to the board in whichever project it lives. */
export function boardUrl(site: string, id: number): string {
  return `${site}/secure/RapidBoard.jspa?rapidView=${id}`;
}
