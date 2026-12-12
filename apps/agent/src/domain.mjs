// Website detection.
// macOS: get-windows returns the real tab URL for Safari, Chrome, Edge, Brave, Opera, Vivaldi.
// Windows/Linux: no URL is exposed, so we fall back to finding a domain in the browser window
// title and otherwise record the page title under the browser's name.

const BROWSERS = /chrome|chromium|firefox|edge|msedge|safari|brave|opera|vivaldi|arc|zen/i
const DOMAIN_IN_TEXT = /\b((?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|app|ai|co|gov|edu|me|info|biz|so|xyz|[a-z]{2}))\b/i

export function domainOf(url, title, appName) {
  if (url) {
    try {
      return new URL(url).hostname.replace(/^www\./, '')
    } catch {
      // fall through
    }
  }
  if (!title || !appName || !BROWSERS.test(appName)) return null
  const m = title.match(DOMAIN_IN_TEXT)
  return m ? m[1].toLowerCase().replace(/^www\./, '') : null
}
