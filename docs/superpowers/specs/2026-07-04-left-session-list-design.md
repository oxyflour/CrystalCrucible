# Left Session List Design

## Summary

Add a left-hand session list to the Hermes chat page so one browser user can keep multiple chat sessions, switch between them, and create a new blank session. The chat area on the right keeps the existing branch-level conversation behavior inside the currently selected session.

## Confirmed Decisions

- Use a standard desktop sidebar layout with the session list on the left and chat on the right.
- Show a `New Session` action at the top of the sidebar.
- Session titles come from the first user message in that session.
- If no user message exists yet, show `New Session` as the temporary title.
- Sort sessions by `updatedAt` descending.
- Creating a new session always starts a blank conversation and does not copy the current one.
- While a response is still streaming, disable session switching and session creation.
- On narrow screens, replace the fixed sidebar with a toggleable drawer.
- Keep using `/api/hermes/chat`; upgrade its payload from one snapshot to a multi-session workspace.
- Preserve existing single-session data by migrating it into the new format on read.

## Goals

- Let users see their recent sessions in the page chrome instead of managing only one persistent chat.
- Keep session-level history separate while preserving the existing in-session branch forking behavior.
- Reuse as much of the current Hermes chat stack as possible.
- Migrate old persisted data without losing messages.

## Non-Goals

- Manual session renaming.
- Session deletion or archiving.
- Cross-user shared sessions.
- Reordering sessions manually.
- Large mobile UX polish beyond a basic drawer.

## Current State

The current page renders a single full-screen `HermesConsole`, which loads one `ChatSessionSnapshot` for the active browser user and passes it into `ForkableCopilotChat`. Persistence currently assumes exactly one chat snapshot per browser user in `chat/session.json`.

That means the existing structure supports branch-level history inside one conversation, but it has no concept of multiple top-level conversations.

## Proposed UX

### Desktop Layout

- Wrap the page in a two-column shell.
- Left column: fixed-width session sidebar.
- Right column: existing chat area.
- Keep the branch switcher inside the right column because it belongs to the selected session, not the session list.

### Mobile Layout

- Hide the sidebar behind a simple toggle button.
- Open it as a drawer over the chat area.
- Keep the first version minimal: open, close, select, create.

### Sidebar Content

- Header row with a `New Session` button.
- Scrollable list of sessions below.
- Each item shows:
  - Title from the first user message, truncated to one line.
  - A lightweight relative or short date indicator from `updatedAt`.
  - Active styling for the selected session.

## Proposed Data Model

Introduce a new persisted root object for the user chat workspace:

```ts
type ChatWorkspaceSession = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  snapshot: ChatSessionSnapshot;
};

type ChatWorkspace = {
  version: 2;
  activeSessionId: string;
  sessions: ChatWorkspaceSession[];
  updatedAt: string;
};
```

### Data Rules

- `activeSessionId` must always point to an existing session.
- `sessions` must never be empty after normalization; insert one default blank session if needed.
- Each session owns a full `ChatSessionSnapshot`, including all branch state.
- Workspace `updatedAt` mirrors the most recent session update.
- Session `title` is derived data, but it is still stored so the sidebar can render without recomputing after every load.

## State Flow

### Load

1. Browser user id resolves as it does today.
2. Client requests `/api/hermes/chat`.
3. Server reads persisted data.
4. If stored data is a legacy `ChatSessionSnapshot`, wrap it into a one-session `ChatWorkspace`.
5. Client stores the workspace and selects `activeSessionId`.

### New Session

1. User clicks `New Session`.
2. Client creates a new session with:
   - fresh id
   - `title: "New Session"`
   - current timestamps
   - `snapshot: createDefaultChatSessionSnapshot()`
3. Client inserts it into the workspace, marks it active, and persists the workspace.

### Message Changes

1. `ForkableCopilotChat` emits snapshot changes for the active session only.
2. The container replaces that session's `snapshot`.
3. The container recalculates:
   - session `title`
   - session `updatedAt`
   - workspace `updatedAt`
