'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/context/auth-context'
import { Trophy, Loader2, Sparkles } from 'lucide-react'

interface Entry {
  rank: number; userId: string; name: string
  username: string | null; image: string | null
  points: number; isYou: boolean
}
interface Breakdown { action: string; label: string; points: number; count: number }
interface DailyUse { used: number; cap: number; points: number }
interface Me {
  total: number; rank: number; breakdown: Breakdown[]
  earnedToday: boolean; dailyBonus: number
  rules: Record<string, number>
  daily: Record<string, DailyUse>
}

const DAILY_LABEL: Record<string, string> = {
  PAYMENT_SENT: 'Payments',
  PAYROLL_RUN:  'Payroll runs',
}

export default function LeaderboardPage() {
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()

  const [me, setMe]           = useState<Me | null>(null)
  const [entries, setEntries] = useState<Entry[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!authLoading && !user) router.push('/login')
  }, [authLoading, user, router])

  // Fetching your XP is also what grants the daily login, so this runs on arrival.
  useEffect(() => {
    if (!user?.id) return
    let cancelled = false
    Promise.all([
      fetch('/api/xp/me').then((r) => (r.ok ? r.json() : null)),
      fetch('/api/xp/leaderboard').then((r) => (r.ok ? r.json() : { entries: [] })),
    ])
      .then(([mine, board]) => {
        if (cancelled) return
        setMe(mine)
        setEntries(board.entries ?? [])
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [user?.id])

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-brand-500" />
      </div>
    )
  }

  const medal = (rank: number) =>
    rank === 1 ? '#eab308' : rank === 2 ? '#94a3b8' : rank === 3 ? '#b45309' : null

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--ap-text-1)]">
          <Trophy className="h-6 w-6 text-[#eab308]" />
          Leaderboard
        </h1>
        <p className="mt-0.5 text-sm text-[var(--ap-text-3)]">
          Earn XP by using Architect Pay. Rankings update instantly.
        </p>
      </div>

      {/* Your standing */}
      {me && (
        <div className="rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-card)] p-5">
          {me.earnedToday && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-[#eab308]/30 bg-[#eab308]/10 px-3 py-2 text-sm font-medium text-[#eab308]">
              <Sparkles className="h-4 w-4" />
              +{me.dailyBonus} XP for showing up today
            </div>
          )}

          <div className="flex items-end justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-[var(--ap-text-3)]">Your XP</div>
              <div className="text-3xl font-bold tabular-nums text-[var(--ap-text-1)]">
                {me.total.toLocaleString()}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs font-medium text-[var(--ap-text-3)]">Rank</div>
              <div className="text-3xl font-bold tabular-nums text-brand-400">#{me.rank}</div>
            </div>
          </div>

          {/* Daily caps. Shown as progress so it is obvious why XP stopped, rather
              than looking like the award quietly broke. */}
          {me.daily && Object.keys(me.daily).length > 0 && (
            <div className="mt-4 space-y-2.5 border-t border-[var(--ap-border)] pt-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-[var(--ap-text-3)]">
                Today&apos;s limits
              </div>
              {Object.entries(me.daily).map(([action, d]) => {
                const pct    = Math.min(100, (d.used / d.cap) * 100)
                const maxed  = d.used >= d.cap
                const earned = Math.min(d.used, d.cap) * (me.rules[action] ?? 0)
                return (
                  <div key={action}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="text-[var(--ap-text-2)]">
                        {DAILY_LABEL[action] ?? action}
                        {maxed && (
                          <span className="ml-1.5 font-medium text-[#eab308]">daily max reached</span>
                        )}
                      </span>
                      <span className="tabular-nums text-[var(--ap-text-3)]">
                        {d.used}/{d.cap} &middot; {earned}/{d.points} XP
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--ap-input-bg)]">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${pct}%`, background: maxed ? '#eab308' : '#2aabab' }}
                      />
                    </div>
                  </div>
                )
              })}
              <p className="text-[11px] leading-relaxed text-[var(--ap-text-3)]">
                Past the daily limit everything still works normally — it just stops earning XP until tomorrow.
              </p>
            </div>
          )}

          {me.breakdown.length > 0 && (
            <div className="mt-4 space-y-1.5 border-t border-[var(--ap-border)] pt-4">
              {me.breakdown.map((b) => (
                <div key={b.action} className="flex items-center justify-between text-sm">
                  <span className="text-[var(--ap-text-2)]">
                    {b.label}
                    <span className="ml-1.5 text-xs text-[var(--ap-text-3)]">x{b.count}</span>
                  </span>
                  <span className="font-semibold tabular-nums text-[var(--ap-text-1)]">
                    {b.points.toLocaleString()} XP
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--ap-border)] pt-4 text-xs">
            {Object.entries(me.rules).map(([action, pts]) => (
              <span
                key={action}
                className="rounded-lg border border-[var(--ap-border)] bg-[var(--ap-input-bg)] px-2.5 py-1 text-[var(--ap-text-3)]"
              >
                {action.replace(/_/g, ' ').toLowerCase()}
                <strong className="ml-1 text-[var(--ap-text-1)]">+{pts}</strong>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Rankings */}
      <div className="overflow-hidden rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-card)]">
        {entries.length === 0 ? (
          <p className="p-6 text-center text-sm text-[var(--ap-text-3)]">
            No XP earned yet. Send a payment or run payroll to get on the board.
          </p>
        ) : (
          entries.map((e) => (
            <div
              key={e.userId}
              className="flex items-center gap-3 border-b border-[var(--ap-border)] px-5 py-3 last:border-b-0"
              style={e.isYou ? { background: 'rgba(42,171,171,0.08)' } : undefined}
            >
              <span
                className="w-8 shrink-0 text-sm font-bold tabular-nums"
                style={{ color: medal(e.rank) ?? 'var(--ap-text-3)' }}
              >
                #{e.rank}
              </span>

              {e.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={e.image} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
              ) : (
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-500/15 text-xs font-bold text-brand-400">
                  {e.name.replace('@', '').charAt(0).toUpperCase()}
                </span>
              )}

              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-[var(--ap-text-1)]">
                  {e.name}
                  {e.isYou && <span className="ml-2 text-xs font-medium text-brand-400">you</span>}
                </div>
                {e.username && (
                  <div className="truncate text-xs text-[var(--ap-text-3)]">@{e.username}</div>
                )}
              </div>

              <span className="shrink-0 text-sm font-bold tabular-nums text-[var(--ap-text-1)]">
                {e.points.toLocaleString()}
                <span className="ml-1 text-xs font-normal text-[var(--ap-text-3)]">XP</span>
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
