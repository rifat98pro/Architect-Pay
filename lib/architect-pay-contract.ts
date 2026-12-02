import { encodeFunctionData } from 'viem'
import { executeContractCall } from '@/lib/circle'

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
  executeContractCall({ walletId, contractAddress: CONTRACT_ADDRESS, callData })
    .catch((err) => console.error('[ArchitectPay] recordPayment failed:', err))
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
  executeContractCall({ walletId, contractAddress: CONTRACT_ADDRESS, callData })
    .catch((err) => console.error('[ArchitectPay] recordPayrollRun failed:', err))
}
