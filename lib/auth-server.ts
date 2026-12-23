import { auth } from '@/auth'
import { db } from '@/lib/db'

/**
 * Identify the caller from the session cookie.
 *
 * A per-tab token was tried here so that two tabs could hold two accounts. It was
 * removed: the UI takes its identity from the cookie (useSession) while this took
 * it from the token, so the sidebar could show one account while the server acted
 * as another - and on a payments app that means sending money from an account the
 * user is not looking at. Reinstating it requires the client and the server to read
 * the same source, not two.
 */
export async function getUserFromRequest() {
  const session = await auth()
  if (!session?.user) return null
  const id    = session.user.id
  const email = session.user.email
  if (id)    return db.user.findUnique({ where: { id } })
  if (email) return db.user.findUnique({ where: { email } })
  return null
}
