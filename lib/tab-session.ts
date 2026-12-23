import { SignJWT, jwtVerify } from 'jose'

/**
 * Per-tab sessions.
 *
 * A cookie is per-origin, not per-tab, so two tabs on the same domain cannot hold
 * two identities: signing into B overwrites A. sessionStorage *is* per-tab, so each
 * tab keeps its own token there and sends it on every API request. The cookie is
 * then only a bootstrap - whoever logged in last - while each tab stays on whatever
 * account it bootstrapped as.
 *
 * The trade this makes: the cookie is httpOnly and a sessionStorage token is not,
 * so a cross-site-scripting bug could read it where it could not read the cookie.
 * That is the price of multi-account tabs; it is not free.
 */

const HEADER = 'x-ap-tab-session'
export const TAB_SESSION_HEADER = HEADER

const secret = () => {
  const s = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET
  if (!s) throw new Error('AUTH_SECRET is not set')
  return new TextEncoder().encode(s)
}

/** Mint a token identifying one user, for one tab. */
export async function mintTabToken(userId: string, email: string): Promise<string> {
  return new SignJWT({ email })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt()
    .setIssuer('architect-pay/tab')
    .setExpirationTime('30d')
    .sign(secret())
}

/** Verify a tab token. Returns null for anything we did not sign, or that expired. */
export async function verifyTabToken(token: string): Promise<{ userId: string; email?: string } | null> {
  try {
    const { payload } = await jwtVerify(token, secret(), { issuer: 'architect-pay/tab' })
    if (!payload.sub) return null
    return { userId: payload.sub, email: typeof payload.email === 'string' ? payload.email : undefined }
  } catch {
    return null
  }
}
