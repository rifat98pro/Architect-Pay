import { NextRequest, NextResponse } from 'next/server'
import { getUserFromRequest } from '@/lib/auth-server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

/**
 * Top earners. Deliberately returns display name, username and avatar only - never
 * email or wallet address. A leaderboard is a public-facing surface and should not
 * become a second way to map people to the money they hold.
 */
export async function GET(req: NextRequest) {
  const user = await getUserFromRequest()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const limit = Math.min(Math.max(Number(new URL(req.url).searchParams.get('limit') ?? 50), 1), 100)

  const totals = await db.xpEvent.groupBy({
    by:      ['userId'],
    _sum:    { points: true },
    orderBy: { _sum: { points: 'desc' } },
    take:    limit,
  })

  const users = await db.user.findMany({
    where:  { id: { in: totals.map((t) => t.userId) } },
    select: { id: true, displayName: true, name: true, username: true, image: true },
  })
  const byId = new Map(users.map((u) => [u.id, u]))

  const entries = totals.map((t, i) => {
    const u = byId.get(t.userId)
    return {
      rank:     i + 1,
      userId:   t.userId,
      name:     u?.displayName || u?.name || (u?.username ? `@${u.username}` : 'Anonymous'),
      username: u?.username ?? null,
      image:    u?.image ?? null,
      points:   t._sum.points ?? 0,
      isYou:    t.userId === user.id,
    }
  })

  return NextResponse.json({ entries, you: entries.find((e) => e.isYou) ?? null })
}
