// OpenHR Tracker — Electron main process.
// Runs in the tray, records active/idle time, the foreground app + website, and periodic
// screenshots while the employee has tracking switched on. Everything goes to Supabase
// under the employee's own login, so RLS decides who can see it.
import { app, BrowserWindow, Tray, Menu, ipcMain, powerMonitor, desktopCapturer, screen, safeStorage, nativeImage, Notification, shell, systemPreferences } from 'electron'
import { createClient } from '@supabase/supabase-js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { domainOf } from './domain.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SAMPLE_MS = 5_000
const FLUSH_MS = 60_000
const MAX_BUFFER = 20_000

// get-windows is optional at runtime: if the native helper fails (e.g. Wayland), we still track time.
let activeWindow = async () => undefined
try {
  ;({ activeWindow } = await import('get-windows'))
} catch (err) {
  console.warn('get-windows unavailable; app/website tracking disabled:', err.message)
}

// ---------------------------------------------------------------------------
// Persistence (session tokens encrypted with the OS keychain when available)
// ---------------------------------------------------------------------------
const dataFile = (name) => path.join(app.getPath('userData'), name)
const encrypted = (name) => name.endsWith('.enc') && safeStorage.isEncryptionAvailable()

function readJSON(name, fallback) {
  try {
    const raw = fs.readFileSync(dataFile(name))
    return JSON.parse(encrypted(name) ? safeStorage.decryptString(raw) : raw.toString('utf8'))
  } catch {
    return fallback
  }
}

function writeJSON(name, value) {
  const text = JSON.stringify(value)
  fs.writeFileSync(dataFile(name), encrypted(name) ? safeStorage.encryptString(text) : text)
}

// ---------------------------------------------------------------------------
// Supabase
// ---------------------------------------------------------------------------
let config = null // { erpUrl, supabaseUrl, supabaseAnonKey }
let supabase = null

function makeClient() {
  const store = readJSON('session.enc', {})
  supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storage: {
        getItem: (k) => store[k] ?? null,
        setItem: (k, v) => { store[k] = v; writeJSON('session.enc', store) },
        removeItem: (k) => { delete store[k]; writeJSON('session.enc', store) },
      },
    },
  })
}

async function currentProfile() {
  if (!supabase) return null
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) return null
  const { data } = await supabase.from('profiles').select('id, email, full_name, tracking_consent_at').eq('id', session.user.id).single()
  return data
}

// ---------------------------------------------------------------------------
// Tracker
// ---------------------------------------------------------------------------
const state = {
  tracking: false,
  paused: false, // screen locked / system asleep
  userId: null,
  sessionId: null,
  settings: null,
  startedAt: null,
  activeSeconds: 0,
  idleSeconds: 0,
  intervalActive: 0, // since last screenshot, for activity %
  intervalTotal: 0,
  lastSampleAt: 0,
  lastShotAt: null,
  segment: null,
  buffer: [],
  flushCount: 0,
  timers: {},
  lastError: null,
}

function closeSegment() {
  if (state.segment) {
    const { key, ...row } = state.segment
    state.buffer.push(row)
    if (state.buffer.length > MAX_BUFFER) state.buffer.splice(0, state.buffer.length - MAX_BUFFER)
    state.segment = null
  }
}

async function sample() {
  if (!state.tracking) return
  const now = Date.now()
  const dt = Math.round((now - state.lastSampleAt) / 1000)
  state.lastSampleAt = now
  // A big gap means the machine slept or the process was frozen — don't count it.
  if (dt <= 0 || dt > 60) return closeSegment()

  const s = state.settings
  const idle = state.paused || powerMonitor.getSystemIdleTime() >= s.idle_threshold_seconds
  let appName = null
  let title = null
  let url = null
  if (!idle && s.track_websites) {
    try {
      const w = await activeWindow()
      if (w) {
        appName = w.owner?.name ?? null
        title = w.title ? w.title.slice(0, 500) : null
        url = w.url ?? null
      }
    } catch {
      // Permission not granted (macOS) or unsupported session — keep counting time.
    }
  }
  const domain = domainOf(url, title, appName)

  if (idle) state.idleSeconds += dt
  else {
    state.activeSeconds += dt
    state.intervalActive += dt
  }
  state.intervalTotal += dt

  const key = `${idle}|${appName}|${domain}|${title}`
  if (state.segment?.key === key) {
    state.segment.duration_seconds += dt
  } else {
    closeSegment()
    state.segment = {
      key,
      started_at: new Date(now - dt * 1000).toISOString(),
      duration_seconds: dt,
      app_name: appName,
      window_title: title,
      url: url ? url.slice(0, 2000) : null,
      domain,
      is_idle: idle,
    }
  }
  updateTray()
}

