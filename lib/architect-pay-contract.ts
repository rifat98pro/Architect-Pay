import { after } from 'next/server'
import { encodeFunctionData } from 'viem'
import { executeContractCall } from '@/lib/circle'
import { FEE_RECIPIENT } from '@/lib/fees'

// ArchitectPay registry on Arc mainnet, deployed 2 Dec 2026. The previous address
// was an Arc *testnet* deployment that survived the mainnet migration: calls to a
// codeless address succeed silently in the EVM, so every record since launch was a
// no-op that still burned Gas Station gas.
const CONTRACT_ADDRESS = '0x9da05e1e6d1469c5aef05166b29feaa7e362a243'

const RECORD_PAYMENT_ABI = {
  type:            'function' as const,
  name:            'recordPayment',
  stateMutability: 'nonpayable' as const,
  inputs:  [
    { name: 'recipient', type: 'address' },
    { name: 'amount',    type: 'uint256' },
    { name: 'label',     type: 'string'  },
  ],
  outputs: [],
}

const RECORD_PAYROLL_RUN_ABI = {
  type:            'function' as const,
  name:            'recordPayrollRun',
  stateMutability: 'nonpayable' as const,
  inputs:  [
    { name: 'totalAmount',    type: 'uint256' },
    { name: 'employeeCount',  type: 'uint256' },
  ],
  outputs: [],
}

/**
 * Records are written after the response, never during it: a payment must not wait
 * on a log. But an un-awaited promise does NOT survive on a serverless host - the
 * instance is frozen the moment the response is sent, killing the request to Circle
 * mid-flight with no success, no error and nothing in the logs. after() keeps the
 * invocation alive until the work actually finishes.
 */
function record(label: string, callData: string, walletId: string): void {
  const task = async () => {
    try {
      await executeContractCall({ walletId, contractAddress: CONTRACT_ADDRESS, callData })
    } catch (err) {
      console.error(`[ArchitectPay] ${label} failed:`, err)
    }
  }
  try {
    after(task)
  } catch {
    // No request scope (a script or a test): run it inline rather than lose it.
    void task()
  }
}

// Fire-and-forget — logs payment on-chain without blocking the response
export function logPaymentOnChain(
  walletId:         string,
  recipientAddress: string,
  amount:           string,
  label:            string,
): void {
  const amountMicro = BigInt(Math.round(parseFloat(amount) * 1_000_000))
  const callData = encodeFunctionData({
    abi:          [RECORD_PAYMENT_ABI],
    functionName: 'recordPayment',
    args:         [recipientAddress as `0x${string}`, amountMicro, label],
  })
  record('recordPayment', callData, walletId)
}

/**
 * The deployed registry's recordPayment has no token field, so the token is carried
 * in the label. Without it a PaymentSent event cannot tell 0.10 USDC from 0.10 EURC.
 */
export function logTokenPaymentOnChain(
  walletId:         string,
  recipientAddress: string,
  amount:           string,
  token:            'USDC' | 'EURC',
  label?:           string,
): void {
  logPaymentOnChain(walletId, recipientAddress, amount, label ? `${token}: ${label}` : token)
}

// Fire-and-forget — logs payroll run on-chain without blocking the response
export function logPayrollRunOnChain(
  walletId:      string,
  totalAmount:   string,
  employeeCount: number,
): void {
  const amountMicro = BigInt(Math.round(parseFloat(totalAmount) * 1_000_000))
  const callData = encodeFunctionData({
    abi:          [RECORD_PAYROLL_RUN_ABI],
    functionName: 'recordPayrollRun',
    args:         [amountMicro, BigInt(employeeCount)],
  })
  record('recordPayrollRun', callData, walletId)
}

/**
 * Movements that are not payments still matter for an auditable record, but the
 * deployed registry only has recordPayment. Each one below encodes its kind in the
 * label, so a reader can tell a swap from a deposit from a fee. Where there is no
 * external counterparty the owner's own wallet stands in as the recipient.
 */

/** A swap has no counterparty: value stays with the owner, only its token changes. */
export function logSwapOnChain(
  walletId:     string,
  ownerAddress: string,
  amountIn:     string,
  tokenIn:      'USDC' | 'EURC',
  tokenOut:     'USDC' | 'EURC',
): void {
  logPaymentOnChain(walletId, ownerAddress, amountIn, `SWAP: ${tokenIn}>${tokenOut}`)
}

/** A deposit consolidating onto the hub: the owner pays themselves, across chains. */
export function logDepositOnChain(
  walletId:     string,
  ownerAddress: string,
  amount:       string,
  token:        'USDC' | 'EURC',
  fromChain:    string,
): void {
  logPaymentOnChain(walletId, ownerAddress, amount, `DEPOSIT: ${token} from ${fromChain}`)
}

/** Platform revenue. The transfer itself is already public; this labels it as ours. */
export function logFeeOnChain(
  walletId: string,
  amount:   string,
  token:    'USDC' | 'EURC',
  source:   'payment' | 'payroll' | 'swap' | 'withdrawal',
): void {
  logPaymentOnChain(walletId, FEE_RECIPIENT, amount, `FEE: ${token} (${source})`)
}
