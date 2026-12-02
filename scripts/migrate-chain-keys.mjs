// Renames legacy testnet-style chain keys to their mainnet names.
// DRY RUN unless you pass --apply
import { PrismaClient } from '@prisma/client'
const db = new PrismaClient()
const APPLY = process.argv.includes('--apply')

const MAP = {
  'ARC-TESTNET': 'ARC', 'ETH-SEPOLIA': 'ETH', 'BASE-SEPOLIA': 'BASE',
  'ARB-SEPOLIA': 'ARB', 'MATIC-AMOY': 'MATIC', 'AVAX-FUJI': 'AVAX', 'OP-SEPOLIA': 'OP',
}
const TARGETS = [
  ['Sweep', 'chain'], ['ChainWallet', 'chain'],
  ['Payment', 'sourceChain'], ['Payment', 'destChain'],
  ['Employee', 'preferredChain'], ['PayrollEntry', 'paidChain'],
  // Missed on the first pass, which left stale keys showing as phantom networks
  // on the public metrics page.
  ['SwapHistory', 'srcChain'], ['SwapHistory', 'destChain'],
]

console.log(APPLY ? '*** APPLYING CHANGES ***\n' : 'DRY RUN - nothing will be written\n')
let grand = 0
for (const [table, col] of TARGETS) {
  let total = 0
  for (const [oldKey, newKey] of Object.entries(MAP)) {
    const [{ count }] = await db.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS count FROM "${table}" WHERE "${col}" = $1`, oldKey)
    if (!count) continue
    total += count
    console.log(`  ${table}.${col}: ${count} x ${oldKey} -> ${newKey}`)
    if (APPLY) {
      await db.$executeRawUnsafe(
        `UPDATE "${table}" SET "${col}" = $1 WHERE "${col}" = $2`, newKey, oldKey)
    }
  }
  if (total) { console.log(`  ${table}.${col} subtotal: ${total}\n`); grand += total }
}
console.log(APPLY ? `DONE - ${grand} rows updated` : `WOULD UPDATE ${grand} rows. Re-run with --apply`)
await db.$disconnect()
