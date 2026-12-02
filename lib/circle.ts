import { initiateDeveloperControlledWalletsClient } from '@circle-fin/developer-controlled-wallets'
import { db } from '@/lib/db'
import { CCTP_SOURCE_CHAINS, CIRCLE_BLOCKCHAIN, type CctpSourceChain } from '@/lib/cctp-chains'

function getClient() {
  return initiateDeveloperControlledWalletsClient({
    apiKey:       process.env.CIRCLE_API_KEY!,
    entitySecret: process.env.CIRCLE_ENTITY_SECRET!,
  })
}

export interface CircleWallet {
  id:      string
  address: string
}

export interface AllChainWallets {
  arcWallet:    CircleWallet
  chainWallets: Partial<Record<CctpSourceChain, CircleWallet>>
  walletSetId:  string
}

/**
 * Create a wallet set with SCA wallets on Arc + all CCTP source chains.
 * Returns wallet IDs for every chain so they can all be stored in the DB.
 */
export async function createCircleWallet(userId: string): Promise<AllChainWallets> {
  const client = getClient()

  const setRes = await client.createWalletSet({ name: `architect-pay-${userId}` })
  const walletSetId = setRes.data?.walletSet?.id
  if (!walletSetId) throw new Error('Failed to create Circle wallet set')

  const walletRes = await client.createWallets({
    blockchains: CCTP_SOURCE_CHAINS.map((c) => CIRCLE_BLOCKCHAIN[c]) as never[],
    count:       1,
    walletSetId,
    accountType: 'SCA',
    metadata:    [{ name: userId, refId: userId }],
  })

  const wallets = walletRes.data?.wallets ?? []
  const find = (chain: string) => wallets.find((w) => w.blockchain === chain)

  const arcRaw = find(CIRCLE_BLOCKCHAIN['ARC'])
  if (!arcRaw?.id || !arcRaw?.address) throw new Error('Failed to create Arc wallet')

  const arcWallet: CircleWallet = { id: arcRaw.id, address: arcRaw.address }

  const chainWallets: Partial<Record<CctpSourceChain, CircleWallet>> = {}
  for (const chain of CCTP_SOURCE_CHAINS) {
    const w = find(CIRCLE_BLOCKCHAIN[chain])
    if (w?.id && w?.address) chainWallets[chain] = { id: w.id, address: w.address }
  }

  return { arcWallet, chainWallets, walletSetId }
}

/**
 * Discover all chain wallets for an existing user who pre-dates the multi-chain schema.
 * Looks up the wallet set ID from Circle if not stored, then lists all wallets in that set,
 * stores them in ChainWallet table, and returns the newly created records.
 */
export async function syncChainWallets(
  walletDbId:   string,
  arcWalletId:  string,
  walletSetId:  string | null,
): Promise<{ id: string; walletId: string; chain: string; circleWalletId: string }[]> {
  const client = getClient()

  // Resolve wallet set ID from Circle API if missing from DB
  let setId = walletSetId
  if (!setId) {
    const walletRes = await client.getWallet({ id: arcWalletId })
    setId = walletRes.data?.wallet?.walletSetId ?? null
    if (setId) {
      await db.wallet.update({ where: { id: walletDbId }, data: { walletSetId: setId } })
    }
  }

  const created: { id: string; walletId: string; chain: string; circleWalletId: string }[] = []

  for (const chain of CCTP_SOURCE_CHAINS) {
    // Skip if already in DB
    const existing = await db.chainWallet.findUnique({
      where: { walletId_chain: { walletId: walletDbId, chain } },
    })
    if (existing) { created.push(existing); continue }

    let circleWalletId: string | null = null

    if (setId) {
      // Look up from Circle API
      const res = await client.listWallets({ walletSetId: setId, blockchain: CIRCLE_BLOCKCHAIN[chain] as never, pageSize: 5 })
      circleWalletId = res.data?.wallets?.[0]?.id ?? null
    }

    if (!circleWalletId && setId) {
      // Create the missing chain wallet in the same wallet set
      const res = await client.createWallets({
        blockchains: [CIRCLE_BLOCKCHAIN[chain] as never],
        count:       1,
        walletSetId: setId,
        accountType: 'SCA',
      })
      circleWalletId = res.data?.wallets?.[0]?.id ?? null
    }

    if (circleWalletId) {
      const record = await db.chainWallet.create({
        data: { walletId: walletDbId, chain, circleWalletId },
      })
      created.push(record)
    }
  }

  return created
}

/**
 * Look up the Circle wallet ID for a specific chain, creating the wallet lazily if needed.
 * Uses the DB ChainWallet table as cache; falls back to Circle API via walletSetId.
 */
