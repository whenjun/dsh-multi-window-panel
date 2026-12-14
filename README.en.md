# dsh-multi-window-panel

Put any DSH conversation in its own native window, and manage every open window from one
sidebar panel.

> 中文：[README.md](./README.md)

## What it is

DSH's desktop shell shows one conversation at a time. This plugin adds

- a **sidebar entry** beside the shipped panels, which opens a **Windows** page,
- a **conversation context-menu row**: *Open this conversation in a new window*,
- and on that page: the windows this Host opened (bring forward, close) above the
  conversations that can open one, with *Open current conversation* in the header.

Each window loads the same Web UI — every control present — positioned on one
conversation, in its own process with its own Chromium profile. Closing it leaves the main
window untouched.

## Behaviour worth knowing

- **The conversation is carried once.** A window opened from a conversation holds it
  through the app's start-up navigation (which would otherwise restore a different one),
  then the anchor is dropped from the window's address. After that the window belongs to
  whatever it shows: switch or start a conversation and its title, and its row on the
  page, follow along. Reloading the window reopens what you were reading.
- **A conversation already on screen is brought forward**, not duplicated.
- **Windows are staggered** by a hash of the conversation, so several do not stack.
- **Closing from the page asks once**, then terminates that window — which discards an
  unsent draft in it.

## Install

Requires the **DSH desktop app** (native windows; a plain browser page reports that
windows are unavailable).

```powershell
dsh plugin add dsh-multi-window-panel
```

Or, without npm, link a checkout into the profile and enable the bundle in **Plugins**:

```powershell
New-Item -ItemType Junction -Path "$env:USERPROFILE\.dsh\profiles\desktop\node_modules\dsh-multi-window-panel" -Target <path-to-checkout>
```

restart the app, then enable `dsh-multi-window-panel` in **Plugins**.

## How a window is opened

The opening request hands the caller's own cookies to a freshly spawned Electron process
through a short-lived hand-off file, which that window reads once and deletes. The window
then loads the same page address and signs in like any other client — no token is written
into a URL and no credential is left on disk.

The window runtime is not shipped: the Host already runs as
`ELECTRON_RUN_AS_NODE=1 <app executable>`, so the Electron payload beside it is hard-linked
into a temporary directory on the first window (a copy only where linking is refused) and
reused afterwards.

## Diagnostics

- `GET /api/multi-window-panel/diag` — read-only, unauthenticated: whether the runtime is
  ready, which windows this Host opened, the outcome of the last open attempt and the
  **names** of the cookies it carried (never values), plus what the window reported about
  holding its conversation.
- `POST /api/multi-window-panel/report` — the page writes its own view of a failure here,
  for the case where a request never reached a host handler.

## Limits

- Each open window is a separate renderer; many windows cost memory.
- The page lists the 100 most recently updated conversations and says so when it truncates.
- The Host tracks the windows it started; the table survives a plugin reload, but windows
  from an earlier app run are not adopted, so reopen those.
- `DSH_WINDOW_PANEL_EXE` points the plugin at any other Electron executable.

## License

[MIT](./LICENSE)
