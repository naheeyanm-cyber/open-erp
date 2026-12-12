const $ = (id) => document.getElementById(id)
const views = ['setup', 'login', 'consent', 'track']
let status = null

function show(view) {
  for (const v of views) $(`v-${v}`).hidden = v !== view
}

function fmt(seconds) {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

async function call(channel, arg, button) {
  $('err').textContent = ''
  if (button) button.disabled = true
  try {
    const res = await window.agent.call(channel, arg)
    if (!res.ok) throw new Error(res.error)
    return res.data
  } catch (err) {
    $('err').textContent = err.message
    throw err
  } finally {
    if (button) button.disabled = false
    await refresh()
  }
}

async function refresh() {
  const res = await window.agent.call('status')
  if (!res.ok) return
  status = res.data
  if (!status.configured) return show('setup')
  if (!status.signedIn) {
    $('login-host').textContent = status.erpUrl
    return show('login')
  }
  if (!status.consented) return show('consent')
  show('track')

  $('dot').className = `dot ${status.tracking && !status.paused ? 'on' : ''}`
  $('state').textContent = status.tracking ? (status.paused ? 'Paused (screen locked)' : 'Tracking') : 'Not tracking'
  const elapsed = status.startedAt && status.tracking ? (Date.now() - new Date(status.startedAt).getTime()) / 1000 : 0
  $('timer').textContent = fmt(elapsed)
  $('active').textContent = status.tracking ? fmt(status.activeSeconds) : '—'
  $('idle').textContent = status.tracking ? fmt(status.idleSeconds) : '—'
  $('shots').textContent = status.screenshotMinutes == null ? '—' : status.screenshotMinutes ? `about every ${status.screenshotMinutes} min` : 'off'
  $('last').textContent = status.lastShotAt ? new Date(status.lastShotAt).toLocaleTimeString() : '—'
  $('b-toggle').textContent = status.tracking ? 'Stop & clock out' : 'Start tracking'
  $('b-toggle').className = status.tracking ? 'stop' : ''
  $('track-err').textContent = status.error ?? ''
  $('who').textContent = `${status.name ?? ''} · ${status.email ?? ''}`
}

$('b-setup').onclick = (e) => call('setup', $('erp').value, e.target)
$('b-login').onclick = (e) => call('login', { email: $('email').value, password: $('password').value }, e.target).then(() => ($('password').value = ''))
$('password').onkeydown = (e) => e.key === 'Enter' && $('b-login').click()
$('b-consent').onclick = (e) => call('consent', null, e.target)
$('b-toggle').onclick = (e) => call(status?.tracking ? 'stop' : 'start', null, e.target)
$('l-open').onclick = () => call('openErp')
$('l-logout').onclick = () => call('logout')
$('l-change').onclick = () => call('reset')

refresh()
setInterval(refresh, 1000)
