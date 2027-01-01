# ⇄ Relay

A team-first API client, built as a Postman alternative. Collections, environments, comments and change history live in a shared workspace that syncs live between teammates. Requests are sent from a native Tauri app, so there are no CORS limits and `localhost` works.

## What's in the MVP

| Area | What it does |
|---|---|
| **Requests** | REST requests with method, URL, query params, headers, a JSON/text/form body, and auth (Bearer, Basic, API key). Responses show pretty-printed JSON, headers, status, time and size. |
| **Organization** | Workspaces → collections → nested folders → requests, plus multiple tabs and a filter |
| **Environments** | Shared environments using `{{variable}}` interpolation, with warnings for unresolved variables |
| **Secrets** | Variables marked *secret* never leave your machine. The server strips their values with a DB trigger, and each teammate keeps their own value locally. |
| **Live sync** | Saves push to teammates instantly through Supabase Realtime. Presence avatars show who has each request open. |
| **Conflicts** | Saves use optimistic concurrency: each update checks `version`. If a teammate saved first, you choose to overwrite or load theirs. If you have unsaved edits when their change arrives, a banner warns you. |
| **Change history** | Every save of a request is recorded server-side as a revision, showing who changed what fields. Any revision can be restored. |
| **Comments** | Threaded comments on each request. Viewers can comment too. |
| **Team & roles** | Email-code sign-in and invites by email. Roles are owner, admin, editor and viewer, enforced with Postgres RLS. |
| **History** | Your sent requests are kept locally (private to you) |

## Architecture

```
apps/desktop/            Tauri v2 app
  src-tauri/src/lib.rs   send_http command — reqwest (rustls), timing, size, redirects
  src/lib/store.ts       Zustand store: data loading, realtime subscriptions, drafts, conflicts, presence
  src/lib/vars.ts        {{var}} interpolation + request building (unit-tested)
  src/lib/local.ts       local-only storage: secret values, history, prefs
  src/components/        React UI
supabase/
  migrations/            schema, RLS policies, triggers, realtime publication
  tests/                 RLS/trigger test suite runnable on plain Postgres
```

**Data model:** `workspaces`, `workspace_members` (role), `workspace_invites`, `collections`, `items` (folders and requests, self-referencing `parent_id`), `environments`, `item_revisions`, `comments`. Every table has RLS keyed on `has_role(workspace_id, min_role)`.

## Getting started (local)

Prereqs: Node 20+, pnpm, Rust, the [Supabase CLI](https://supabase.com/docs/guides/cli), and Docker.

```bash
pnpm install
supabase start                 # prints API URL + anon key
supabase db reset              # applies migrations
cp apps/desktop/.env.example apps/desktop/.env   # paste URL + anon key
pnpm dev                       # launches the desktop app
```

Sign in with any email. Sign-in codes show up in the local inbox at http://localhost:54324. To try the team flow, invite a second email from **Members**, sign out, and sign in as that address.

`pnpm dev:web` runs only the UI in a browser. That's useful for UI work, but requests go through `fetch`, so CORS applies.

## Deploying the backend (hosted Supabase)

```bash
supabase link --project-ref <ref>
supabase db push
```

Then in the Supabase dashboard:
1. **Authentication → Emails:** update both **Magic link or OTP** and **Confirm sign up** to include `{{ .Token }}` instead of a `{{ .ConfirmationURL }}` link. The desktop app signs in with the emailed code; its length is configured under **Sign In / Providers → Email → Email OTP length** (local development uses 6 digits). See `supabase/templates/magic_link.html`. Local template settings in `supabase/config.toml` are not applied to hosted Auth by `supabase db push`.
2. **Auth → SMTP:** configure a real sender for production.
3. Point the app's `.env` at the project URL and anon key, then run `pnpm build` to produce installers.

## Tests

```bash
pnpm test                      # request building / variable resolution
# RLS + triggers against any Postgres 15+:
cat supabase/tests/shim.sql supabase/migrations/*.sql supabase/tests/rls_test.sql | psql <db-url>
```

The RLS suite covers: outsider isolation, invite acceptance, viewers being unable to edit or self-promote while still able to comment, rejection of stale-version writes, revision recording, and stripping of secret values.

## Suggested next steps

- Import from Postman collections or OpenAPI specs (the biggest adoption lever for a Postman alternative)
- Store secrets in the OS keychain instead of webview `localStorage`
- Invite emails: send a notification from an Edge Function. Today invitees join automatically the next time they sign in with the invited address.
- Drag-and-drop reordering, duplicating requests, folder-level auth/headers inheritance
- Pre-request and test scripts, a collection runner, and a CLI for CI
- An activity feed per workspace, built from `item_revisions` + `comments`
