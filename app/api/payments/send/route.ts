import { NextRequest, NextResponse } from 'next/server'
import { getUserFromRequest } from '@/lib/auth-server'
import { db } from '@/lib/db'
import { sendUsdcPayment, waitForTransaction, getOrCreateChainWalletId } from '@/lib/circle'
import { logPaymentOnChain, logFeeOnChain } from '@/lib/architect-pay-contract'
import { awardXp } from '@/lib/xp'
import { cctpBurnFast } from '@/lib/cctp'
import { CCTP_SOURCE_CHAINS, type CctpSourceChain } from '@/lib/cctp-chains'
import { calcFee, FEE_RECIPIENT } from '@/lib/fees'
import { paymentLimiter, checkRateLimit } from '@/lib/ratelimit'
import { resolvePaymentRecipient, executeInternalArcPayment } from '@/lib/recipient-resolver'
import { z } from 'zod'

export const maxDuration = 300 // 5-minute timeout for CCTP cross-chain flow

const schema = z.object({
  recipientAddress:  z.string().regex(/^0x[a-fA-F0-9]{40}$/, 'Invalid EVM address').optional(),
  recipientUsername: z.string().max(50).optional(),
  amount: z
    .string()
    .regex(/^\d+(\.\d{1,6})?$/, 'Amount must be a valid number')
    .refine((v) => parseFloat(v) > 0, 'Amount must be greater than 0'),
  // Arc is the hub: an unspecified destination stays there, where a transfer is
  // instant and free. Defaulting to another chain would silently bridge and charge.
  sourceChain: z.enum(CCTP_SOURCE_CHAINS).default('ARC'),
  destChain:   z.enum(CCTP_SOURCE_CHAINS).default('ARC'),
  token:       z.enum(['USDC', 'EURC']).default('USDC'),
  label:       z.string().max(100).optional(),
}).refine((d) => d.recipientAddress || d.recipientUsername, {
  message: 'Recipient address or username is required',
})

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const rateLimited = await checkRateLimit(paymentLimiter, `payment:${user.id}`)
  if (rateLimited) return rateLimited

  const body = await req.json()
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const { amount, sourceChain, token, label } = parsed.data

  let resolved
  try {
    resolved = await resolvePaymentRecipient({
      recipientUsername:  parsed.data.recipientUsername,
      recipientAddress:   parsed.data.recipientAddress,
      requestedDestChain: parsed.data.destChain,
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Invalid recipient' },
      { status: 400 },
    )
  }

  // ── Internal Architect Pay payment: always settles on Arc, no cross-chain or fees ──
  if (resolved.isInternal) {
    try {
      const result = await executeInternalArcPayment({
        senderUserId:     user.id,
        recipientAddress: resolved.targetAddress,
        recipientLabel:   label ?? (resolved.targetUsername ? `@${resolved.targetUsername}` : null),
        amount,
        token,
      })
      return NextResponse.json({
        success:   true,
        paymentId: result.paymentId,
        txHash:    result.txHash,
        destChain: 'ARC',
        internal:  true,
      })
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Internal payment failed' },
        { status: 400 },
      )
    }
  }

  // ── External wallet payment: existing routing flow ──────────────────────────────────
  const recipientAddress = resolved.targetAddress
  const destChain        = resolved.destChain as CctpSourceChain

  // Validate EURC chain support
  if (token === 'EURC') {
    const { EURC_CCTP_CHAINS } = await import('@/lib/cctp-chains')
    if (!EURC_CCTP_CHAINS.includes(sourceChain as never) || !EURC_CCTP_CHAINS.includes(destChain as never)) {
      return NextResponse.json(
        { error: 'EURC is only supported on Arc and Base.' },
        { status: 400 },
      )
    }
  }

  const amountNum    = parseFloat(amount)
  const isCrossChain = sourceChain !== destChain
  const platformFee  = isCrossChain ? calcFee(amountNum) : 0
  const totalNeeded  = amountNum + platformFee

  // Arc as a CCTP source previously failed gas estimation in Circle's bundler.
  // Circle has since said the domain was at fault, so the block is lifted to
  // retest. Restore it if Arc→other-chain burns still fail.

  const wallet = await db.wallet.findUnique({
    where:   { userId: user.id },
    include: { chainWallets: true },
  })
  if (!wallet) return NextResponse.json({ error: 'Wallet not found' }, { status: 404 })

  // ── Resolve source wallet ID ────────────────────────────────────────────────
  let sourceWalletId: string
  if (sourceChain === 'ARC') {
    sourceWalletId = wallet.circleWalletId
  } else {
    const cached = wallet.chainWallets.find((cw) => cw.chain === sourceChain)
    if (cached) {
      sourceWalletId = cached.circleWalletId
    } else {
      if (!wallet.walletSetId) {
        return NextResponse.json({ error: 'Wallet set not found — please contact support' }, { status: 500 })
      }
      sourceWalletId = await getOrCreateChainWalletId(wallet.id, wallet.walletSetId, sourceChain as CctpSourceChain)
    }
  }

  // ── Balance check ───────────────────────────────────────────────────────────
  const { getWalletBalances } = await import('@/lib/circle')
  const bals = await getWalletBalances(sourceWalletId)
  const available = parseFloat(token === 'EURC' ? bals.eurc : bals.usdc)
  if (available < totalNeeded) {
    const needed = isCrossChain
      ? `${amountNum.toFixed(2)} + ${platformFee.toFixed(2)} fee = ${totalNeeded.toFixed(2)}`
      : amountNum.toFixed(2)
    return NextResponse.json(
      { error: `Insufficient ${token} balance on ${sourceChain}. Need ${needed} ${token}, available: ${available.toFixed(2)}` },
      { status: 400 },
    )
  }

  // ── Create payment record ───────────────────────────────────────────────────
  const payment = await db.payment.create({
    data: {
      senderId:         user.id,
      recipientAddress,
      recipientLabel:   label,
      amount,
      token,
      status:           'PROCESSING',
      sourceChain,
      destChain,
    },
  })

  try {
    let txHash: string | null = null

    if (sourceChain === destChain) {
      // ── Same-chain: direct Circle transfer ──────────────────────────────────
      const result = await sendUsdcPayment({
        fromWalletId: sourceWalletId,
        toAddress:    recipientAddress,
        amount,
        token,
      })
      txHash = result.txHash ?? await waitForTransaction(result.id)
    } else {
      // ── Cross-chain: burn only — mint happens via polling ───────────────────
      const destWalletId = destChain === 'ARC'
        ? wallet.circleWalletId
        : await getOrCreateChainWalletId(wallet.id, wallet.walletSetId!, destChain as CctpSourceChain)

      const burn = await cctpBurnFast({
        sourceChain:      sourceChain as CctpSourceChain,
        sourceWalletId,
        destChain:        destChain as CctpSourceChain,
        destWalletId,
        arcWalletId:      wallet.circleWalletId,
        recipientAddress,
        amount,
        token,
      })

      // Burn submitted — now safe to collect the platform fee
      if (platformFee > 0) {
        sendUsdcPayment({
          fromWalletId: sourceWalletId,
          toAddress:    FEE_RECIPIENT,
          amount:       platformFee.toFixed(6),
          token,
        }).catch((e) => console.error('[payments/send] fee collection failed:', e))
        logFeeOnChain(wallet.circleWalletId, platformFee.toFixed(6), token, 'payment')
      }

      await db.payment.update({
        where: { id: payment.id },
        data: {
          burnTxHash:       `circle_tx:${burn.burnCircleTxId}`,
          srcDomain:        burn.srcDomain,
          receiverWalletId: burn.receiverWalletId,
          destTransmitter:  burn.destTransmitter,
        },
      })

      // Return immediately — client polls /api/payments/[id]/mint to complete
      return NextResponse.json({ success: true, paymentId: payment.id, pending: true })
    }

    await db.payment.update({
      where: { id: payment.id },
      data:  { status: 'COMPLETED', txHash },
    })

    logPaymentOnChain(wallet.circleWalletId, recipientAddress, amount, token, destChain, label)
    void awardXp(user.id, 'PAYMENT_SENT', payment.id)

    return NextResponse.json({ success: true, paymentId: payment.id })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    console.error('[payments/send] failed:', message)
    await db.payment.update({
      where: { id: payment.id },
      data:  { status: 'FAILED', errorMessage: message },
    })
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
