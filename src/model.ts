/** Jira's three status categories, plus "unknown" when a response leaves it out. */
export type StatusCategory = "new" | "indeterminate" | "done" | "unknown";

export interface Status {
  id: string;
  name: string;
  category: StatusCategory;
}

export interface Issue {
  id: string;
  key: string;
  /** Link to the issue on the Jira site. */
  url: string;
  summary: string;
  status: Status;
  type?: string;
  priority?: string;
  assignee?: string;
  labels: string[];
  /** ISO timestamp of the last update. */
  updated?: string;
  parentKey?: string;
}

/** A board column and the statuses mapped to it, in board order. */
export interface Column {
  name: string;
  statusIds: string[];
}

export interface Board {
  id: number;
  name: string;
  /** "scrum" or "kanban" (Jira also has "simple" boards, which behave like kanban here). */
  type: string;
  columns: Column[];
  url: string;
}

export interface Sprint {
  id: number;
  name: string;
  state: "active" | "future" | "closed";
  startDate?: string;
  endDate?: string;
  goal?: string;
}
