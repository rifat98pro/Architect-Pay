import { NextResponse } from 'next/server'
import { getUserFromRequest } from '@/lib/auth-server'
import { db } from '@/lib/db'
import { awardXp, getUserXp, getUserXpBreakdown, getDailyUsage, XP_RULES, DAILY_CAP } from '@/lib/xp'

export const dynamic = 'force-dynamic'

/**
 * Your XP, and the two awards that are earned simply by being here.
 *
 * SIGNUP is granted here rather than only in /api/auth/signup because a Google
 * sign-in never touches that route - it goes through Auth.js. Awarding on first
 * fetch covers both paths, and the unique constraint keeps it to once per account.
 */
export async function GET() {
  const user = await getUserFromRequest()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  await awardXp(user.id, 'SIGNUP')
  const earnedToday = await awardXp(user.id, 'DAILY_LOGIN')

  const [total, breakdown, daily] = await Promise.all([
    getUserXp(user.id),
    getUserXpBreakdown(user.id),
    getDailyUsage(user.id),
  ])

  // Rank is "how many people are ahead of me, plus one". Ties share the lower rank.
  const ahead = await db.$queryRawUnsafe<{ n: number }[]>(
    `SELECT COUNT(*)::int AS n FROM (
       SELECT "userId", SUM(points) AS pts FROM "XpEvent" GROUP BY "userId"
     ) t WHERE t.pts > $1`,
    total,
  ).catch(() => [{ n: 0 }])

  return NextResponse.json({
    total,
    breakdown,
    rank:        (ahead[0]?.n ?? 0) + 1,
    earnedToday,            // true only if this request granted the daily login
    dailyBonus:  XP_RULES.DAILY_LOGIN,
    rules:       XP_RULES,
    caps:        DAILY_CAP, // awards per UTC day, not XP per day
    daily,                  // { PAYMENT_SENT: { used, cap, points }, ... }
  })
}
