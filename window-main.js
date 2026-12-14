// Window shell for dsh-multi-window-panel.
//
// A minimal Electron main process that puts this Host's own page into a native
// window. Nothing inside the page is removed or rewritten: it is the same Web
// UI, opened on one conversation.
//
// Usage:
//   dsh-window-panel.exe --user-data-dir=<profile> "http://127.0.0.1:<port>/#dsh-window-panel=<id>&title=<标题>"
//
// The window starts with an empty cookie jar, so it reads the authentication
// cookies the opening request handed over, installs them into its own profile,
// deletes the hand-off file, and only then loads the page. Window titles come
// from the hash; several windows are staggered by a hash of the conversation
// id, and the frame follows the page's own light/dark theme rather than the
// operating system's.
const fs = require('node:fs')

const WINDOW_WIDTH = 1280
const WINDOW_HEIGHT = 820
const MIN_WIDTH = 520
const MIN_HEIGHT = 600
const STAGGER_STEP = 40
const STAGGER_SLOTS = 6
const DEFAULT_TITLE = 'DSH'
// The app's dark alias background (--dsw-alias-bg-base) and its light one. A
// window paints the dark colour before the page arrives and is corrected by the
// page's real state once it loads.
const DARK_BACKGROUND = '#151517'
const LIGHT_BACKGROUND = '#ffffff'
// Theme adoption can finish after did-finish-load, so a few delayed probes
// follow; boot restore settles the page's own attributes even later.
const THEME_PROBE_DELAYS = [500, 1500, 3000]
const THEME_POLL_INTERVAL_MS = 2000
const THEME_POLL_MAX_TICKS = 5
const THEME_POLL_STABLE_TICKS = 2
const DARK_PROBE = "document.body.hasAttribute('data-ds-dark-theme')"
const ANCHOR_KEY = 'dsh-window-panel'

// ------------------------------------------------------------------ pure helpers

/** First http(s) argument: the command line also carries Electron switches. */
function parseTarget(argv) {
  for (const value of Array.isArray(argv) ? argv : []) {
    if (typeof value !== 'string') continue
    if (!value.startsWith('http://') && !value.startsWith('https://')) continue
    try {
      return new URL(value)
    } catch {
      // Shaped like a URL but unparsable: keep looking.
    }
  }
  return undefined
}

/** The hash carries `#dsh-window-panel=<id>&title=<text>`. */
function anchorParams(target) {
  if (target === undefined || target === null) return new URLSearchParams()
  const hash = target.hash.startsWith('#') ? target.hash.slice(1) : target.hash
  return new URLSearchParams(hash)
}

function anchorValue(target, name) {
  const value = anchorParams(target).get(name)
  if (value === null) return undefined
  const text = value.trim()
  return text === '' ? undefined : text
}

/** The conversation this window was opened for. */
function sessionOf(target) {
  return anchorValue(target, ANCHOR_KEY)
}

/** The conversation title, used as the window title. */
function titleOf(target) {
  return anchorValue(target, 'title')
}

/** FNV-1a: stable across processes, so one conversation keeps one position. */
function hashOf(seed) {
  let hash = 2166136261
  for (const character of String(seed)) {
    hash ^= character.codePointAt(0)
    hash = Math.imul(hash, 16777619) >>> 0
  }
  return hash >>> 0
}

/** Two hash slices give a 6x6 stagger grid instead of one diagonal. */
function offsetFor(seed) {
  const hash = hashOf(seed)
  return {
    x: (hash % STAGGER_SLOTS) * STAGGER_STEP,
    y: (Math.floor(hash / STAGGER_SLOTS) % STAGGER_SLOTS) * STAGGER_STEP,
  }
}

/** Centre in the work area, staggered by the seed, clamped on screen. */
function positionFor(workArea, seed) {
  const offset = offsetFor(seed)
  const baseX = workArea.x + Math.round((workArea.width - WINDOW_WIDTH) / 2) - STAGGER_STEP
  const baseY = workArea.y + Math.round((workArea.height - WINDOW_HEIGHT) / 2) - STAGGER_STEP
  const maxX = workArea.x + Math.max(0, workArea.width - WINDOW_WIDTH)
  const maxY = workArea.y + Math.max(0, workArea.height - WINDOW_HEIGHT)
  return {
    x: Math.round(Math.min(Math.max(baseX + offset.x, workArea.x), maxX)),
    y: Math.round(Math.min(Math.max(baseY + offset.y, workArea.y), maxY)),
  }
}

