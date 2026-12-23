import { headers } from 'next/headers'
import { auth } from '@/auth'
import { db } from '@/lib/db'
import { TAB_SESSION_HEADER, verifyTabToken } from '@/lib/tab-session'

/**
 * Identify the caller.
 *
 * The per-tab token wins over the cookie. A cookie is shared by every tab on the
 * origin, so it only ever names whoever signed in last; the token is held in one
 * tab's sessionStorage and names that tab's account. Falling back to the cookie
 * keeps anything that does not send the header - a fresh load, a server call -
 * working exactly as before.
 */
export async function getUserFromRequest() {
  const tab = await userFromTabHeader()

  // A tab that presents a token must be judged on that token alone. Falling back to
  // the cookie when it fails would silently serve whoever signed in last - so a tab
  // the user believes is account A could send money from account B. If the token is
  // bad or expired, the answer is "signed out", not "someone else".
  if (tab.present) return tab.user

  const session = await auth()
  if (!session?.user) return null
  const id    = session.user.id
  const email = session.user.email
  if (id)    return db.user.findUnique({ where: { id } })
  if (email) return db.user.findUnique({ where: { email } })
  return null
}

/**
 * `present` says whether this request claimed a tab identity at all - which is a
 * different question from whether that claim was good. Only a request with no claim
 * may fall back to the cookie.
 */
async function userFromTabHeader(): Promise<{ present: boolean; user: Awaited<ReturnType<typeof db.user.findUnique>> }> {
  try {
    const token = (await headers()).get(TAB_SESSION_HEADER)
    if (!token) return { present: false, user: null }
    const claim = await verifyTabToken(token)
    if (!claim) return { present: true, user: null }
    return { present: true, user: await db.user.findUnique({ where: { id: claim.userId } }) }
  } catch {
    // headers() is unavailable outside a request scope; let the cookie decide.
    return { present: false, user: null }
  }
}
