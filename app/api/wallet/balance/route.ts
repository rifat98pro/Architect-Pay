import { NextResponse } from 'next/server'
import { getUserFromRequest } from '@/lib/auth-server'
import { db } from '@/lib/db'
import { createCircleWallet, getWalletBalances, getAllChainBalances, syncChainWallets } from '@/lib/circle'
import { CCTP_SOURCE_CHAINS, normalizeChain, type CctpSourceChain } from '@/lib/cctp-chains'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET() {
  const user = await getUserFromRequest()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let wallet = await db.wallet.findUnique({
    where:   { userId: user.id },
    include: { chainWallets: true },
  })

  // Provision brand-new wallet
  if (!wallet) {
    try {
      const { arcWallet, chainWallets, walletSetId } = await createCircleWallet(user.id)
      wallet = await db.wallet.create({
        data: {
          userId:         user.id,
          circleUserId:   user.id,
          circleWalletId: arcWallet.id,
          walletAddress:  arcWallet.address,
          walletSetId,
          chainWallets: {
            create: Object.entries(chainWallets).map(([chain, w]) => ({
              chain,
              circleWalletId: w.id,
            })),
          },
        },
        include: { chainWallets: true },
      })
    } catch (err) {
      console.error('[wallet/balance] provision failed', err)
      return NextResponse.json({ error: 'Failed to provision wallet' }, { status: 500 })
    }
  }

  // ── Existing user migration: discover chain wallets they're missing ──────────
  const knownChains = new Set(wallet.chainWallets.map((cw) => normalizeChain(cw.chain)))
  const missingChains = CCTP_SOURCE_CHAINS.filter((c) => !knownChains.has(c))

  if (missingChains.length > 0) {
    try {
      const discovered = await syncChainWallets(wallet.id, wallet.circleWalletId, wallet.walletSetId)
      for (const cw of discovered) {
            if (!knownChains.has(normalizeChain(cw.chain))) wallet.chainWallets.push(cw)
      }
    } catch (err) {
      console.error('[wallet/balance] syncChainWallets failed (non-fatal)', err)
    }
  }

  // Build chain wallet ID map
  const chainWalletIds: Partial<Record<CctpSourceChain, string>> = {}
  for (const cw of wallet.chainWallets) {
    // Rows predating the chain-key migration still say 'BASE-SEPOLIA'; normalise
    // before the membership test or those wallets silently drop out of the balance.
    const chain = normalizeChain(cw.chain)
    if (chain && CCTP_SOURCE_CHAINS.includes(chain as CctpSourceChain)) {
      chainWalletIds[chain as CctpSourceChain] = cw.circleWalletId
    }
  }

  // The address must survive a bad upstream call, but so must every balance that
  // DID load: Promise.all rejects on the first failure, so a single unreachable
  // chain would otherwise blank the lot and show the user zero. Each call falls
  // back on its own, and the outer guard covers anything thrown before they settle.
  let balances: Record<string, string> = {}
  let arcTokenBalances = { usdc: '0', eurc: '0' }
  let eurcBase         = { usdc: '0', eurc: '0' }
  // Tells the client these numbers are not authoritative, so it can keep showing
  // the last good ones instead of a zero the user reads as missing money.
  let balancesStale    = false

  const onFail = (where: string, fallback: never) => (err: unknown) => {
    console.error(`[wallet/balance] ${where} failed`, err)
    balancesStale = true
    return fallback
  }

  try {
    const [allChains, arcTokens, baseTokens] = await Promise.all([
      getAllChainBalances(wallet.circleWalletId, chainWalletIds)
        .catch(onFail('chain balances', {} as never)),
      getWalletBalances(wallet.circleWalletId)
        .catch(onFail('Arc token balances', { usdc: '0', eurc: '0' } as never)),
      chainWalletIds['BASE']
        ? getWalletBalances(chainWalletIds['BASE']!)
            .catch(onFail('Base token balances', { usdc: '0', eurc: '0' } as never))
        : Promise.resolve({ usdc: '0', eurc: '0' }),
    ])
    balances         = allChains
    arcTokenBalances = arcTokens
    eurcBase         = baseTokens
  } catch (err) {
    console.error('[wallet/balance] Circle balance fetch failed', err)
    balancesStale = true
  }

  const eurcChainBalances: Record<string, string> = {
    'ARC':  arcTokenBalances.eurc,
    'BASE': eurcBase.eurc,
  }
  const eurcBalance = Object.values(eurcChainBalances)
    .reduce((sum, b) => sum + parseFloat(b || '0'), 0)
    .toFixed(6)

  // A sweep's burn leaves the source chain before its mint reaches the hub, so for
  // that window the money is on no chain at all and summing balances would show the
  // user less than they own. Report it separately: the dashboard adds it back and
  // labels it as settling, while anything asking what is spendable right now
  // (payments, payroll) keeps using the chain balances alone.
  const inFlight = await db.sweep.findMany({
    where:  { userId: user.id, status: 'BURNED' },
    select: { token: true, amount: true },
  })
  const sumInFlight = (token: string) => inFlight
    .filter((s) => s.token === token)
    .reduce((sum, s) => sum + parseFloat(s.amount || '0'), 0)
    .toFixed(6)

  return NextResponse.json({
    address:          wallet.walletAddress,
    balance:          balances['ARC'] ?? '0',
    eurcBalance,
    eurcChainBalances,
    chainBalances:    balances,
    inFlightUsdc:     sumInFlight('USDC'),
    inFlightEurc:     sumInFlight('EURC'),
    balancesStale,
  })
}
