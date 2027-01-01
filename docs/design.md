# Relay interface

Relay is a shared API workbench. Keep request editing, environment selection, and collection navigation easy to scan at desktop density.

This direction applies the [frontend-design skill](https://github.com/anthropics/skills/tree/main/skills/frontend-design) to Relay's existing React interface.

## Foundation

| Token | Value | Purpose |
| --- | --- | --- |
| Canvas | `#15171c` | Request workspace |
| Navigation | `#1b1e25` | Collection tree, top bar, status bar |
| Raised surface | `#252932` | Controls and selected navigation |
| Border | `#30353f` | Structural separation |
| Text | `#edeef2` | Primary content |
| Accent | `#a6afff` | Focus, selection, and primary actions |

IBM Plex Sans carries the interface; IBM Plex Mono is reserved for methods, URLs, code, values, and shortcuts. Fonts are bundled locally. Semantic colors identify HTTP methods and response status without relying on color alone.

## Layout and interaction

- Keep workspace and environment context in the top bar, collections in the left tree, and request editing in the main area.
- Give the method, URL, and Send action one continuous toolbar. Keep Save beside the request name and its saved state.
- Use compact spacing for data, with more breathing room around context and primary actions.
- Empty states explain the next action: import existing work or create a request. Never show invented collection data or connection status.
- Dialogs trap keyboard focus, close with Escape, and return focus to their trigger. Request tabs support arrow keys, Home, and End.
- Keep focus outlines visible and respect reduced motion. Below 760px the collection tree becomes a drawer; narrow layouts keep environment controls accessible on a second row.
