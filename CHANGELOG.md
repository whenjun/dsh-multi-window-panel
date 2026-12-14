# Changelog

## 0.1.0 — 2026-12-14

First release.

- Sidebar entry beside the shipped panels, opening a **Windows** page in the main column.
- That page lists the windows this Host opened — bring one forward, close it — above the
  conversations that can be opened in one.
- `Open this conversation in a new window` in a conversation's context menu.
- Each window is a separate Electron process showing the full Web UI: own profile, own
  scroll position, staggered so several do not stack.
- The window holds the conversation it was opened for through the app's own start-up
  navigation, then drops the anchor: from then on its title, and its row on the page,
  follow whichever conversation it shows.
- The window runtime is derived from the Electron payload beside the running app, so the
  package ships no binary and needs no build step.
- `GET /api/multi-window-panel/diag` reports runtime state and the last open attempt, so a
  window that will not open can be diagnosed from a terminal.
