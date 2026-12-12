export const fmtDate = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'

export const fmtTime = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : '—'

export const fmtDateTime = (d: string | Date | null | undefined) => (d ? `${fmtDate(d)} ${fmtTime(d)}` : '—')

export const fmtDuration = (seconds: number) => {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  return h ? `${h}h ${m}m` : `${m}m`
}

export const fmtMoney = (n: number | string, currency = 'USD') =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(Number(n))

export const fmtBytes = (n: number | null) =>
  n == null ? '' : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`

/** YYYY-MM-DD for "today" in the company time zone. */
export const todayIn = (timeZone: string, d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(d)

/** UTC ISO start/end of a calendar day in the given time zone. */
export function dayBounds(date: string, timeZone: string): [string, string] {
  const [y, m, d] = date.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d))
  const wall = new Date(utc.toLocaleString('en-US', { timeZone }))
  const asUtc = new Date(utc.toLocaleString('en-US', { timeZone: 'UTC' }))
  const start = new Date(utc.getTime() - (wall.getTime() - asUtc.getTime()))
  return [start.toISOString(), new Date(start.getTime() + 864e5).toISOString()]
}

/** Show only the last 4 digits of an account number. */
export const maskAccount = (s: string) => (s.length <= 4 ? s : `•••• ${s.slice(-4)}`)