4. The updated workspace is saved through the existing debounced persistence flow.

### Session Switch

1. User selects a session from the sidebar.
2. Client updates `activeSessionId`.
3. Right chat panel rebinds to the chosen session snapshot.
4. No other session data is mutated.

## Title Derivation

Session title resolution:

1. Read the branch with `MAIN_BRANCH_ID` first and find its first user message.
2. If the main branch is missing unexpectedly, fall back to the earliest available branch and use its first user message.
3. Extract the first non-empty text content available from that message.
4. Trim whitespace and collapse it into a single-line label.
5. If empty or unavailable, use `New Session`.

If the first user message is edited later, recompute the title and persist it. This keeps the sidebar aligned with the user's edited conversation entry point.

## Component Boundaries

### `HermesConsole`

- Keep browser user bootstrap, frontend notice handling, and CopilotKit wrapper responsibilities.
- Delegate multi-session UI and workspace state to a new focused chat-shell component.

### New Session Shell Component

Responsibilities:

- manage the loaded `ChatWorkspace`
- derive the active session
- handle create/select/update actions
- render responsive layout

### New Session List Component

Responsibilities:

- render session items
- render the `New Session` action
- show disabled states
- emit `onSelectSession` and `onCreateSession`

### Existing Chat Component

- Continue to render the active session chat only.
- Receive the active session snapshot instead of the old single global snapshot.

This keeps file responsibilities narrow and aligns with the repo preference to avoid oversized files.

## Persistence and API Changes

### Server Store

- Update the current store reader/writer to normalize `ChatWorkspace`.
- Keep the same file path: `chat/session.json`.
- Persist the new root shape with `version: 2`.

### Migration Strategy

If the file contains a legacy `ChatSessionSnapshot`:

- create one session from it
- title it from that snapshot's first user message or `New Session`
- set `activeSessionId` to the created session id
- stamp missing timestamps with the best available fallback

This migration happens in normalization, so the client receives only the new shape.

### API

- `GET /api/hermes/chat` returns `{ workspace }`
- `PUT /api/hermes/chat` accepts `{ workspace }`
- The client hook becomes workspace-based rather than snapshot-based

Keeping the endpoint stable limits routing churn and keeps the change local to the chat stack.

## Error Handling

- If loading fails, fall back to a default workspace with one blank session and show the existing frontend notice.
- If saving fails, keep the local in-memory workspace intact and show the notice.
- If `activeSessionId` becomes invalid after normalization, fall back to the most recently updated session.
- If no valid sessions remain, recreate one blank session.
- While a response is streaming, disable `New Session` and session selection to avoid writing updates into the wrong active session.

## Testing Scope

Add tests for new behavior only. Do not add failure tests for the old single-session behavior being replaced.

### Unit Tests

- workspace normalization from valid `version: 2` data
- migration from legacy single `ChatSessionSnapshot`
- default workspace creation when storage is empty or malformed
- title derivation from the first user message
- title fallback to `New Session`
- updated session ordering by `updatedAt`

### Integration-Level Component Tests

- `New Session` creates a blank active session
- selecting a session swaps the rendered active snapshot
- editing the first user message updates the sidebar title
- disabled state applies while the active chat is running

### API/Store Tests

- `GET /api/hermes/chat` returns normalized workspace payload
- `PUT /api/hermes/chat` writes workspace payload and timestamps
- attachment hydration and snapshot persistence still work inside each session snapshot

## Implementation Notes

- Prefer adding a new workspace-focused module instead of bloating the current single-snapshot utility file.
- Keep UI pieces split so no single component has both all persistence logic and all layout logic.
- The `chat/session.json` content changes shape, so tests must cover backward compatibility before implementation is considered complete.
- `.superpowers/` should be ignored locally if the visual brainstorming helper is used again, but that is outside this feature scope.

## Open Items Deferred Intentionally

- whether the sidebar date uses relative or absolute formatting
- whether to expose a per-session overflow menu later
- whether empty sessions should be auto-pruned

These do not block the current feature and should not expand scope now.