async function flush() {
  if (!state.sessionId) return
  closeSegment()
  try {
    while (state.buffer.length) {
      const batch = state.buffer.slice(0, 500)
      const rows = batch.map((r) => ({ ...r, session_id: state.sessionId, employee_id: state.userId }))
      const { error } = await supabase.from('activity_samples').insert(rows)
      if (error) throw error
      state.buffer.splice(0, batch.length)
    }
    const { error } = await supabase
      .from('work_sessions')
      .update({
        last_heartbeat_at: new Date().toISOString(),
        ended_at: state.tracking ? null : new Date().toISOString(),
        active_seconds: state.activeSeconds,
        idle_seconds: state.idleSeconds,
      })
      .eq('id', state.sessionId)
    if (error) throw error
    state.lastError = null
    // Pick up admin changes (screenshot interval, idle threshold) every ~10 minutes
    if (++state.flushCount % 10 === 0) await loadSettings()
  } catch (err) {
    state.lastError = `Offline — will retry (${err.message})`
  }
}

async function loadSettings() {
  const { data, error } = await supabase.from('settings').select('*').single()
  if (error) throw error
  const changed = state.settings && state.settings.screenshot_interval_minutes !== data.screenshot_interval_minutes
  state.settings = data
  if (changed) scheduleScreenshot()
}

function scheduleScreenshot() {
  clearTimeout(state.timers.shot)
  const minutes = state.settings?.screenshot_interval_minutes ?? 0
  if (!state.tracking || minutes <= 0) return
  // Randomised within the interval so captures can't be anticipated; averages to the configured rate.
  const delay = minutes * 60_000 * (0.5 + Math.random())
  state.timers.shot = setTimeout(async () => {
    await captureScreens().catch((err) => (state.lastError = `Screenshot failed: ${err.message}`))
    scheduleScreenshot()
  }, delay)
}

async function captureScreens() {
  if (!state.tracking || state.paused) return
  if (powerMonitor.getSystemIdleTime() >= state.settings.idle_threshold_seconds) return

  const displays = screen.getAllDisplays()
  const biggest = displays.reduce((a, d) => (d.size.width * d.scaleFactor > a.size.width * a.scaleFactor ? d : a), displays[0])
  const scale = Math.min(1, 1600 / (biggest.size.width * biggest.scaleFactor))
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: {
      width: Math.round(biggest.size.width * biggest.scaleFactor * scale),
      height: Math.round(biggest.size.height * biggest.scaleFactor * scale),
    },
  })

  const activity = state.intervalTotal ? Math.round((100 * state.intervalActive) / state.intervalTotal) : null
  state.intervalActive = 0
  state.intervalTotal = 0
  const at = new Date()
  let uploaded = 0

  for (const [i, src] of sources.entries()) {
    if (src.thumbnail.isEmpty()) continue
    const jpg = src.thumbnail.toJPEG(60)
    const storagePath = `${state.userId}/${at.toISOString().slice(0, 10)}/${at.getTime()}-${i}.jpg`
    const { error: upErr } = await supabase.storage.from('screenshots').upload(storagePath, jpg, { contentType: 'image/jpeg' })
    if (upErr) throw upErr
    const { error } = await supabase.from('screenshots').insert({
      session_id: state.sessionId,
      employee_id: state.userId,
      captured_at: at.toISOString(),
      storage_path: storagePath,
      activity_percent: activity,
    })
    if (error) throw error
    uploaded++
  }
  if (uploaded) {
    state.lastShotAt = at.toISOString()
    // Transparency: always tell the employee when a capture happens.
    new Notification({ title: 'Screenshot captured', body: 'OpenHR Tracker took a screenshot for your timesheet.', silent: true }).show()
  }
}

async function startTracking() {
  const profile = await currentProfile()
  if (!profile) throw new Error('Please sign in first')
  if (!profile.tracking_consent_at) throw new Error('Please accept the monitoring notice first')
  if (state.tracking) return

  if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
    state.lastError = 'Grant Screen Recording (and Accessibility) in System Settings → Privacy & Security for screenshots and website tracking.'
  }

  state.userId = profile.id
  await loadSettings()
  const { error: clockErr } = await supabase.rpc('clock_in', { p_source: 'agent' })
  if (clockErr) throw clockErr
  const { data, error } = await supabase
    .from('work_sessions')
    .insert({ employee_id: profile.id, device_name: os.hostname(), os: `${process.platform} ${os.release()}`, agent_version: app.getVersion() })
    .select('id')
    .single()
  if (error) throw error

  Object.assign(state, {
    tracking: true,
    paused: false,
    sessionId: data.id,
    startedAt: new Date().toISOString(),
    activeSeconds: 0,
    idleSeconds: 0,
    intervalActive: 0,
    intervalTotal: 0,
    lastSampleAt: Date.now(),
    segment: null,
  })
  state.timers.sample = setInterval(sample, SAMPLE_MS)
  state.timers.flush = setInterval(flush, FLUSH_MS)
  scheduleScreenshot()
  updateTray()
}

async function stopTracking({ clockOut = true } = {}) {
  if (!state.tracking) return
  state.tracking = false
  clearInterval(state.timers.sample)
  clearInterval(state.timers.flush)
  clearTimeout(state.timers.shot)
  await flush()
  if (clockOut) await supabase.rpc('clock_out')
  state.sessionId = null
  updateTray()
}

// ---------------------------------------------------------------------------
// Power events: pause while locked/asleep
// ---------------------------------------------------------------------------
function pause() {
  if (!state.tracking) return
  state.paused = true
  closeSegment()
  flush()
}
function resume() {
  state.paused = false
  state.lastSampleAt = Date.now()
}

