// Node half of dsh-multi-window-panel.
//
// It owns one thing: native windows that show this Host's own Web UI, one
// conversation per window. Three exact routes answer the Client half:
//
//   GET /api/multi-window-panel/open?session=<id>&title=<text>
//   GET /api/multi-window-panel/windows
//   GET /api/multi-window-panel/close?session=<id>
//
// A new window is a separate Electron process loading the same page. It cannot
// inherit this browser's cookies, so the opening request's own `dsh-auth-*`
// cookies are handed over through a short-lived seed file that the window reads
// once and deletes; after that the window authenticates like any other browser.
//
// The Electron payload is not shipped: this Host already runs as
// `ELECTRON_RUN_AS_NODE=1 <app executable>`, so `dirname(process.execPath)`
// holds a complete payload. The first window hard-links it into a temporary
// runtime directory (a copy only when linking is refused) and writes the window
// shell into it; later windows reuse that runtime.
import { spawn } from 'node:child_process'
import {
  copyFileSync, cpSync, linkSync, lstatSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Loader row name. */
export const name = 'multi-window-panel'

/** The Web server carries every route and answers `getOrigin()`. */
export const inject = ['webServer']

const here = dirname(fileURLToPath(import.meta.url))

/** One runtime shared by every window on this machine. */
const RUNTIME_DIR = join(tmpdir(), 'dsh-multi-window-panel-runtime')

/** Per-window Chromium profiles and the cookie hand-off files. */
const STATE_DIR = join(tmpdir(), 'dsh-multi-window-panel')

const OPEN_PATH = '/api/multi-window-panel/open'
const WINDOWS_PATH = '/api/multi-window-panel/windows'
const CLOSE_PATH = '/api/multi-window-panel/close'
const FOCUS_PATH = '/api/multi-window-panel/focus'
const CURRENT_PATH = '/api/multi-window-panel/current'
const DIAG_PATH = '/api/multi-window-panel/diag'
const REPORT_PATH = '/api/multi-window-panel/report'

/**
 * The last answer {@link OPEN_PATH} gave, so a failed gesture can be explained
 * from outside the page: the browser console is not reachable from a terminal.
 */
let lastOpen = null

/** The most recent reports the page sent, so a browser-only symptom is readable. */
const clientReports = []
const CLIENT_REPORTS_KEPT = 8

/** URL-hash key carrying the Session a window was raised for. */
const ANCHOR_KEY = 'dsh-window-panel'

/** URL-hash key carrying the window's own id, which survives a navigation. */
const WINDOW_KEY_PARAM = 'window'

/** Top-level files a bare Electron process needs beside its executable. */
const PAYLOAD = [
  'chrome_100_percent.pak',
  'chrome_200_percent.pak',
  'd3dcompiler_47.dll',
  'dxcompiler.dll',
  'dxil.dll',
  'ffmpeg.dll',
  'icudtl.dat',
  'resources.pak',
  'snapshot_blob.bin',
  'v8_context_snapshot.bin',
  'vk_swiftshader.dll',
  'vk_swiftshader_icd.json',
  'vulkan-1.dll',
  'version',
]

/** Electron only looks for a CommonJS entry beside the window shell. */
const WINDOW_MANIFEST = '{"name":"dsh-multi-window-panel","version":"0.1.0","private":true,"main":"main.js"}\n'

/**
 * The windows this Host raised, keyed by a stable window id.
 *
 * The key names the window, not the conversation in it: a window may move to
 * another conversation (the reader switches, or starts a new one), and its
 * Chromium profile must stay the one it was born with so a later request for
 * that window still focuses it instead of opening a second one.
 */
const windows = new Map()
let windowSequence = 0

/**
 * Where the window table survives a plugin reload.
 *
 * Recomposition (a plugin update, a settings change) recreates this module and
 * would otherwise forget every window it opened, leaving live windows listed
 * nowhere and closable from nowhere. The file records which Host process owns
 * the rows: a pid can be reused after a restart, so rows from an earlier Host
 * are never adopted.
 */
const WINDOWS_FILE = join(STATE_DIR, 'windows.json')

/** Write the window table, or clear the file when nothing is open. */
function persistWindows() {
  try {
    const rows = []
    for (const [key, entry] of windows) {
      if (!alive(entry.pid)) continue
      rows.push({ key, pid: entry.pid, sessionId: entry.sessionId ?? null, title: entry.title ?? null, startedAt: entry.startedAt })
    }
    mkdirSync(STATE_DIR, { recursive: true })
    writeFileSync(WINDOWS_FILE, JSON.stringify({ hostPid: process.pid, windows: rows }), 'utf8')
  } catch {
    // Losing the record only costs a reload the window list.
  }
}

/** Adopt the table this same Host process wrote before the plugin reloaded. */
function restoreWindows() {
  let parsed
  try {
    parsed = JSON.parse(readFileSync(WINDOWS_FILE, 'utf8'))
  } catch {
    return
  }
  if (parsed === null || typeof parsed !== 'object' || parsed.hostPid !== process.pid) return
  for (const row of Array.isArray(parsed.windows) ? parsed.windows : []) {
    if (typeof row?.key !== 'string' || typeof row?.pid !== 'number') continue
    if (!alive(row.pid)) continue
    windows.set(row.key, {
      pid: row.pid,
      sessionId: typeof row.sessionId === 'string' && row.sessionId !== '' ? row.sessionId : undefined,
      title: typeof row.title === 'string' && row.title !== '' ? row.title : undefined,
      startedAt: typeof row.startedAt === 'number' ? row.startedAt : Date.now(),
    })
    // Keep new windows from reusing an adopted id.
    const serial = Number.parseInt(row.key.replace(/^w/u, ''), 10)
    if (Number.isSafeInteger(serial) && serial > windowSequence) windowSequence = serial
  }
  persistWindows()
}

function exists(path) {
  try {
    lstatSync(path)
    return true
  } catch {
    return false
  }
}

function alive(pid) {
  if (typeof pid !== 'number') return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/**
 * Place one payload file in the runtime, preferring a hard link.
 *
 * A link costs no disk and no copy time, which is what keeps this package
 * binary-free. Windows nevertheless refuses links for some tokens (an editor or
 * anti-virus holding the directory), so a copy keeps the window working.
 * @returns `link`, `copy`, or `reused`.
 */
function placeFile(from, to) {
  if (exists(to)) return 'reused'
  try {
    linkSync(from, to)
    return 'link'
  } catch {
    copyFileSync(from, to)
    return 'copy'
  }
}

/** Place the `locales` directory as a junction, or copy it when refused. */
function placeDirectory(from, to) {
  if (exists(to)) return 'reused'
  try {
    symlinkSync(from, to, 'junction')
    return 'junction'
  } catch {
    cpSync(from, to, { recursive: true })
    return 'copy'
  }
}

/**
 * Materialise the window runtime from the Electron payload beside this Host.
 * @returns the window executable inside {@link RUNTIME_DIR}.
 * @throws with a user-facing message and `hint` when no payload is reachable.
 */
export function ensureRuntime() {
  const executable = join(RUNTIME_DIR, 'dsh-window-panel.exe')

  if (!exists(executable)) {
    const source = dirname(process.execPath)
    // `icudtl.dat` is the cheapest reliable marker of an Electron payload.
    if (!exists(join(source, 'icudtl.dat'))) {
      const error = new Error(`no Electron payload beside ${process.execPath}`)
      error.hint = 'start windows from the DSH desktop app, or point DSH_WINDOW_PANEL_EXE at an Electron executable'
      throw error
    }

    mkdirSync(RUNTIME_DIR, { recursive: true })
    for (const entry of PAYLOAD) {
      const from = join(source, entry)
      // A build may omit an optional payload file; Electron refuses to start
      // without only a few of them.
      if (!exists(from)) continue
      placeFile(from, join(RUNTIME_DIR, entry))
    }
    // A hard link has no canonical name, so the window executable may be called
    // anything.
    placeFile(process.execPath, executable)

    // `locales` only decides Chromium's own labels and file-picker language; a
    // failure here must not cost the window.
    try {
      placeDirectory(join(source, 'locales'), join(RUNTIME_DIR, 'locales'))
    } catch {
      // The window still loads; native labels may fall back to English.
    }
  }

  // The shell is rewritten on every call, not only when the payload is built:
  // a plugin upgrade must reach a runtime that already exists on disk.
  const app = join(RUNTIME_DIR, 'resources', 'app')
  mkdirSync(app, { recursive: true })
  writeFileSync(join(app, 'main.js'), readFileSync(join(here, 'window-main.js')))
  writeFileSync(join(app, 'package.json'), WINDOW_MANIFEST)

  if (!exists(executable)) {
    const error = new Error(`cannot build the window runtime in ${RUNTIME_DIR}`)
    error.hint = 'check that the temporary directory is writable and has room for the Electron payload'
    throw error
  }
  return executable
}

/** `DSH_WINDOW_PANEL_EXE` wins so any Electron build can raise the window. */
export function windowExecutable() {
  const configured = process.env.DSH_WINDOW_PANEL_EXE
  if (configured !== undefined && configured !== '') return configured
  return ensureRuntime()
}

/** One Chromium profile per window, so two windows never share a data dir. */
function windowProfile(key) {
  const safe = String(key).replace(/[^A-Za-z0-9_.-]/gu, '_').slice(0, 64)
  return join(STATE_DIR, 'profile', safe === '' ? 'default' : safe)
}

/**
 * Collect the cookies of the request that asked for a window.
 *
 * The new window starts with an empty cookie jar, and this Host admits a page
 * only with the credential of the shell that opened it: a `dsh-desktop-session`
 * cookie from the desktop app, or a `dsh-auth-*` cookie minted for a browser.
 * Handing the caller's own cookies to the new profile is therefore the one way
 * it can load the authenticated page. A browser sends only the cookies of this
 * very authority, so every one of them belongs to this Host.
 * @param request - the incoming Node request.
 * @returns name/value pairs to seed the window's jar with.
 */
function authCookies(request) {
  const header = request.headers?.cookie
  if (typeof header !== 'string' || header === '') return []
  const cookies = []
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index <= 0) continue
    const cookieName = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (cookieName !== '' && value !== '') cookies.push({ name: cookieName, value })
  }
  return cookies
}

