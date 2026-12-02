// Ethereum is deliberately absent. Gas there runs $2-7 per transaction whatever the
// amount, which no percentage fee can cover and which made sponsored payouts cost
// more than they earned. Its metadata stays below so historical payments still
// resolve a label and an explorer link; it is simply never routed to or from.
export const CCTP_SOURCE_CHAINS = ['ARC', 'BASE', 'ARB', 'MATIC', 'AVAX', 'OP'] as const
export type CctpSourceChain = (typeof CCTP_SOURCE_CHAINS)[number]

// Retired chains keep their metadata so old payments still render a label and an
// explorer link. They are never routable: nothing reads this list to pick a route.
export const RETIRED_CHAINS = ['ETH'] as const
export type RetiredChain = (typeof RETIRED_CHAINS)[number]

/** Any chain the app has ever transacted on, routable or not. */
export type KnownChain = CctpSourceChain | RetiredChain
export type AnyChain = CctpSourceChain

// Chains that support EURC CCTP bridging
export const EURC_CCTP_CHAINS = ['ARC', 'BASE'] as const
export type EurcCctpChain = (typeof EURC_CCTP_CHAINS)[number]

// CrossChainTokenService (CCTPx) — the contract we call. Note this is NOT the
// spender: each token has its own TokenManager that pulls the funds, so the ERC-20
// approve must target eurcTokenManager, not this address.
export const CCTS_ADDRESS = '0x431871229103b780868f8C6BB820cd16ECf942BC' as const
// EURC token ID and TokenManager, confirmed against https://iris-api.circle.com/v2/cctpx/tokens
// (EURC is enabled on Ethereum/domain 0, Base/6 and Arc/26; Avalanche/1 is disabled)
export const EURC_CCTPX_TOKEN_ID = '0x6ca9e29fa53becc29becaf4a90b9ca7a995ad4d2234880da13ca38c657fb241c' as const

// Maps our internal chain key → Circle SDK blockchain name (mainnet)
export const CIRCLE_BLOCKCHAIN: Record<KnownChain, string> = {
  'ARC':  'ARC',
  'ETH':  'ETH',
  'BASE': 'BASE',
  'ARB':  'ARB',
  'MATIC':   'MATIC',
  'AVAX':    'AVAX',
  'OP':   'OP',
}

export const SOURCE_CHAIN_META: Record<KnownChain, {
  label:                string
  cctpDomain:           number
  rpcUrl:               string
  usdcAddress:          `0x${string}`
  eurcAddress?:         `0x${string}`
  eurcTokenManager?:    `0x${string}`
  tokenMessengerV2:     `0x${string}`
  messageTransmitterV2: `0x${string}`
}> = {
  'ARC': {
    label:                'Arc',
    cctpDomain:           26,
    rpcUrl:               'https://rpc.mainnet.arc.io',
    usdcAddress:          '0x3600000000000000000000000000000000000000',
    eurcAddress:          '0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1',
    eurcTokenManager:     '0x8c27579e24f9f19d96724e19fc059dacd1469e10',
    tokenMessengerV2:     '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d',
    messageTransmitterV2: '0x81D40F21F12A8F0E3252Bccb954D722d4c464B64',
  },
  'ETH': {
    label:                'Ethereum',
    cctpDomain:           0,
    rpcUrl:               'https://ethereum.publicnode.com',
    usdcAddress:          '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    eurcAddress:          '0x1aBaEA1f7C830bD89Acc67eC4af516284b1bC33c',
    eurcTokenManager:     '0x8c27579e24f9f19d96724e19fc059dacd1469e10',
    tokenMessengerV2:     '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d',
    messageTransmitterV2: '0x81D40F21F12A8F0E3252Bccb954D722d4c464B64',
  },
  'BASE': {
    label:                'Base',
    cctpDomain:           6,
    rpcUrl:               'https://mainnet.base.org',
    usdcAddress:          '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    eurcAddress:          '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42',
    eurcTokenManager:     '0x8c27579e24f9f19d96724e19fc059dacd1469e10',
    tokenMessengerV2:     '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d',
    messageTransmitterV2: '0x81D40F21F12A8F0E3252Bccb954D722d4c464B64',
  },
  'ARB': {
    label:                'Arbitrum',
    cctpDomain:           3,
    rpcUrl:               'https://arb1.arbitrum.io/rpc',
    usdcAddress:          '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    tokenMessengerV2:     '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d',
    messageTransmitterV2: '0x81D40F21F12A8F0E3252Bccb954D722d4c464B64',
  },
  'MATIC': {
    label:                'Polygon',
    cctpDomain:           7,
    rpcUrl:               'https://polygon-rpc.com',
    usdcAddress:          '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
    tokenMessengerV2:     '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d',
    messageTransmitterV2: '0x81D40F21F12A8F0E3252Bccb954D722d4c464B64',
  },
  'AVAX': {
    label:                'Avalanche C-Chain',
    cctpDomain:           1,
    rpcUrl:               'https://api.avax.network/ext/bc/C/rpc',
    usdcAddress:          '0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E',
    eurcAddress:          '0xC891EB4cbdEFf6e073e859e987815Ed1505c2ACD',
    tokenMessengerV2:     '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d',
    messageTransmitterV2: '0x81D40F21F12A8F0E3252Bccb954D722d4c464B64',
  },
  'OP': {
    label:                'Optimism',
    cctpDomain:           2,
    rpcUrl:               'https://mainnet.optimism.io',
    usdcAddress:          '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85',
    tokenMessengerV2:     '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d',
    messageTransmitterV2: '0x81D40F21F12A8F0E3252Bccb954D722d4c464B64',
  },
}

