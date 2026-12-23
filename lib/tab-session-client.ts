'use client'

/**
 * Gives each browser tab its own account.
 *
 * The token lives in sessionStorage, which is per-tab and is not shared with other
 * tabs or carried into new ones. Every request to /api then identifies the tab
 * rather than the browser, so signing into B in one tab leaves A signed in beside it.
 *
 * fetch is patched here at module scope, not inside an effect: effects run after
 * render, and components fire their first requests in their own effects, so an
 * effect-based patch would miss whichever ran first.
 */

const KEY    = 'ap.tab.session'
const HEADER = 'x-ap-tab-session'
const BOOTSTRAP = '/api/auth/tab-token'

const read = (): string | null => {
  try { return sessionStorage.getItem(KEY) } catch { return null }
}
const write = (t: string) => { try { sessionStorage.setItem(KEY, t) } catch {} }

/** Forget this tab's account. Called on logout, and before a fresh sign-in. */
export function clearTabSession(): void {
  try { sessionStorage.removeItem(KEY) } catch {}
  ready = null
}

/**
 * Resolves once this tab knows who it is. Requests wait on it, so none can go out
 * under the cookie's identity while the token is still being fetched - that would
 * briefly show one tab another tab's account.
 */
let ready: Promise<void> | null = null

export function bootstrapTabSession(): Promise<void> {
  if (ready) return ready
  ready = (async () => {
    if (read()) return
    try {
      const res = await originalFetch(BOOTSTRAP, { method: 'POST' })
      if (!res.ok) return                       // signed out: the cookie path still applies
      const data = await res.json()
      if (data?.token) write(data.token)
    } catch { /* offline or mid-deploy: fall back to the cookie */ }
  })()
  return ready
}

const originalFetch: typeof fetch =
  typeof window !== 'undefined' ? window.fetch.bind(window) : (undefined as never)

function isOurApi(input: RequestInfo | URL): boolean {
  const url = typeof input === 'string' ? input
            : input instanceof URL      ? input.pathname
            : (input as Request).url
  try {
    const path = url.startsWith('http') ? new URL(url).pathname : url
    return path.startsWith('/api/')
  } catch { return false }
}

if (typeof window !== 'undefined' && !(window as { __apTabPatched?: boolean }).__apTabPatched) {
  ;(window as { __apTabPatched?: boolean }).__apTabPatched = true

  window.fetch = async function patched(input: RequestInfo | URL, init?: RequestInit) {
    if (!isOurApi(input)) return originalFetch(input, init)

    // The bootstrap call must not wait on itself.
    const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : (input as Request).url
    if (!path.includes(BOOTSTRAP)) await bootstrapTabSession()

    const token = read()
    if (!token) return originalFetch(input, init)

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    headers.set(HEADER, token)
    const res = await originalFetch(input, { ...init, headers })

    // The server refuses to fall back to the cookie for a tab whose token has gone
    // stale, so a 401 here means this tab's session is genuinely over. Drop the
    // token and send the user to sign in rather than leaving a tab that silently
    // fails every request.
    if (res.status === 401) {
      clearTabSession()
      if (!location.pathname.startsWith('/login')) location.href = '/login'
    }
    return res
  }

  void bootstrapTabSession()
}