/** Write the hand-off file the window deletes after it seeds its jar. */
function writeSeed(origin, cookies) {
  mkdirSync(join(STATE_DIR, 'seed'), { recursive: true })
  const path = join(STATE_DIR, 'seed', `seed-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(path, JSON.stringify({ origin, cookies }), 'utf8')
  return path
}

function discardSeed(path) {
  try {
    rmSync(path, { force: true })
  } catch {
    // A leftover seed file is harmless: the window consumes it on read.
  }
}

function spawnWindow(executable, url, profile, seedPath, onExit) {
  mkdirSync(profile, { recursive: true })
  // This Host itself runs under ELECTRON_RUN_AS_NODE=1. A child inherits it,
  // starts as Node, and exits without a window, so it is removed here.
  const environment = { ...process.env }
  delete environment.ELECTRON_RUN_AS_NODE
  if (seedPath !== undefined) environment.DSH_WINDOW_PANEL_SEED = seedPath
  else delete environment.DSH_WINDOW_PANEL_SEED
  const child = spawn(executable, [`--user-data-dir=${profile}`, '--no-sandbox', url], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
    env: environment,
  })
  if (typeof onExit === 'function') child.on('exit', onExit)
  child.unref()
  return child.pid
}

function describeWindows() {
  const rows = []
  for (const [key, entry] of windows) {
    if (!alive(entry.pid)) {
      windows.delete(key)
      continue
    }
    rows.push({
      key,
      sessionId: entry.sessionId ?? null,
      title: entry.title ?? null,
      pid: entry.pid,
      startedAt: entry.startedAt,
    })
  }
  rows.sort((left, right) => left.startedAt - right.startedAt)
  return rows
}

/** The live window currently showing one conversation, if any. */
function keyOfSession(sessionId) {
  for (const [key, entry] of windows) {
    if (entry.sessionId === sessionId && alive(entry.pid)) return key
  }
  return undefined
}

function send(response, status, body) {
  const text = JSON.stringify(body)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  response.end(text)
}

function pageOrigin(ctx) {
  const advertised = ctx.get('webApp')?.getAdvertisedUrl?.()
  if (typeof advertised === 'string' && advertised !== '') return advertised
  return ctx.get('webServer').getOrigin()
}

function openWindow(ctx, request, response) {
  const url = new URL(request.url ?? '/', 'http://dsh.invalid')
  const cookies = authCookies(request)
  /** Every answer records what it decided, so `/diag` can explain a failure. */
  const answer = (status, body) => {
    lastOpen = {
      time: Date.now(),
      status,
      body,
      hadCookieHeader: typeof request.headers?.cookie === 'string' && request.headers.cookie !== '',
      cookieNames: cookies.map((cookie) => cookie.name),
    }
    send(response, status, body)
  }

  const sessions = url.searchParams.getAll('session')
  if (sessions.length > 1) return answer(400, { error: 'session must appear at most once' })
  const rawSession = sessions[0]
  const sessionId = typeof rawSession === 'string' && rawSession !== '' ? rawSession : undefined
  const titles = url.searchParams.getAll('title')
  if (titles.length > 1) return answer(400, { error: 'title must appear at most once' })
  const title = typeof titles[0] === 'string' && titles[0] !== '' ? titles[0] : undefined

  let executable
  try {
    executable = windowExecutable()
  } catch (error) {
    return answer(503, {
      error: `the window runtime is unavailable: ${error.message}`,
      hint: error.hint ?? 'see the plugin README',
    })
  }
  if (!exists(executable)) {
    return answer(503, {
      error: `the window executable is missing: ${executable}`,
      hint: 'clear DSH_WINDOW_PANEL_EXE or reinstall the plugin',
    })
  }

  let origin
  try {
    origin = new URL(pageOrigin(ctx))
  } catch (error) {
    return answer(503, { error: `cannot resolve the page address: ${String(error)}` })
  }
  origin.hash = ''
  origin.search = ''

  if (cookies.length === 0) {
    return answer(401, {
      error: 'the request carries no cookie to hand the window',
      hint: 'the page was opened without a session cookie; restart the DSH desktop app and try again',
    })
  }

  // A conversation already on screen gets that window brought forward instead of
  // a second copy of itself.
  const existing = sessionId === undefined ? undefined : keyOfSession(sessionId)
  if (existing !== undefined) {
    const entry = windows.get(existing)
    try {
      // The live window keeps the record: this spawn only forwards focus, so it
      // carries no exit handler that could clear that record. It also needs no
      // cookie hand-off — the live window already signed in — and the process it
      // starts hands its arguments over and quits before reading one.
      spawnWindow(executable, origin.href, windowProfile(existing), undefined)
      return answer(200, { sessionId, key: existing, pid: entry.pid, focused: true, windows: describeWindows() })
    } catch (error) {
      return answer(500, { error: `cannot focus the window: ${String(error)}` })
    }
  }

  const key = `w${++windowSequence}`
  const target = new URL(origin.href)
  const anchor = new URLSearchParams()
  if (sessionId !== undefined) anchor.set(ANCHOR_KEY, sessionId)
  if (title !== undefined) anchor.set('title', title)
  // The window's own id travels with it, so it can report the conversation it
  // moves to later without ever guessing who it is.
  anchor.set(WINDOW_KEY_PARAM, key)
  target.hash = anchor.toString()

  const seed = writeSeed(origin.origin, cookies)
  let started
  try {
    started = spawnWindow(executable, target.href, windowProfile(key), seed, () => {
      // Only clear this attempt: the Session may already own a newer window.
      if (windows.get(key)?.pid === started) windows.delete(key)
    })
  } catch (error) {
    discardSeed(seed)
    return answer(500, { error: `cannot start the window: ${String(error)}` })
  }
  if (typeof started !== 'number') {
    discardSeed(seed)
    return answer(500, { error: 'cannot start the window: no process was created' })
  }
  windows.set(key, { pid: started, sessionId, title, startedAt: Date.now() })
  persistWindows()
  return answer(200, { sessionId: sessionId ?? null, key, pid: started, focused: false, windows: describeWindows() })
}

function listWindows(request, response) {
  return send(response, 200, { windows: describeWindows() })
}

/** Bring one window forward: the sidecar hands its arguments to the live one. */
function focusWindow(ctx, request, response) {
  const url = new URL(request.url ?? '/', 'http://dsh.invalid')
  const key = url.searchParams.get('key') ?? ''
  const entry = windows.get(key)
  if (entry === undefined) return send(response, 200, { focused: false, windows: describeWindows() })
  if (!alive(entry.pid)) {
    windows.delete(key)
    return send(response, 200, { focused: false, windows: describeWindows() })
  }
  let executable
  try {
    executable = windowExecutable()
  } catch (error) {
    return send(response, 503, { error: `the window runtime is unavailable: ${error.message}` })
  }
  try {
    spawnWindow(executable, pageOrigin(ctx), windowProfile(key), undefined)
    return send(response, 200, { focused: true, windows: describeWindows() })
  } catch (error) {
    return send(response, 500, { error: `cannot focus the window: ${String(error)}` })
  }
}

/**
 * Record the conversation a window has moved to.
 *
 * A window is only *opened for* a conversation; inside it the reader may switch
 * or start a new one. The window reports that change so the page lists the
 * window under the conversation it actually shows.
 */
async function updateCurrent(request, response) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > 1024) return send(response, 413, { error: 'body too large' })
    chunks.push(chunk)
  }
  let parsed
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return send(response, 400, { error: 'body must be JSON' })
  }
  const key = typeof parsed.key === 'string' ? parsed.key : ''
  const entry = windows.get(key)
  if (entry === undefined) return send(response, 200, { updated: false, windows: describeWindows() })
  if (typeof parsed.sessionId === 'string' && parsed.sessionId !== '') entry.sessionId = parsed.sessionId
  if (typeof parsed.sessionId === 'string' && parsed.sessionId === '') entry.sessionId = undefined
  if (typeof parsed.title === 'string') entry.title = parsed.title.slice(0, 200)
  persistWindows()
  return send(response, 200, { updated: true, windows: describeWindows() })
}

/**
 * Read-only report used to diagnose a window that will not open.
 *
 * It answers without authentication so a terminal can read it: the browser
 * console holding the failed response is not reachable from here. It exposes no
 * credential — cookie values never leave {@link openWindow} — only the host's
 * own paths and the status of the last open attempt.
 */
function diagnostics(ctx, request, response) {
  let origin
  try {
    origin = pageOrigin(ctx)
  } catch (error) {
    origin = `unavailable: ${String(error)}`
  }
  const executable = join(RUNTIME_DIR, 'dsh-window-panel.exe')
  return send(response, 200, {
    plugin: 'multi-window-panel',
    payloadBeside: dirname(process.execPath),
    payloadLooksElectron: exists(join(dirname(process.execPath), 'icudtl.dat')),
    origin,
    runtime: {
      directory: RUNTIME_DIR,
      executable,
      built: exists(executable),
      override: typeof process.env.DSH_WINDOW_PANEL_EXE === 'string' && process.env.DSH_WINDOW_PANEL_EXE !== '',
    },
    seedDirectory: join(STATE_DIR, 'seed'),
    windows: describeWindows(),
    lastOpen,
    clientReports,
  })
}

/**
 * Record what the page saw when a gesture failed.
 *
 * The page cannot be inspected from a terminal, and the Host only knows the
 * requests that reached it; a rejection by the authentication layer happens
 * before any of its handlers. This route closes that gap: the page posts the
 * status it observed, capped so it stays a diagnostic rather than a channel.
 */
async function report(request, response) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > 2048) {
      return send(response, 413, { error: 'report too large' })
    }
    chunks.push(chunk)
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    clientReports.push({
      time: Date.now(),
      kind: typeof parsed.kind === 'string' ? parsed.kind.slice(0, 32) : 'unknown',
      status: typeof parsed.status === 'number' ? parsed.status : null,
      error: typeof parsed.error === 'string' ? parsed.error.slice(0, 300) : '',
      detail: typeof parsed.detail === 'string' ? parsed.detail.slice(0, 300) : '',
      url: typeof parsed.url === 'string' ? parsed.url.slice(0, 200) : '',
    })
    if (clientReports.length > CLIENT_REPORTS_KEPT) clientReports.splice(0, clientReports.length - CLIENT_REPORTS_KEPT)
  } catch {
    return send(response, 400, { error: 'report must be JSON' })
  }
  return send(response, 200, { recorded: true })
}

function closeWindow(request, response) {
  const url = new URL(request.url ?? '/', 'http://dsh.invalid')
  const requestedKey = url.searchParams.get('key')
  const requestedSession = url.searchParams.get('session')
  const key = typeof requestedKey === 'string' && requestedKey !== ''
    ? requestedKey
    // A request naming only a conversation closes the window showing it.
    : (typeof requestedSession === 'string' && requestedSession !== '' ? keyOfSession(requestedSession) : undefined)
  const entry = key === undefined ? undefined : windows.get(key)
  if (entry === undefined) return send(response, 200, { closed: false, windows: describeWindows() })
  if (!alive(entry.pid)) {
    // The window is already gone; only the record needed clearing.
    windows.delete(key)
    persistWindows()
    return send(response, 200, { closed: false, windows: describeWindows() })
  }
  try {
    process.kill(entry.pid)
  } catch (error) {
    // Keep the record when the process cannot be signalled: the page must not
    // drop a row for a window that is still on screen.
    return send(response, 200, {
      closed: false,
      error: `cannot close the window: ${String(error)}`,
      windows: describeWindows(),
    })
  }
  windows.delete(key)
  persistWindows()
  return send(response, 200, { closed: true, windows: describeWindows() })
}

export function apply(ctx) {
  // A recomposition recreates this module; the windows it opened are still on
  // screen and must keep their rows.
  restoreWindows()
  ctx.effect(
    () => ctx.get('webServer').register({
      kind: 'exact',
      path: DIAG_PATH,
      auth: 'anonymous',
      handler: (request, response) => diagnostics(ctx, request, response),
    }),
    'multi-window-panel: diagnostics route',
  )
  ctx.effect(
    () => ctx.get('webServer').register({
      kind: 'exact',
      path: REPORT_PATH,
      auth: 'anonymous',
      handler: (request, response) => report(request, response),
    }),
    'multi-window-panel: report route',
  )
  ctx.effect(
    () => ctx.get('webServer').register({
      kind: 'exact',
      path: OPEN_PATH,
      auth: 'required',
      handler: (request, response) => openWindow(ctx, request, response),
    }),
    'multi-window-panel: open route',
  )
  ctx.effect(
    () => ctx.get('webServer').register({
      kind: 'exact',
      path: WINDOWS_PATH,
      auth: 'required',
      handler: (request, response) => listWindows(request, response),
    }),
    'multi-window-panel: windows route',
  )
  ctx.effect(
    () => ctx.get('webServer').register({
      kind: 'exact',
      path: CLOSE_PATH,
      auth: 'required',
      handler: (request, response) => closeWindow(request, response),
    }),
    'multi-window-panel: close route',
  )
  ctx.effect(
    () => ctx.get('webServer').register({
      kind: 'exact',
      path: FOCUS_PATH,
      auth: 'required',
      handler: (request, response) => focusWindow(ctx, request, response),
    }),
    'multi-window-panel: focus route',
  )
  ctx.effect(
    () => ctx.get('webServer').register({
      kind: 'exact',
      path: CURRENT_PATH,
      auth: 'required',
      handler: (request, response) => updateCurrent(request, response),
    }),
    'multi-window-panel: current route',
  )
}
