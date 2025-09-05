import { links } from './links'

// App constants
export const APP_NAME = 'BOND Limit Order'
export const APP_DESCRIPTION = 'Decentralized Limit Orders on Monad'

// Contract addresses from environment
export const MANAGER_ADDRESS = process.env.NEXT_PUBLIC_MANAGER_ADDRESS as `0x${string}` | undefined

// Chain configuration
export const CHAIN_ID = parseInt(process.env.NEXT_PUBLIC_CHAIN_ID || '10143', 10)
export const RPC_URL = links.rpc

// Backend API
export const API_URL = links.api

// Default values
export const DEFAULT_SLIPPAGE = 0.5 // 0.5%
export const DEFAULT_DEADLINE = 20 // 20 minutes

// Fee tiers (in bps)
export const FEE_TIERS = [
  { value: 500, label: '0.05%' },
  { value: 3000, label: '0.3%' },
  { value: 10000, label: '1%' },
] as const

// Order status
export const ORDER_STATUS = {
  OPEN: 0,
  FILLED: 1,
  CANCELLED: 2,
} as const

// Toast duration
export const TOAST_DURATION = 5000 // 5 seconds

// Explorer URLs
export const EXPLORER_URL = links.explorer

export function getTxUrl(hash: string): string {
  return `${EXPLORER_URL}/tx/${hash}`
}

export function getAddressUrl(address: string): string {
  return `${EXPLORER_URL}/address/${address}`
}
