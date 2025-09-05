export interface Token {
  address: string
  symbol: string
  name: string
  decimals: number
  balance?: string
  logoUrl?: string
}

export interface OrderPreview {
  amountInWei: bigint
  targetPriceWei: bigint
  targetPriceFloat: number
  feeTier: number
  pool: any
  positionData: { calldata: string; value: string }
  minOutUser: bigint
  expectedOutput: string
}

export interface OrderFormProps {
  onOrderPlaced?: () => void
  onTokensChanged?: (
    sellToken: Token, 
    buyToken: Token, 
    marketPrice?: number, 
    targetPrice?: number,
    poolInfo?: { fee: number; poolAddress: string }
  ) => void
  externalMarketPrice?: number
  externalPoolInfo?: { fee: number; poolAddress: string }
}
