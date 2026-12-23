'use client'

import { useEffect, useState } from 'react'
import { HUB_CHAIN } from '@/lib/cctp-chains'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/context/auth-context'
import { formatUSDC, truncateAddress } from '@/lib/utils'
import { RefreshCw, ArrowDownCircle, ArrowUpCircle, CreditCard, Rocket, Building2, Users, Banknote, X, Trophy, ChevronRight } from 'lucide-react'
import DepositModal from '@/components/deposit-modal'
import OnrampModal from '@/components/onramp-modal'
import { useTheme } from '@/context/theme-context'
import TokenLogo from '@/components/token-logo'

interface WalletData {
  address:           string
  balance:           string
  eurcBalance:       string
  eurcChainBalances: Record<string, string>
  chainBalances:     Record<string, string>
  inFlightUsdc?:     string
  inFlightEurc?:     string
  balancesStale?:    boolean
}


export default function DashboardPage() {
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()
  const [wallet, setWallet]            = useState<WalletData | null>(null)
  // Reading your XP is also what grants the daily login, so opening the dashboard
  // is the earning action - the user does not have to visit the leaderboard first.
  const [xp, setXp]                    = useState<{ total: number; rank: number; earnedToday: boolean } | null>(null)
  const [loading, setLoading]          = useState(true)
  const [refreshing, setRefreshing]    = useState(false)
  const [depositOpen,   setDepositOpen]   = useState(false)
  const [onrampOpen,    setOnrampOpen]    = useState(false)
  const [mainnetNotice, setMainnetNotice] = useState(false)
  const [welcomeOpen,   setWelcomeOpen]   = useState(false)
  const { theme } = useTheme()

  useEffect(() => {
    try {
      if (!localStorage.getItem('ap_mainnet_welcomed')) {
        setWelcomeOpen(true)
      }
    } catch { /* private browsing */ }
  }, [])

  useEffect(() => {
    if (!authLoading && !user) router.push('/login')
  }, [authLoading, user, router])

  // Opening the app is the trigger for consolidating any deposit that landed on
  // another chain. Fire and forget — it takes a couple of minutes to settle and
  // nothing here waits on it, so the dashboard renders at its normal speed.
  function nudgeSweep(data: WalletData) {
    const offHub =
      Object.entries(data.chainBalances ?? {})
        .filter(([c]) => c !== HUB_CHAIN)
        .reduce((s, [, b]) => s + parseFloat(b || '0'), 0) +
      Object.entries(data.eurcChainBalances ?? {})
        .filter(([c]) => c !== HUB_CHAIN)
        .reduce((s, [, b]) => s + parseFloat(b || '0'), 0)
    // Also nudge when a burn is already in flight. Its funds have left the source
    // chain and not yet reached the hub, so they appear in no chain balance — going
    // only by offHub would stop calling exactly when the mint still has to happen.
    const inFlight = parseFloat(data.inFlightUsdc ?? '0') + parseFloat(data.inFlightEurc ?? '0')
    if (offHub > 0.01 || inFlight > 0) fetch('/api/wallet/sweep', { method: 'POST' }).catch(() => {})
  }

  // When the upstream read fails the route sends zeros, and a zero where money used
  // to be reads as money gone. Keep the last good figures, take only the fresh
  // address, and let the banner say so. Nothing is swept off a reading we distrust.
  function applyWallet(data: WalletData) {
    setWallet((prev) => {
      if (!data.balancesStale || !prev) return data
      return {
        ...data,
        balance:           prev.balance,
        eurcBalance:       prev.eurcBalance,
        chainBalances:     prev.chainBalances,
        eurcChainBalances: prev.eurcChainBalances,
        inFlightUsdc:      prev.inFlightUsdc,
        inFlightEurc:      prev.inFlightEurc,
      }
    })
    if (!data.balancesStale) nudgeSweep(data)
  }

  useEffect(() => {
    if (!user?.id) return
    fetch('/api/wallet/balance')
      .then(async (r) => { const data = await r.json(); if (r.ok) applyWallet(data) })
      .finally(() => setLoading(false))

    fetch('/api/xp/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) setXp({ total: d.total, rank: d.rank, earnedToday: d.earnedToday }) })
      .catch(() => {})
  }, [user?.id])

  async function refresh() {
    setRefreshing(true)
    const r    = await fetch('/api/wallet/balance')
    const data = await r.json()
    if (r.ok) applyWallet(data)
    setRefreshing(false)
  }

  if (loading && !wallet) {
    return (
      <div className="flex h-64 items-center justify-center">
        <RefreshCw className="h-5 w-5 animate-spin text-brand-500" />
      </div>
    )
  }

  const sumOf = (bals: Record<string, string> | undefined) =>
    Object.values(bals ?? {}).reduce((sum, b) => sum + parseFloat(b || '0'), 0)

  // Money mid-sweep has left its source chain and not yet reached the hub, so it is
  // in no chain balance. Add it back, or the total visibly drops for the ~15 minutes
  // an EURC consolidation takes.
  const inFlightUsdc = parseFloat(wallet?.inFlightUsdc ?? '0')
  const inFlightEurc = parseFloat(wallet?.inFlightEurc ?? '0')

  const totalUsdc = (sumOf(wallet?.chainBalances) + inFlightUsdc).toFixed(2)
  const totalEurc = (parseFloat(wallet?.eurcBalance ?? '0') + inFlightEurc).toFixed(2)

  // Deposits are spendable the moment they arrive, but swap and payroll draw on the
  // hub. Naming the amount still in transit is the difference between a balance that
  // looks wrong and one that explains itself — the same reason a bank shows pending
  // alongside available.
  const settlingUsdc = sumOf(wallet?.chainBalances)     - parseFloat(wallet?.chainBalances?.[HUB_CHAIN]     ?? '0') + inFlightUsdc
  const settlingEurc = sumOf(wallet?.eurcChainBalances) - parseFloat(wallet?.eurcChainBalances?.[HUB_CHAIN] ?? '0') + inFlightEurc

  return (
    <div className="max-w-3xl space-y-6">

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Dashboard</h1>
          <p className="mt-0.5 text-sm text-gray-500">Your balance · <span className="text-brand-400 font-medium">Zero gas fees</span></p>
          {wallet?.balancesStale && (
            <p className="mt-1 text-xs font-medium text-amber-400">
              Couldn&apos;t reach the network — showing your last known balance.
            </p>
          )}
        </div>
        <button
          onClick={refresh}
          disabled={refreshing}
          className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition disabled:opacity-50"
          style={{
            borderColor: theme === 'light' ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.1)',
            background:  theme === 'light' ? '#ffffff' : 'rgba(18,32,49,0.6)',
            color:       theme === 'light' ? '#324862' : '#8faab8',
          }}
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Hero balance cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {/* USDC total */}
        <div
          className="relative overflow-hidden rounded-2xl p-5"
          style={theme === 'light' ? {
            background: '#ffffff',
            border:     '1px solid rgba(42,171,171,0.25)',
            boxShadow:  '0 2px 12px rgba(42,171,171,0.08)',
          } : {
            background: 'linear-gradient(135deg, #0b1e47 0%, #091a30 100%)',
            border:     '1px solid rgba(42,171,171,0.2)',
            boxShadow:  '0 0 40px rgba(42,171,171,0.07)',
          }}
        >
          <div className="pointer-events-none absolute -right-6 -top-6 h-32 w-32 rounded-full bg-brand-500/10 blur-2xl" />
          <div className="mb-3 flex items-center gap-2">
            <TokenLogo token="USDC" size={28} />
            <span className="text-sm font-medium" style={{ color: theme === 'light' ? '#45607a' : '#8faab8' }}>Total USDC</span>
          </div>
          <div className="text-3xl font-bold tracking-tight" style={{ color: theme === 'light' ? '#0b1e47' : '#ffffff' }}>
            ${formatUSDC(totalUsdc)}
            <span className="ml-2 text-base font-normal text-brand-400">USDC</span>
          </div>
          <div className="mt-1 text-xs" style={{ color: theme === 'light' ? '#637d96' : '#45607a' }}>
            {settlingUsdc > 0.01 ? `$${settlingUsdc.toFixed(2)} still settling` : 'Available now'}
          </div>
        </div>

        {/* EURC total */}
        <div
          className="relative overflow-hidden rounded-2xl p-5"
          style={theme === 'light' ? {
            background: '#ffffff',
            border:     '1px solid rgba(59,130,246,0.25)',
            boxShadow:  '0 2px 12px rgba(59,130,246,0.08)',
          } : {
            background: 'linear-gradient(135deg, #0b1836 0%, #0c142b 100%)',
            border:     '1px solid rgba(59,130,246,0.2)',
            boxShadow:  '0 0 40px rgba(59,130,246,0.06)',
          }}
        >
          <div className="pointer-events-none absolute -right-6 -top-6 h-32 w-32 rounded-full bg-blue-500/10 blur-2xl" />
          <div className="mb-3 flex items-center gap-2">
            <TokenLogo token="EURC" size={28} />
            <span className="text-sm font-medium" style={{ color: theme === 'light' ? '#45607a' : '#8faab8' }}>Total EURC</span>
          </div>
          <div className="text-3xl font-bold tracking-tight" style={{ color: theme === 'light' ? '#0b1e47' : '#ffffff' }}>
            €{parseFloat(totalEurc).toFixed(2)}
            <span className="ml-2 text-base font-normal text-blue-400">EURC</span>
          </div>
          <div className="mt-1 text-xs" style={{ color: theme === 'light' ? '#637d96' : '#45607a' }}>
            {settlingEurc > 0.01 ? `€${settlingEurc.toFixed(2)} still settling` : 'Available now'}
          </div>
        </div>
      </div>

      {/* Money in and out. These used to be buttons crowded into the header; as a
          section under the balance they read as the things you do with it. */}
      <div>
        <div className="mb-3 flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-widest text-gray-500">Move money</span>
          <div className="h-px flex-1" style={{ background: theme === 'light' ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.06)' }} />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            {
              key:   'card',
              icon:  <CreditCard className="h-5 w-5" />,
              title: 'Deposit Funds',
              body:  'Debit Card · Apple Pay · Google Pay',
              accent: '#2aabab',
              onClick: () => setMainnetNotice(true),
            },
            {
              key:   'deposit',
              icon:  <ArrowDownCircle className="h-5 w-5" />,
              title: 'Deposit',
              body:  'Send USDC or EURC from any supported chain',
              accent: '#60a5fa',
              onClick: () => setDepositOpen(true),
            },
            {
              key:   'withdraw',
              icon:  <ArrowUpCircle className="h-5 w-5" />,
              title: 'Withdraw',
              body:  'Send to an external wallet or exchange',
              accent: '#a78bfa',
              onClick: () => router.push('/withdraw'),
            },
          ].map((action) => (
            <button
              key={action.key}
              onClick={action.onClick}
              className="group flex flex-col items-center gap-3 rounded-2xl border p-4 text-center transition hover:-translate-y-0.5"
              style={{
                background:  theme === 'light' ? '#ffffff' : 'rgba(18,32,49,0.6)',
                borderColor: theme === 'light' ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.07)',
              }}
            >
              <span
                className="inline-flex rounded-xl p-2.5 transition"
                style={{ background: `${action.accent}1a`, color: action.accent }}
              >
                {action.icon}
              </span>
              <span className="text-sm font-semibold" style={{ color: theme === 'light' ? '#0b1e47' : '#ffffff' }}>
                {action.title}
              </span>
              <span className="text-xs leading-relaxed" style={{ color: theme === 'light' ? '#637d96' : '#8faab8' }}>
                {action.body}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* XP campaign. Sits directly under Move Money because it rewards exactly the
          actions above it - the point is to be seen on the way to sending money. */}
      <button
        onClick={() => router.push('/leaderboard')}
        className="group relative w-full overflow-hidden rounded-2xl border p-5 text-left transition hover:-translate-y-0.5"
        style={{
          borderColor: 'rgba(234,179,8,0.35)',
          background: theme === 'light'
            ? 'linear-gradient(110deg, #fffbeb 0%, #ecfeff 60%, #ffffff 100%)'
            : 'linear-gradient(110deg, rgba(234,179,8,0.14) 0%, rgba(42,171,171,0.12) 55%, rgba(18,32,49,0.6) 100%)',
        }}
      >
        <span
          aria-hidden
          className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full blur-2xl transition-opacity group-hover:opacity-100"
          style={{ background: 'rgba(234,179,8,0.25)', opacity: 0.7 }}
        />

        <span className="relative flex items-center gap-4">
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
            style={{ background: 'rgba(234,179,8,0.18)', color: '#eab308' }}
          >
            <Trophy className="h-5 w-5" />
          </span>

          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: '#eab308' }}>
                Live now
              </span>
              <span className="text-sm font-bold" style={{ color: theme === 'light' ? '#0b1e47' : '#ffffff' }}>
                Architect Pay XP Campaign
              </span>
              {xp?.earnedToday && (
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                  style={{ background: 'rgba(234,179,8,0.2)', color: '#eab308' }}
                >
                  +5 XP today
                </span>
              )}
            </span>
            <span className="mt-1 block text-xs leading-relaxed" style={{ color: theme === 'light' ? '#637d96' : '#8faab8' }}>
              {xp
                ? <>You&apos;re ranked <strong style={{ color: '#eab308' }}>#{xp.rank}</strong>. Explore the leaderboard to see how you compare.</>
                : <>Earn XP for payments, payroll and simply opening the app. Explore the leaderboard to see where you rank.</>}
            </span>
          </span>

          {/* The balance is the hook, so it gets the weight - the chevron only hints
              that this goes somewhere. */}
          <span className="flex shrink-0 items-center gap-3">
            {xp && (
              <span className="text-right">
                <span className="block text-xl font-bold leading-none tabular-nums" style={{ color: '#eab308' }}>
                  {xp.total.toLocaleString()}
                </span>
                <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-wider" style={{ color: theme === 'light' ? '#8694a1' : '#8faab8' }}>
                  XP
                </span>
              </span>
            )}
            <ChevronRight
              className="h-5 w-5 transition group-hover:translate-x-0.5"
              style={{ color: '#eab308' }}
            />
          </span>
        </span>
      </button>

      {depositOpen && (
        <DepositModal onClose={() => setDepositOpen(false)} onSuccess={refresh} walletAddress={wallet?.address} />
      )}
      {onrampOpen && (
        <OnrampModal onClose={() => setOnrampOpen(false)} onSuccess={refresh} />
      )}
      {/* Welcome to Mainnet modal — shown once per browser */}
      {welcomeOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-4"
          style={{ background: 'var(--ap-scrim)', backdropFilter: 'blur(6px)' }}
        >
          <div
            className="relative w-full max-w-md rounded-3xl p-8"
            style={{
              background: 'var(--ap-modal)',
              border:     '1px solid rgba(42,171,171,0.25)',
              boxShadow:  '0 32px 80px rgba(0,0,0,0.7), 0 0 0 1px rgba(42,171,171,0.1)',
            }}
          >
            <button
              onClick={() => { setWelcomeOpen(false); try { localStorage.setItem('ap_mainnet_welcomed', '1') } catch {} }}
              className="absolute right-4 top-4 rounded-lg p-1.5 text-gray-500 hover:text-white transition"
            >
              <X className="h-4 w-4" />
            </button>

            {/* Badge */}
            <div className="mb-5 flex justify-center">
              <div className="flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-semibold" style={{ borderColor: 'rgba(42,171,171,0.3)', background: 'rgba(42,171,171,0.08)', color: '#2aabab' }}>
                <Rocket className="h-3.5 w-3.5" />
                Now Live on Mainnet
              </div>
            </div>

            <h2 className="mb-2 text-center text-2xl font-bold text-white">Welcome to Architect Pay</h2>
            <p className="mb-7 text-center text-sm leading-relaxed text-gray-400">
              Real USDC and EURC. Real payments. Multi-chain payroll — no crypto knowledge needed.
            </p>

            {/* Steps */}
            <div className="mb-7 space-y-3">
              {[
                { icon: <ArrowDownCircle className="h-4 w-4" />, step: '1', title: 'Fund your wallet', desc: 'Deposit USDC or EURC from any supported chain into your Arc wallet.' },
                { icon: <Building2 className="h-4 w-4" />,       step: '2', title: 'Create a business & add employees', desc: 'Set up your company, add team members with wallet addresses and salaries.' },
                { icon: <Banknote className="h-4 w-4" />,        step: '3', title: 'Run payroll or send payments', desc: 'Pay everyone in one click. Cross-chain, instant, on-chain proof.' },
              ].map((s) => (
                <div key={s.step} className="flex items-start gap-3 rounded-2xl p-4" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-brand-400" style={{ background: 'rgba(42,171,171,0.12)' }}>
                    {s.icon}
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-white">{s.title}</div>
                    <div className="mt-0.5 text-xs leading-relaxed text-gray-500">{s.desc}</div>
                  </div>
                </div>
              ))}
            </div>

            <button
              onClick={() => { setWelcomeOpen(false); try { localStorage.setItem('ap_mainnet_welcomed', '1') } catch {} }}
              className="w-full rounded-xl py-3 text-sm font-semibold text-black transition hover:opacity-90"
              style={{ background: '#2aabab', boxShadow: '0 0 24px rgba(42,171,171,0.3)' }}
            >
              Get Started
            </button>
          </div>
        </div>
      )}

      {mainnetNotice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-4"
          style={{ background: 'var(--ap-scrim)', backdropFilter: 'blur(4px)' }}
          onClick={() => setMainnetNotice(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl p-6 text-center"
            style={{
              background: 'var(--ap-modal)',
              border:     '1px solid rgba(42,171,171,0.2)',
              boxShadow:  'var(--ap-modal-shadow)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex justify-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-500/15">
                <CreditCard className="h-6 w-6 text-brand-400" />
              </div>
            </div>
            <h3 className="mb-2 text-base font-bold text-white">Coming Soon</h3>
            <p className="mb-5 text-sm text-gray-400 leading-relaxed">
              Deposit Funds from Debit card, Apple Pay, or Google Pay is coming soon.
            </p>
            <button
              onClick={() => setMainnetNotice(false)}
              className="w-full rounded-xl bg-brand-500 py-2.5 text-sm font-semibold text-navy-950 hover:bg-brand-400 transition"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