// The chain cross-chain value is aggregated on before being fanned out. Funds are
// pulled here from other chains, and every cross-chain payout is burned from here.
// Switching hubs is this one line — nothing else should hardcode a hub chain.
export const HUB_CHAIN: CctpSourceChain = 'ARC'

// Circle's paymaster reserves maxFeePerGas × gasLimit upfront and checks that
// reservation against the policy cap — not the actual gas burned. On the chains we
// route on, a MEDIUM/HIGH quote reserves dollars for a transaction costing
// fractions of a cent, tripping the cap. None of them has a mempool worth bidding
// into, so LOW everywhere.
export function feeLevelFor(_chain: KnownChain): 'LOW' | 'MEDIUM' | 'HIGH' {
  return 'LOW'
}

/** The hub's own config, used as the destination default. */
export const ARC_CONFIG = SOURCE_CHAIN_META['ARC']

export const ALL_CHAINS: CctpSourceChain[] = [...CCTP_SOURCE_CHAINS]

export const CHAIN_LABEL: Record<KnownChain, string> = {
  'ARC':  'Arc',
  'ETH':  'Ethereum',
  'BASE': 'Base',
  'ARB':  'Arbitrum',
  'MATIC':   'Polygon',
  'AVAX':    'Avalanche',
  'OP':   'Optimism',
}

// Chain keys used to be testnet identifiers ('BASE-SEPOLIA') that had quietly come
// to mean mainnet. They were renamed when the app went fully live, but rows written
// before that migration still carry the old spelling, so anything arriving from the
// database is normalised here rather than at thirty call sites.
const LEGACY_CHAIN_KEYS: Record<string, KnownChain> = {
  'ARC-TESTNET':  'ARC',
  'ETH-SEPOLIA':  'ETH',
  'BASE-SEPOLIA': 'BASE',
  'ARB-SEPOLIA':  'ARB',
  'MATIC-AMOY':   'MATIC',
  'AVAX-FUJI':    'AVAX',
  'OP-SEPOLIA':   'OP',
}

/** Maps any stored chain value, old spelling or new, to a current key. */
export function normalizeChain(value: string | null | undefined): KnownChain | null {
  if (!value) return null
  const legacy = LEGACY_CHAIN_KEYS[value]
  if (legacy) return legacy
  return value in CHAIN_LABEL ? (value as KnownChain) : null
}

