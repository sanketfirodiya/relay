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
| **Import** | Import Postman collection v2.0/v2.1 and environment JSON files, with a preview, nested folders, supported auth, and local secret variables. |
| **Cookies** | Automatically reuse API cookies, with a Cookies panel and separate in-memory jars for each user, workspace, and environment. |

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

## Launching the desktop app

For day-to-day use after setup, open a terminal in the repository root and run:

```bash
pnpm dev
```

This starts the Vite development server and opens the native Relay window. Keep the terminal running while using the app; press **Ctrl+C** to stop it. The first launch compiles the Rust app and takes longer. The desktop app supports automatic cookies and sends API requests without browser CORS restrictions.

### First-time setup with hosted Supabase

Install Node 20+, pnpm, and the Rust toolchain. On macOS, install Xcode Command Line Tools with `xcode-select --install` if they are missing. Other platforms need the native build dependencies for Tauri v2.

```bash
pnpm install --frozen-lockfile
```

If `apps/desktop/.env` does not already exist, copy `apps/desktop/.env.example` to it. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to your hosted project's URL and anon key. Use the client anon key, not a service-role key. The `.env` file is ignored by Git.

Apply the backend migrations and configure email codes as described in **Deploying the backend** below, then run `pnpm dev`. Once configured, future launches need only `pnpm dev`. Hosted Supabase does not require a local Docker or Supabase server.

### Optional: run Supabase locally

To develop against a separate local backend, also install the [Supabase CLI](https://supabase.com/docs/guides/cli) and Docker. Start Docker, then run:

```bash
supabase start                 # prints API URL + anon key
supabase db reset              # recreates the LOCAL database and applies migrations
```

Set the values in `apps/desktop/.env` to this local backend, then run `pnpm dev`. Sign-in codes show up in the local inbox at http://localhost:54324. To try the team flow, invite a second email from **Members**, sign out, and sign in as that address. After stopping the backend, run `supabase start` before launching Relay again; resetting the database is not part of everyday startup.

### Browser preview and port conflicts

`pnpm dev:web` runs only the UI in a browser. That's useful for UI work, but requests go through `fetch`, so CORS applies.

If sending a request fails in the browser, the API must include Relay's exact origin (for example `http://localhost:1420`) in `Access-Control-Allow-Origin`. An OPTIONS response with allowed methods/headers alone is insufficient. Use `pnpm dev` for the native desktop client and automatic cookie jars.

If port 1420 is already occupied by another Relay dev server, stop that server before running `pnpm dev`, or reuse it by launching just the desktop window:

```bash
pnpm --filter @relay/desktop tauri dev --config '{"build":{"beforeDevCommand":""}}'
```

## Deploying the backend (hosted Supabase)

```bash
supabase link --project-ref <ref>
supabase db push
```

Then in the Supabase dashboard:
1. **Authentication → Emails:** update both **Magic link or OTP** and **Confirm sign up** to include `{{ .Token }}` instead of a `{{ .ConfirmationURL }}` link. The desktop app signs in with the emailed code; its length is configured under **Sign In / Providers → Email → Email OTP length** (local development uses 6 digits). See `supabase/templates/magic_link.html`. Local template settings in `supabase/config.toml` are not applied to hosted Auth by `supabase db push`.
2. **Auth → SMTP:** configure a real sender for production.
3. Point the app's `.env` at the project URL and anon key, then run `pnpm build` to produce installers.

## Importing from Postman

Click **Import JSON** in the top bar. Choose one or more collection/environment JSON exports, or paste a single export, then click **Preview import**. Review the counts and compatibility notes, mark sensitive environment variables as **Keep value local (secret)**, and click **Import to workspace**. Existing collections and environments are kept; imports create new copies. Editors, admins, and owners can import.

Supported request data includes nested folders, methods, URLs, query parameters, headers, raw JSON/text bodies, URL-encoded form bodies, and Bearer/Basic/API key auth. Collection and folder auth is copied onto the imported requests. Collection variables become a separate environment that you can select or merge into another environment manually. Variables already marked secret in the export stay local automatically.

Unfinished requests without a URL are preserved with a blank URL. The preview lists their collection/folder paths, and Relay requires a URL before sending them.

Scripts, tests, saved responses, multipart/file/GraphQL bodies, unsupported auth types, and folder/request variables are not imported; the preview lists compatibility notes. Request bodies omitted by the importer must be configured manually before sending. Imports never send requests. Limits: 20 files, 5 MB combined JSON, and 2,000 requests/folders per batch. See [Postman's export instructions](https://learning.postman.com/docs/getting-started/importing-and-exporting/exporting-data/).

Apply the latest Supabase migrations before using import on an existing backend (`supabase db push` for a linked hosted project). The import RPC uses the caller's workspace permissions and saves the whole batch in a single transaction.

## Automatic cookies (desktop)

Relay captures response `Set-Cookie` headers and sends matching cookies on later requests, including cookies received during redirects. Sign in to your API once, then send its other requests without copying the auth cookie. Cookie domain, path, Secure, expiry, replacement, and deletion rules are handled by the native HTTP client. An explicit `Cookie` request header overrides the automatic header.

Open **Cookies** in the top bar to inspect the current workspace/environment jar, reveal masked values, delete a cookie, or clear the jar. Each user, workspace, and environment has a separate jar; **No environment** also has its own jar. Switching environments preserves each jar for when you switch back. Cookies are held in native memory, never synced to Supabase or saved to disk, and cleared on sign-out or app exit. Browser-only development does not use these jars or ambient browser cookies.

## Tests

```bash
pnpm test                      # request building, variable resolution, Postman parsing and import persistence
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --lib # cookie rules, isolation, native HTTP fixture
# RLS + triggers against any Postgres 15+:
cat supabase/tests/shim.sql supabase/migrations/*.sql supabase/tests/rls_test.sql supabase/tests/import_test.sql | psql -v ON_ERROR_STOP=1 <db-url>
```

The SQL suites cover outsider isolation, invite acceptance, viewer permissions, stale-version writes, revision recording, stripping secret values, import permissions, nested folders, and rolling back a failed import without partial data.

## Suggested next steps

- Import from OpenAPI specs
- Store secrets in the OS keychain instead of webview `localStorage`
- Invite emails: send a notification from an Edge Function. Today invitees join automatically the next time they sign in with the invited address.
- Drag-and-drop reordering, duplicating requests, folder-level auth/headers inheritance
- Pre-request and test scripts, a collection runner, and a CLI for CI
- An activity feed per workspace, built from `item_revisions` + `comments`