export async function getOrCreateChainWalletId(
  walletDbId:  string,
  walletSetId: string,
  chain:       CctpSourceChain,
): Promise<string> {
  const client = getClient()

  // Check cache
  const cached = await db.chainWallet.findUnique({ where: { walletId_chain: { walletId: walletDbId, chain } } })
  if (cached) return cached.circleWalletId

  // Look up from Circle API
  const res = await client.listWallets({ walletSetId, blockchain: CIRCLE_BLOCKCHAIN[chain] as never, pageSize: 5 })
  const found = res.data?.wallets?.[0]
  if (!found?.id) {
    // Chain wallet doesn't exist yet — create it in the existing wallet set
    const created = await client.createWallets({
      blockchains: [CIRCLE_BLOCKCHAIN[chain] as never],
      count:       1,
      walletSetId,
      accountType: 'SCA',
    })
    const w = created.data?.wallets?.[0]
    if (!w?.id) throw new Error(`Failed to create wallet on ${chain}`)
    await cacheChainWallet(walletDbId, chain, w.id)
    return w.id
  }

  await cacheChainWallet(walletDbId, chain, found.id)
  return found.id
}

/**
 * circleWalletId is unique, so a plain create() throws if this Circle wallet is
 * already cached under a different chain key - which is exactly what happened when
 * the chain keys were renamed and a row still said 'BASE-SEPOLIA'. Keying the write
 * on the Circle wallet id repairs such a row instead of failing the whole payment.
 */
async function cacheChainWallet(walletDbId: string, chain: CctpSourceChain, circleWalletId: string): Promise<void> {
  await db.chainWallet.upsert({
    where:  { circleWalletId },
    update: { walletId: walletDbId, chain },
    create: { walletId: walletDbId, chain, circleWalletId },
  })
}

export async function getChainWalletAddress(circleWalletId: string): Promise<string> {
  const client = getClient()
  const res = await client.getWallet({ id: circleWalletId })
  const address = res.data?.wallet?.address
  if (!address) throw new Error(`Address not found for wallet ${circleWalletId}`)
  return address
}

/**
 * Get USDC balance for any Circle wallet by its wallet ID.
 */
export async function getWalletBalance(circleWalletId: string): Promise<string> {
  const client = getClient()
  const res = await client.getWalletTokenBalance({ id: circleWalletId })
  const usdc = (res.data?.tokenBalances ?? []).find((b) => b.token?.symbol === 'USDC')
  return usdc?.amount ?? '0'
}

/**
 * Get both USDC and EURC balances for a wallet in a single API call.
 */
export async function getWalletBalances(circleWalletId: string): Promise<{ usdc: string; eurc: string }> {
  const client   = getClient()
  const res      = await client.getWalletTokenBalance({ id: circleWalletId })
  const balances = res.data?.tokenBalances ?? []
  return {
    usdc: balances.find((b) => b.token?.symbol === 'USDC')?.amount ?? '0',
    eurc: balances.find((b) => b.token?.symbol === 'EURC')?.amount ?? '0',
  }
}

/**
 * Poll a wallet until it holds at least `minAmount`, returning whatever it
 * actually holds when the wait ends.
 *
 * A CCTP mint can land after the transfer call returns — Circle's own relay may
 * complete it out of band — and the mint delivers the burn amount minus the CCTP
 * fee, so the destination always holds slightly less than was requested. Callers
 * should send the lesser of the requested amount and the returned balance.
 */
export async function waitForTokenBalance(
  walletId:  string,
  minAmount: string,
  token:     'USDC' | 'EURC' = 'USDC',
  timeoutMs = 120_000,
): Promise<number> {
  const need     = parseFloat(minAmount)
  const deadline = Date.now() + timeoutMs
  let latest     = 0

  while (Date.now() < deadline) {
    try {
      const bal = await getWalletBalances(walletId)
      latest    = parseFloat(token === 'EURC' ? bal.eurc : bal.usdc)
      // Accept a hair under the target — the CCTP fee comes out of the amount.
      if (latest >= need * 0.99) return latest
    } catch { /* transient — retry */ }
    await new Promise((r) => setTimeout(r, 5_000))
  }
  return latest
}

/**
 * Get USDC balances across all chains for a wallet.
 * Returns a map of chain -> balance string.
 */
export async function getAllChainBalances(
  arcWalletId: string,
  chainWalletIds: Partial<Record<CctpSourceChain, string>>,
): Promise<Record<string, string>> {
  const entries = await Promise.allSettled([
    getWalletBalance(arcWalletId).then((b) => ['ARC', b] as const),
    ...Object.entries(chainWalletIds).map(([chain, id]) =>
      getWalletBalance(id).then((b) => [chain, b] as const),
    ),
  ])

  const result: Record<string, string> = {}
  for (const e of entries) {
    if (e.status === 'fulfilled') result[e.value[0]] = e.value[1]
  }
  return result
}

/**
 * Send USDC or EURC directly from a Circle wallet to any address on the same chain.
 * Used for same-chain payments (instant, no CCTP needed).
 */
