import { createHash, randomBytes } from 'node:crypto'
import { db } from '@/lib/db'

/**
 * Multi-account switching.
 *
 * The browser keeps a switch token per account it has signed into. Presenting one
 * signs that account back in WITHOUT a password - so the token is as good as the
 * password and is treated accordingly: 32 random bytes, stored only as a hash, with
 * an expiry and a server-side revoke.
 *
 * Only one account is ever active: switching goes through the normal sign-in flow
 * and sets the ordinary session cookie. That is the whole point - the UI and the
 * server keep reading the same session, so they cannot disagree about who is acting.
 */

const TTL_DAYS = 30

const hash = (token: string) => createHash('sha256').update(token).digest('hex')

/** Mint a token for this user. The plaintext is returned once and never stored. */
export async function mintSwitchToken(userId: string): Promise<string> {
  const token = randomBytes(32).toString('hex')
  await db.switchToken.create({
    data: {
      userId,
      tokenHash: hash(token),
      expiresAt: new Date(Date.now() + TTL_DAYS * 24 * 60 * 60 * 1000),
    },
  })
  return token
}

/**
 * Exchange a token for the account it belongs to, or null.
 *
 * Looks up by hash, so a stolen database gives an attacker nothing usable. Expired
 * rows are deleted rather than merely rejected, to keep the table from growing.
 */
export async function userForSwitchToken(token: string) {
  if (!token || token.length < 32) return null

  const row = await db.switchToken.findUnique({
    where:   { tokenHash: hash(token) },
    include: { user: true },
  })
  if (!row) return null

  if (row.expiresAt < new Date()) {
    await db.switchToken.delete({ where: { id: row.id } }).catch(() => {})
    return null
  }

  await db.switchToken.update({
    where: { id: row.id },
    data:  { lastUsedAt: new Date() },
  }).catch(() => {})

  return row.user
}

/** Revoke one token - used when an account is removed from the switcher. */
export async function revokeSwitchToken(token: string): Promise<void> {
  await db.switchToken.deleteMany({ where: { tokenHash: hash(token) } }).catch(() => {})
}

/** Revoke every token for a user. For a password change or a lost device. */
export async function revokeAllSwitchTokens(userId: string): Promise<void> {
  await db.switchToken.deleteMany({ where: { userId } }).catch(() => {})
}
