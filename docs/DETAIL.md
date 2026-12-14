# Windows

Two ways to see more than one conversation at once, plus one place to manage
what is open.

## What it adds

- **A sidebar entry.** A window glyph beside the shipped panels opens a
  **Windows** page in the main column.
- **A conversation menu row.** Right-click any conversation in the sidebar and
  choose **Open this conversation in a new window**.
- **A window list.** The page shows every window this Host opened, with
  **Bring forward** and **Close**, above the conversations that can open one.

Each window is a real second window of the same app: the whole interface, the
same sidebar, the same shortcuts, opened on one conversation. It has its own
process and its own Chromium profile, so closing it leaves the main window
untouched and the two keep separate scroll positions and local state.

## How a window is opened

The opening request hands this browser's own authentication cookies to a
separately started Electron process through a one-shot file, which that window
reads once and deletes. The window then loads the same page address as the main
window and signs in with those cookies, so no token is ever written into a URL
or left behind on disk.

The first window materialises a small runtime from the Electron payload that
already ships beside the running DSH application; later windows reuse it. The
package therefore contains no binary and needs no build step.

## Windows and titles

- The window title follows the conversation the window is showing right now:
  a rename lands in the title bar, and so does switching to another
  conversation or starting a new one.
- Several windows are staggered by a hash of the conversation id, clamped on
  screen, so they do not stack on one point.
- Asking for a conversation that already has a window brings that window
  forward instead of opening a second one.
- A window raised for a conversation holds that conversation for its first
  moments, even if the app's own start-up navigation briefly selects another
  one; it stops correcting at the first click or key press in that window, and
  at that point the conversation is dropped from the window's address. From
  then on the window simply belongs to whatever it shows: a reload reopens the
  current conversation instead of dragging it back to the one it was born with,
  and the page lists the window under the conversation it now shows.

## Limits

- Windows are native Electron windows, so this needs the **DSH desktop app**; in
  a plain browser page the page and the menu row say that windows are
  unavailable instead of failing silently.
- Each open window is a separate renderer; many windows cost memory.
- Closing from the page asks once and then terminates that window, which
  discards any unsent draft in it.
- The page lists the 100 most recently updated conversations and says so when it
  truncates.
- A window opened before the Host restarted cannot be reached from the page
  afterwards: the Host only tracks the windows it started in the current
  process, so that window's row disappears while the window stays open. Close it
  from its own window.