// ---------------------------------------------------------------------------
// UI: tray + small window
// ---------------------------------------------------------------------------
let tray = null
let win = null

/** Draws a filled circle so the app ships without binary icon assets. */
function dotIcon(rgb) {
  const size = 16
  const buf = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5)
      const a = d < 6 ? 255 : d < 7 ? Math.round(255 * (7 - d)) : 0
      const i = (y * size + x) * 4
      buf[i] = rgb[2] // B
      buf[i + 1] = rgb[1] // G
      buf[i + 2] = rgb[0] // R
      buf[i + 3] = a
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size })
}
const ICON_ON = () => dotIcon([34, 197, 94])
const ICON_OFF = () => dotIcon([113, 113, 122])

const hms = (s) => `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`

function updateTray() {
  if (!tray) return
  tray.setImage(state.tracking ? ICON_ON() : ICON_OFF())
  tray.setToolTip(state.tracking ? `OpenHR — tracking (${hms(state.activeSeconds)} active)` : 'OpenHR — not tracking')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: state.tracking ? `Tracking · ${hms(state.activeSeconds)}` : 'Not tracking', enabled: false },
      state.tracking
        ? { label: 'Stop & clock out', click: () => stopTracking() }
        : { label: 'Start tracking', click: () => startTracking().catch(showWindow) },
      { label: 'Open window', click: showWindow },
      { label: 'Open OpenHR in browser', enabled: !!config, click: () => shell.openExternal(config.erpUrl) },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]),
  )
}

function showWindow() {
  if (win && !win.isDestroyed()) return win.show()
  win = new BrowserWindow({
    width: 380,
    height: 560,
    resizable: false,
    title: 'OpenHR Tracker',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true },
  })
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'))
  win.on('close', (e) => {
    // Keep running in the tray
    if (!app.isQuitting) {
      e.preventDefault()
      win.hide()
    }
  })
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------
const handlers = {
  async status() {
    const profile = await currentProfile().catch(() => null)
    return {
      configured: !!config,
      erpUrl: config?.erpUrl ?? null,
      signedIn: !!profile,
      name: profile?.full_name ?? null,
      email: profile?.email ?? null,
      consented: !!profile?.tracking_consent_at,
      tracking: state.tracking,
      paused: state.paused,
      startedAt: state.startedAt,
      activeSeconds: state.activeSeconds,
      idleSeconds: state.idleSeconds,
      lastShotAt: state.lastShotAt,
      screenshotMinutes: state.settings?.screenshot_interval_minutes ?? null,
      trackWebsites: state.settings?.track_websites ?? null,
      error: state.lastError,
    }
  },
  async setup(erpUrl) {
    const base = String(erpUrl).trim().replace(/\/+$/, '')
    const res = await fetch(`${base}/api/agent-config`)
    if (!res.ok) throw new Error(`Could not reach ${base} (HTTP ${res.status})`)
    const { supabaseUrl, supabaseAnonKey } = await res.json()
    if (!supabaseUrl || !supabaseAnonKey) throw new Error('That server is not configured yet')
    config = { erpUrl: base, supabaseUrl, supabaseAnonKey }
    writeJSON('config.json', config)
    makeClient()
  },
  async login({ email, password }) {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error
    app.setLoginItemSettings({ openAtLogin: true })
  },
  async consent() {
    const profile = await currentProfile()
    const { error } = await supabase.from('profiles').update({ tracking_consent_at: new Date().toISOString() }).eq('id', profile.id)
    if (error) throw error
  },
  start: () => startTracking(),
  stop: () => stopTracking(),
  async logout() {
    await stopTracking()
    await supabase.auth.signOut()
  },
  async reset() {
    await handlers.logout().catch(() => {})
    config = null
    supabase = null
    fs.rmSync(dataFile('config.json'), { force: true })
    fs.rmSync(dataFile('session.enc'), { force: true })
  },
  openErp: () => config && shell.openExternal(config.erpUrl),
}

for (const [channel, fn] of Object.entries(handlers)) {
  ipcMain.handle(channel, async (_e, arg) => {
    try {
      return { ok: true, data: await fn(arg) }
    } catch (err) {
      return { ok: false, error: err.message ?? String(err) }
    }
  })
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------
if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', showWindow)

app.whenReady().then(() => {
  config = readJSON('config.json', null)
  if (config) makeClient()

  if (process.platform === 'darwin') app.dock?.hide()
  tray = new Tray(ICON_OFF())
  tray.on('click', showWindow)
  updateTray()
  showWindow()

  powerMonitor.on('suspend', pause)
  powerMonitor.on('lock-screen', pause)
  powerMonitor.on('resume', resume)
  powerMonitor.on('unlock-screen', resume)
  powerMonitor.on('shutdown', () => stopTracking())
})

app.on('window-all-closed', () => {
  // Stay alive in the tray
})

app.on('before-quit', (e) => {
  app.isQuitting = true
  if (state.tracking) {
    e.preventDefault()
    stopTracking().finally(() => app.quit())
  }
})
