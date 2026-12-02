interface Props { chain: string; size?: number }

const LOGOS: Record<string, string> = {
  'ARC':  '/chains/arc.svg',
  'ETH':  '/chains/eth.svg',
  'BASE': '/chains/base.svg',
  'ARB':  '/chains/arb.svg',
  'MATIC':   '/chains/pol.svg',
  'AVAX':    '/chains/avax.svg',
  'OP':   '/chains/op.svg',
}

export default function ChainLogo({ chain, size = 20 }: Props) {
  const src = LOGOS[chain] ?? LOGOS['ARC']
  return (
    <img
      src={src}
      alt={chain}
      width={size}
      height={size}
      style={{
        borderRadius: '50%',
        display: 'inline-block',
        verticalAlign: 'middle',
        flexShrink: 0,
        objectFit: 'cover',
      }}
    />
  )
}
