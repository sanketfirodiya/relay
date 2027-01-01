export type Role = "viewer" | "editor" | "admin" | "owner";
export const ROLE_RANK: Record<Role, number> = { viewer: 1, editor: 2, admin: 3, owner: 4 };
export const atLeast = (role: Role | null, min: Role) => !!role && ROLE_RANK[role] >= ROLE_RANK[min];

export interface KV {
  key: string;
  value: string;
  enabled: boolean;
}

export interface EnvVar extends KV {
  /** Secret values are never sent to the server; each teammate stores their own locally. */
  secret: boolean;
}

export type BodyMode = "none" | "json" | "text" | "form-urlencoded";
export interface RequestBody {
  mode: BodyMode;
  raw: string;
  form?: KV[];
}

export type AuthConfig =
  | { type: "none" }
  | { type: "bearer"; token: string }
  | { type: "basic"; username: string; password: string }
  | { type: "apikey"; key: string; value: string; in: "header" | "query" };

export interface Profile {
  id: string;
  email: string;
  display_name: string | null;
}

export interface Workspace {
  id: string;
  name: string;
  created_at: string;
}

export interface Member {
  workspace_id: string;
  user_id: string;
  role: Role;
  joined_at: string;
  profile?: Profile;
}

export interface Invite {
  id: string;
  workspace_id: string;
  email: string;
  role: Role;
  created_at: string;
  accepted_at: string | null;
}

export interface Collection {
  id: string;
  workspace_id: string;
  name: string;
  description: string;
  sort_order: number;
  version: number;
}

export interface Item {
  id: string;
  workspace_id: string;
  collection_id: string;
  parent_id: string | null;
  kind: "folder" | "request";
  name: string;
  sort_order: number;
  method: string;
  url: string;
  params: KV[];
  headers: KV[];
  body: RequestBody;
  auth: AuthConfig;
  version: number;
  updated_by: string | null;
  updated_at: string;
}

/** Fields of a request a user can edit (and that are versioned). */
export type RequestFields = Pick<Item, "name" | "method" | "url" | "params" | "headers" | "body" | "auth">;
export const REQUEST_FIELDS: (keyof RequestFields)[] = ["name", "method", "url", "params", "headers", "body", "auth"];

export interface Environment {
  id: string;
  workspace_id: string;
  name: string;
  variables: EnvVar[];
  version: number;
  updated_by: string | null;
  updated_at: string;
}

export interface Revision {
  id: number;
  item_id: string;
  version: number;
  snapshot: RequestFields;
  edited_by: string | null;
  edited_at: string;
}

export interface Comment {
  id: string;
  item_id: string;
  author_id: string;
  body: string;
  created_at: string;
}

export interface CookieScope {
  user_id: string;
  workspace_id: string;
  environment_id: string | null;
}

export interface StoredCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  secure: boolean;
  http_only: boolean;
  host_only: boolean;
  expires: number | null;
}

export interface HttpRequest {
  method: string;
  url: string;
  headers: [string, string][];
  body: string | null;
  timeout_ms?: number;
  insecure?: boolean;
  cookie_scope?: CookieScope;
}

export interface HttpResponse {
  status: number;
  status_text: string;
  headers: [string, string][];
  body: string;
  is_binary: boolean;
  size_bytes: number;
  elapsed_ms: number;
}

export interface HistoryEntry {
  id: string;
  at: string;
  workspace_id: string;
  item_id: string | null;
  method: string;
  url: string;
  status: number | null;
  elapsed_ms: number | null;
  error?: string;
}

export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
