import { NextRequest, NextResponse } from 'next/server'
import { getUserFromRequest } from '@/lib/auth-server'
import { mintSwitchToken, revokeSwitchToken } from '@/lib/account-switch'

export const dynamic = 'force-dynamic'

/**
 * Mint a switch token for whoever is signed in right now, so this browser can come
 * back to this account later without a password. Called once after a sign-in.
 */
export async function POST() {
  const user = await getUserFromRequest()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  return NextResponse.json({
    token: await mintSwitchToken(user.id),
    account: {
      userId:   user.id,
      email:    user.email,
      name:     user.displayName ?? user.name ?? user.email,
      username: user.username,
      image:    user.image,
    },
  })
}

/** Remove an account from the switcher: the token stops working server-side too. */
export async function DELETE(req: NextRequest) {
  const { token } = await req.json().catch(() => ({ token: '' }))
  if (token) await revokeSwitchToken(token)
  return NextResponse.json({ ok: true })
}