export async function sendUsdcPayment({
  fromWalletId,
  toAddress,
  amount,
  token = 'USDC',
}: {
  fromWalletId: string
  toAddress:    string
  amount:       string
  token?:       'USDC' | 'EURC'
}): Promise<{ id: string; txHash: string | null }> {
  const client = getClient()

  const balRes = await client.getWalletTokenBalance({ id: fromWalletId })
  const usdc = (balRes.data?.tokenBalances ?? []).find((b) => b.token?.symbol === token)
  if (!usdc?.token?.id) throw new Error(`${token} not found in wallet — fund it via the Circle faucet first`)

  // The paymaster reserves maxFeePerGas × gasLimit against the policy cap, so a
  // MEDIUM quote on a cheap L2 reserves dollars for a cents transaction. Only
  // Ethereum mainnet has a mempool worth bidding into.
  const chain    = (usdc.token as { blockchain?: string }).blockchain ?? ''
  const feeLevel = chain === 'ETH' ? 'MEDIUM' : 'LOW'

  const txRes = await client.createTransaction({
    walletId:           fromWalletId,
    tokenId:            usdc.token.id,
    destinationAddress: toAddress,
    amount:             [amount],
    fee: { type: 'level', config: { feeLevel } },
  })

  const raw    = txRes.data as unknown as Record<string, unknown>
  const tx     = raw?.transaction ?? (raw?.transactions as unknown[])?.[0] ?? raw
  const txId   = (tx as Record<string, unknown>)?.id   as string | undefined
  const txHash = (tx as Record<string, unknown>)?.txHash as string | undefined

  return { id: txId ?? 'pending', txHash: txHash ?? null }
}

/**
 * Execute an arbitrary contract call via Circle's developer-controlled wallet.
 * Gas Station sponsors fees for SCA wallets. Returns the Circle transaction ID.
 */
export async function executeContractCall({
  walletId,
  contractAddress,
  callData,
  feeLevel = 'HIGH',
  nativeValue,
}: {
  walletId:        string
  contractAddress: string
  callData:        string
  feeLevel?:       'LOW' | 'MEDIUM' | 'HIGH'
  /** Native token to attach to the call (msg.value), as a decimal string. */
  nativeValue?:    string
}): Promise<string> {
  const client = getClient()

  // Parallel payroll burns can trip Circle's API rate limit — back off and retry.
  let res
  for (let attempt = 0; ; attempt++) {
    try {
      res = await client.createContractExecutionTransaction({
        walletId,
        contractAddress,
        callData: callData as `0x${string}`,
        ...(nativeValue && nativeValue !== '0' ? { amount: nativeValue } : {}),
        fee: { type: 'level', config: { feeLevel } },
      })
      break
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      const isRateLimit = msg.includes('rate limit') || msg.includes('429')
      if (!isRateLimit || attempt >= 4) {
        // Log the full request and response so a failure can be reported to Circle
        // without needing to reproduce it. callData and walletId are not secrets.
        console.error('[circle/executeContractCall] FAILED', JSON.stringify({
          request:  { walletId, contractAddress, callData, fee: { type: 'level', config: { feeLevel } } },
          response: (e as { response?: { data?: unknown } })?.response?.data ?? msg,
        }, null, 2))
        throw e
      }
      await new Promise((r) => setTimeout(r, 2_000 * 2 ** attempt))
    }
  }

  const raw = res.data as unknown as Record<string, unknown>
  const tx  = raw?.transaction ?? (raw?.transactions as unknown[])?.[0] ?? raw
  const id  = (tx as Record<string, unknown>)?.id as string | undefined
  if (!id) throw new Error('Circle did not return a transaction ID for contract execution')
  return id
}

/**
 * Check a Circle transaction's current state without blocking.
 */
export async function checkTransaction(txId: string): Promise<{ state: string; txHash?: string }> {
  const client = getClient()
  const res    = await client.getTransaction({ id: txId } as Parameters<typeof client.getTransaction>[0])
  const tx     = res.data?.transaction as Record<string, unknown> | undefined
  return {
    state:  (tx?.state  as string | undefined) ?? 'UNKNOWN',
    txHash: tx?.txHash as string | undefined,
  }
}

/**
 * Poll Circle until a transaction reaches CONFIRMED or COMPLETE state.
 * Throws if it FAILED. Times out after ~5 minutes.
 */
export async function waitForTransaction(txId: string): Promise<string> {
  const client  = getClient()
  const LIMIT   = 60
  const DELAY   = 5_000

  for (let i = 0; i < LIMIT; i++) {
    const res    = await client.getTransaction({ id: txId } as Parameters<typeof client.getTransaction>[0])
    const tx     = res.data?.transaction as Record<string, unknown> | undefined
    const state  = tx?.state as string | undefined
    const txHash = tx?.txHash as string | undefined

    if (state === 'FAILED' || state === 'CANCELLED') {
      const err = (tx?.errorReason as string) ?? state
      console.error(`[circle] tx ${txId} failed:`, JSON.stringify(tx))
      throw new Error(`Transaction ${txId} ${state}: ${err}`)
    }
    if (state === 'CONFIRMED' || state === 'COMPLETE') return txHash ?? txId
    await new Promise((r) => setTimeout(r, DELAY))
  }
  throw new Error(`Transaction ${txId} did not confirm within 5 minutes`)
}
