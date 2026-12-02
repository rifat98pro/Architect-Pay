import { after } from 'next/server'
import { encodeFunctionData } from 'viem'
import { executeContractCall } from '@/lib/circle'
import { FEE_RECIPIENT } from '@/lib/fees'

// ArchitectPayV2 registry on Arc mainnet, deployed 2 Dec 2026. The contract holds
// no funds and every function only emits an event; see contracts/ArchitectPayV2.sol.
const CONTRACT_ADDRESS = '0x85dd99e3b6dda7a10622c3a89ebadade180fd954'

export type RegistryToken = 'USDC' | 'EURC' | 'USDC+EURC'
export type FeeSource     = 'payment' | 'payroll' | 'swap' | 'withdrawal'

const ABI = [
  { type: 'function', name: 'recordPayment', stateMutability: 'nonpayable', outputs: [], inputs: [
      { name: 'recipient', type: 'address' }, { name: 'amount', type: 'uint256' },
      { name: 'token', type: 'string' }, { name: 'destChain', type: 'string' }, { name: 'label', type: 'string' } ] },
  { type: 'function', name: 'recordPayrollRun', stateMutability: 'nonpayable', outputs: [], inputs: [
      { name: 'totalAmount', type: 'uint256' }, { name: 'employeeCount', type: 'uint256' }, { name: 'token', type: 'string' } ] },
  { type: 'function', name: 'recordSwap', stateMutability: 'nonpayable', outputs: [], inputs: [
      { name: 'amountIn', type: 'uint256' }, { name: 'tokenIn', type: 'string' }, { name: 'tokenOut', type: 'string' } ] },
  { type: 'function', name: 'recordDeposit', stateMutability: 'nonpayable', outputs: [], inputs: [
      { name: 'amount', type: 'uint256' }, { name: 'token', type: 'string' }, { name: 'fromChain', type: 'string' } ] },
  { type: 'function', name: 'recordFee', stateMutability: 'nonpayable', outputs: [], inputs: [
      { name: 'amount', type: 'uint256' }, { name: 'token', type: 'string' }, { name: 'source', type: 'string' } ] },
] as const

/** USDC and EURC both carry 6 decimals, so a decimal string becomes minor units. */
const micro = (amount: string): bigint => BigInt(Math.round(parseFloat(amount) * 1_000_000))

/**
 * Records are written after the response, never during it: a payment must not wait
 * on a log. But an un-awaited promise does NOT survive on a serverless host - the
 * instance is frozen the moment the response is sent, killing the request to Circle
 * mid-flight with no success, no error and nothing in the logs. after() keeps the
 * invocation alive until the work actually finishes.
 */
function record(functionName: string, args: readonly unknown[], walletId: string): void {
  const task = async () => {
    try {
      if (/^0x0{40}$/i.test(CONTRACT_ADDRESS)) return // not deployed yet
      const callData = encodeFunctionData({ abi: ABI, functionName, args } as never)
      await executeContractCall({ walletId, contractAddress: CONTRACT_ADDRESS, callData })
    } catch (err) {
      console.error(`[ArchitectPay] ${functionName} failed:`, err)
    }
  }
  try {
    after(task)
  } catch {
    // No request scope (a script or a test): run it inline rather than lose it.
    void task()
  }
}

export function logPaymentOnChain(
  walletId: string, recipientAddress: string, amount: string,
  token: RegistryToken, destChain: string, label?: string,
): void {
  record('recordPayment', [recipientAddress, micro(amount), token, destChain, label ?? ''], walletId)
}

export function logPayrollRunOnChain(
  walletId: string, totalAmount: string, employeeCount: number, token: RegistryToken,
): void {
  record('recordPayrollRun', [micro(totalAmount), BigInt(employeeCount), token], walletId)
}

/** A swap keeps value with its owner; only the denomination changes. */
export function logSwapOnChain(
  walletId: string, amountIn: string, tokenIn: RegistryToken, tokenOut: RegistryToken,
): void {
  record('recordSwap', [micro(amountIn), tokenIn, tokenOut], walletId)
}

/** A deposit that has finished consolidating onto the hub. */
export function logDepositOnChain(
  walletId: string, amount: string, token: RegistryToken, fromChain: string,
): void {
  record('recordDeposit', [micro(amount), token, fromChain], walletId)
}

/** Platform revenue. The transfer to FEE_RECIPIENT is public either way; this
 *  labels which flow produced it. */
export function logFeeOnChain(
  walletId: string, amount: string, token: RegistryToken, source: FeeSource,
): void {
  void FEE_RECIPIENT // recipient is implicit: the fee always goes to one address
  record('recordFee', [micro(amount), token, source], walletId)
}
