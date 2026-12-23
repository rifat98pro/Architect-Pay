import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { db } from '@/lib/db'
import { mintTabToken } from '@/lib/tab-session'

export const dynamic = 'force-dynamic'

/**
 * Mint this tab's session token from the cookie.
 *
 * Deliberately reads the cookie directly rather than getUserFromRequest: this is
 * the one place that must answer "who just signed in on this browser", not "who is
 * this tab". A tab calls it once, right after it loads or after a login, and then
 * never depends on the cookie again.
 */
export async function POST() {
  const session = await auth()
  const id    = session?.user?.id
  const email = session?.user?.email
  if (!id && !email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const user = id
    ? await db.user.findUnique({ where: { id } })
    : await db.user.findUnique({ where: { email: email! } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  return NextResponse.json({
    token: await mintTabToken(user.id, user.email),
    user:  { id: user.id, email: user.email, name: user.displayName ?? user.name },
  })
}