// ------------------------------------------------------------- cookie hand-off

/**
 * Install the handed-over authentication cookies into this window's profile.
 *
 * The file is deleted as soon as it is read: it carries a live credential and
 * must not outlive the launch that used it.
 * @param cookies - Electron's cookie API of the default session.
 * @param origin - the page origin the cookies belong to.
 */
async function seedCookies(cookies, origin) {
  const path = process.env.DSH_WINDOW_PANEL_SEED
  if (typeof path !== 'string' || path === '') return
  let payload
  try {
    payload = JSON.parse(fs.readFileSync(path, 'utf8'))
  } catch (error) {
    console.error('dsh-window-panel: cannot read the cookie hand-off', error)
    return
  }
  try {
    fs.rmSync(path, { force: true })
  } catch {
    // Left for the next window to overwrite; it is read, not trusted blindly.
  }
  const base = typeof payload.origin === 'string' && payload.origin !== '' ? payload.origin : origin
  const secure = base.startsWith('https:')
  for (const cookie of Array.isArray(payload.cookies) ? payload.cookies : []) {
    if (typeof cookie?.name !== 'string' || typeof cookie?.value !== 'string') continue
    try {
      await cookies.set({
        url: `${base}/`,
        name: cookie.name,
        value: cookie.value,
        path: '/',
        httpOnly: true,
        secure,
        sameSite: 'lax',
      })
    } catch (error) {
      console.error('dsh-window-panel: cannot seed a cookie', cookie.name, error)
    }
  }
}

// ------------------------------------------------------------------------- menu

const MENU_TEMPLATE = [
  {
    label: '文件',
    submenu: [
      { label: '关闭窗口', role: 'close' },
      { type: 'separator' },
      { label: '退出', role: 'quit' },
    ],
  },
  {
    label: '编辑',
    submenu: [
      { label: '撤销', role: 'undo' },
      { label: '重做', role: 'redo' },
      { type: 'separator' },
      { label: '剪切', role: 'cut' },
      { label: '复制', role: 'copy' },
      { label: '粘贴', role: 'paste' },
      { label: '全选', role: 'selectAll' },
    ],
  },
  {
    label: '视图',
    submenu: [
      { label: '重新加载', role: 'reload' },
      { label: '强制重新加载', role: 'forceReload' },
      { label: '开发者工具', role: 'toggleDevTools' },
      { type: 'separator' },
      { label: '实际大小', role: 'resetZoom' },
      { label: '放大', role: 'zoomIn' },
      { label: '缩小', role: 'zoomOut' },
      { type: 'separator' },
      { label: '全屏', role: 'togglefullscreen' },
    ],
  },
  {
    label: '窗口',
    submenu: [
      { label: '最小化', role: 'minimize' },
      { label: '关闭', role: 'close' },
    ],
  },
]

// ----------------------------------------------------------------------- theme

async function readPageDark(window) {
  try {
    const dark = await window.webContents.executeJavaScript(DARK_PROBE, true)
    return dark === true
  } catch {
    // The page is not ready, or is navigating: this probe does not count.
    return undefined
  }
}

function applyPageTheme(window, nativeTheme, dark) {
  if (window.isDestroyed()) return
  // `nativeTheme.themeSource` decides the Windows title bar and menu bar; it is
  // set from the page rather than the OS, which the app may override.
  nativeTheme.themeSource = dark ? 'dark' : 'light'
  window.setBackgroundColor(dark ? DARK_BACKGROUND : LIGHT_BACKGROUND)
}

/** Follow the page's theme with bounded probes, then a short settling poll. */
function watchPageTheme(window, nativeTheme) {
  const timers = []
  let poller
  let lastDark

  const probe = async () => {
    if (window.isDestroyed()) return undefined
    const dark = await readPageDark(window)
    if (dark === undefined) return undefined
    if (dark !== lastDark) {
      lastDark = dark
      applyPageTheme(window, nativeTheme, dark)
    }
    return dark
  }

  const stopPolling = () => {
    if (poller === undefined) return
    clearInterval(poller)
    poller = undefined
  }

  const startPolling = () => {
    if (poller !== undefined || window.isDestroyed()) return
    let last = lastDark
    let stable = 0
    let ticks = 0
    poller = setInterval(async () => {
      ticks += 1
      const dark = await probe()
      if (dark !== undefined && dark === last) {
        stable += 1
        if (stable >= THEME_POLL_STABLE_TICKS) stopPolling()
      } else if (dark !== undefined) {
        last = dark
        stable = 0
      }
      if (ticks >= THEME_POLL_MAX_TICKS) stopPolling()
    }, THEME_POLL_INTERVAL_MS)
  }

  window.webContents.on('did-finish-load', () => {
    lastDark = undefined
    stopPolling()
    for (const timer of timers) clearTimeout(timer)
    timers.length = 0
    probe()
    for (const delay of THEME_PROBE_DELAYS) timers.push(setTimeout(probe, delay))
    startPolling()
  })

  return () => {
    for (const timer of timers) clearTimeout(timer)
    timers.length = 0
    stopPolling()
  }
}

