/** The parts of Jira Cloud REST responses the plugin reads. Everything is optional: trust nothing. */

export interface RawStatus {
  id?: string;
  name?: string;
  statusCategory?: { key?: string };
}

export interface RawIssue {
  id?: string;
  key?: string;
  fields?: {
    summary?: string | null;
    status?: RawStatus | null;
    issuetype?: { name?: string } | null;
    priority?: { name?: string } | null;
    assignee?: { displayName?: string } | null;
    labels?: string[] | null;
    updated?: string | null;
    parent?: { key?: string } | null;
  };
}

/** GET /rest/api/3/search/jql */
export interface RawJqlPage {
  issues?: RawIssue[];
  nextPageToken?: string;
  isLast?: boolean;
}

/** Agile endpoints that page with startAt (board issues, sprint issues). */
export interface RawIssuePage {
  issues?: RawIssue[];
  startAt?: number;
  maxResults?: number;
  total?: number;
  isLast?: boolean;
}

/** GET /rest/agile/1.0/board/{id}/sprint */
export interface RawSprintPage {
  values?: { id?: number; name?: string; state?: string; startDate?: string; endDate?: string; goal?: string }[];
  isLast?: boolean;
  startAt?: number;
  maxResults?: number;
}

/** GET /rest/agile/1.0/board/{id} */
export interface RawBoard {
  id?: number;
  name?: string;
  type?: string;
}

/** GET /rest/agile/1.0/board/{id}/configuration */
export interface RawBoardConfig {
  name?: string;
  columnConfig?: { columns?: { name?: string; statuses?: { id?: string }[] }[] };
}

/** Jira's error body: { errorMessages: [...], errors: { field: message } } */
export interface RawError {
  errorMessages?: string[];
  errors?: Record<string, string>;
  message?: string;
}
