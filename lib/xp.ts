import { randomUUID } from 'node:crypto'
import { db } from '@/lib/db'

/**
 * XP is reputation, not currency: it drives a leaderboard and nothing redeemable.
 * That is deliberate - a wrong award is embarrassing rather than costly, and no
 * anti-abuse work gates the launch.
 */
export const XP_RULES = {
  /** Per completed payment, regardless of size: we reward using it, not volume. */
  PAYMENT_SENT: 5,
  /** The behaviour the product exists for. */
  PAYROLL_RUN:  20,
  /** One-off, on first account creation. */
  SIGNUP:       100,
  /** Once per UTC day, for opening the app. */
  DAILY_LOGIN:  5,
} as const

export type XpAction = keyof typeof XP_RULES

export const XP_LABEL: Record<XpAction, string> = {
  PAYMENT_SENT: 'Payment sent',
  PAYROLL_RUN:  'Payroll run',
  SIGNUP:       'Joined Architect Pay',
  DAILY_LOGIN:  'Daily login',
}

/** Earned once per account, ever. */
const ONE_OFF: XpAction[] = ['SIGNUP']
/** Earned once per UTC day. */
const DAILY: XpAction[] = ['DAILY_LOGIN']

/**
 * How many times an action can be awarded in one UTC day. Keeps the leaderboard a
 * measure of consistent use rather than of who can loop a script: beyond the cap
 * the action still works normally, it simply stops paying.
 *
 *   payments  5 x 5 XP = 25 XP/day
 *   payroll   2 x 20 XP = 40 XP/day
 */
export const DAILY_CAP: Partial<Record<XpAction, number>> = {
  PAYMENT_SENT: 5,
  PAYROLL_RUN:  2,
}

const startOfUtcDay = (): Date => new Date(`${utcDay()}T00:00:00.000Z`)

/** How many awards of each capped action the user has taken today. */
export async function getDailyUsage(userId: string): Promise<Record<string, { used: number; cap: number; points: number }>> {
  const rows = await db.xpEvent.groupBy({
    by:     ['action'],
    where:  { userId, createdAt: { gte: startOfUtcDay() }, action: { in: Object.keys(DAILY_CAP) } },
    _count: { _all: true },
  })
  const used = new Map(rows.map((r) => [r.action, r._count._all]))
  const out: Record<string, { used: number; cap: number; points: number }> = {}
  for (const [action, cap] of Object.entries(DAILY_CAP)) {
    out[action] = {
      used:   used.get(action) ?? 0,
      cap:    cap!,
      points: cap! * XP_RULES[action as XpAction],
    }
  }
  return out
}

/** The UTC day, so "today" cannot be shifted by changing device timezone. */
export const utcDay = (d = new Date()): string => d.toISOString().slice(0, 10)

/**
 * Award XP, at most once per (user, action, refId).
 *
 * Idempotent by database constraint rather than by checking first: a payment that
 * is retried, or completed in both the send route and the mint route, must not pay
 * twice. Never throws - XP is decoration, and a failed award must not break the
 * payment that triggered it.
 *
 * Returns true only when a new award was actually written.
 */
export async function awardXp(userId: string, action: XpAction, refId?: string): Promise<boolean> {
  const ref = ONE_OFF.includes(action) ? action
            : DAILY.includes(action)   ? utcDay()
            : (refId ?? action)
  const cap = DAILY_CAP[action]
  const points = XP_RULES[action]

  try {
    if (cap === undefined) {
      await db.xpEvent.create({ data: { userId, action, refId: ref, points } })
      return true
    }

    // Cap and write in ONE statement rather than count-then-insert across two round
    // trips. ON CONFLICT keeps the award idempotent per payment, so a retry - or a
    // payment completing in both the send route and the mint route - still pays once.
    //
    // An interactive transaction with an advisory lock would make the cap exact, but
    // measured against this database it exhausted the connection pool under load and
    // failed 11 of 12 concurrent awards. Two payments landing in the same instant can
    // therefore still both pass, leaving a user one award over. That is the trade:
    // reliable awards and guaranteed idempotency, against a cap that is occasionally
    // generous by one on a leaderboard.
    const inserted = await db.$executeRawUnsafe(
      `INSERT INTO "XpEvent" ("id","userId","action","points","refId","createdAt")
       SELECT $1, $2, $3, $4, $5, NOW()
       WHERE (SELECT COUNT(*) FROM "XpEvent"
              WHERE "userId" = $2 AND "action" = $3 AND "createdAt" >= $6) < $7
       ON CONFLICT ("userId","action","refId") DO NOTHING`,
      randomUUID(), userId, action, points, ref, startOfUtcDay(), cap,
    )
    return inserted === 1
  } catch {
    // Unique violation means it was already earned. Nothing else here is worth
    // failing a user's payment over either.
    return false
  }
}

/** Total XP for one user. */
export async function getUserXp(userId: string): Promise<number> {
  const r = await db.xpEvent.aggregate({ where: { userId }, _sum: { points: true } })
  return r._sum.points ?? 0
}

/** Per-action breakdown for one user, for the "how you earned it" panel. */
export async function getUserXpBreakdown(userId: string) {
  const rows = await db.xpEvent.groupBy({
    by: ['action'],
    where:  { userId },
    _sum:   { points: true },
    _count: { _all: true },
  })
  return rows.map((r) => ({
    action: r.action as XpAction,
    label:  XP_LABEL[r.action as XpAction] ?? r.action,
    points: r._sum.points ?? 0,
    count:  r._count._all,
  })).sort((a, b) => b.points - a.points)
}