// ------------------------------------------------------------------------ main

function start() {
  const { app, BrowserWindow, Menu, nativeTheme, screen, session, shell } = require('electron')

  // A distinct application name keeps this process out of the main app's own
  // single-instance bookkeeping.
  app.setName('DSH Window Panel')

  // The single-instance lock is per `--user-data-dir`, and every conversation
  // owns its own profile: distinct conversations each get a window, while a
  // second request for a live one hands its arguments to that window and exits.
  if (!app.requestSingleInstanceLock()) {
    app.quit()
    return
  }

  let currentWindow
  let focusWhenReady = false

  app.on('second-instance', () => {
    // The request can arrive before the window exists.
    if (currentWindow === undefined || currentWindow.isDestroyed()) {
      focusWhenReady = true
      return
    }
    if (currentWindow.isMinimized()) currentWindow.restore()
    if (!currentWindow.isVisible()) currentWindow.show()
    currentWindow.focus()
  })

  const target = parseTarget(process.argv.slice(1))
  if (target === undefined) {
    console.error('dsh-window-panel: no http(s) URL given')
    app.whenReady().then(() => app.quit())
    return
  }

  function createWindow(url) {
    const customTitle = titleOf(url)
    // Prefer the conversation id as the stagger seed: one conversation keeps one
    // position, different ones differ.
    const seed = sessionOf(url) || `pid:${process.pid}`

    const window = new BrowserWindow({
      width: WINDOW_WIDTH,
      height: WINDOW_HEIGHT,
      minWidth: MIN_WIDTH,
      minHeight: MIN_HEIGHT,
      show: false,
      title: customTitle || DEFAULT_TITLE,
      backgroundColor: DARK_BACKGROUND,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
      },
    })

    const point = positionFor(screen.getPrimaryDisplay().workArea, seed)
    window.setPosition(point.x, point.y)

    currentWindow = window
    window.on('closed', () => {
      if (currentWindow === window) currentWindow = undefined
    })

    // The hash title only names the window while it loads. It is not enforced
    // against later page titles: the page's client half renames the window from
    // the conversation's current title, so a rename reaches the title bar
    // instead of freezing the name the window was opened with.
    if (customTitle !== undefined) window.setTitle(customTitle)

    const stopWatchingTheme = watchPageTheme(window, nativeTheme)
    window.on('closed', stopWatchingTheme)

    // A real http(s) request for a new window belongs to the system browser.
    window.webContents.setWindowOpenHandler(({ url: requested }) => {
      try {
        if (['http:', 'https:'].includes(new URL(requested).protocol)) shell.openExternal(requested)
      } catch {
        // A malformed request is simply dropped.
      }
      return { action: 'deny' }
    })

    try {
      Menu.setApplicationMenu(Menu.buildFromTemplate(MENU_TEMPLATE))
    } catch (error) {
      // A missing menu must not cost the window.
      console.error('dsh-window-panel: cannot build the menu', error)
    }

    window.once('ready-to-show', () => {
      window.show()
      if (focusWhenReady) {
        focusWhenReady = false
        if (!window.isDestroyed()) window.focus()
      }
    })
    window.loadURL(url.href).catch((error) => {
      console.error('dsh-window-panel: cannot load', url.href, error)
    })
  }

  app.whenReady().then(async () => {
    await seedCookies(session.defaultSession.cookies, target.origin)
    createWindow(target)
  })
  app.on('window-all-closed', () => app.quit())
}

module.exports = {
  parseTarget,
  anchorParams,
  sessionOf,
  titleOf,
  hashOf,
  offsetFor,
  positionFor,
}

// Self-test hook: load the pure helpers without Electron.
if (process.env.DSH_WINDOW_PANEL_SELFTEST !== '1') start()
