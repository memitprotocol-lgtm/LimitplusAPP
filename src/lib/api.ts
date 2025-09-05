import { API_URL } from './constants'

export interface Token {
  address: string
  symbol: string
  name: string
  decimals: number
}

export interface Pool {
  address: string
  token0: string
  token1: string
  fee: number
  tickSpacing: number
}

export interface PriceInfo {
  tick: number
  sqrtPriceX96: string
  price: string
  token0: string
  token1: string
}

export interface Order {
  id: string
  user: string
  tokenIn: string
  tokenOut: string
  amountIn: string
  targetPrice: string
  feeTier: number
  deadline: string
  status: number
  createdAt: string
  tokensEscrowed: boolean
  minOutUser: string
  pool: string
  tickLower: number
  tickUpper: number
  tokenId: string
  liquidity: string
  minted: boolean
  npm: string
}

export interface OrdersResponse {
  orders: Order[]
  total: string
  offset: number
  limit: number
  hasMore: boolean
}

class ApiClient {
  private baseUrl: string

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl
  }

  private async request<T>(endpoint: string): Promise<T> {
    const response = await fetch(`${this.baseUrl}${endpoint}`)
    
    if (!response.ok) {
      const error = await response.json()
      throw new Error(error.message || `HTTP ${response.status}`)
    }
    
    return response.json()
  }

  async getHealth() {
    return this.request<{ ok: boolean; timestamp: string }>('/health')
  }

  async getConfig() {
    return this.request<{
      chainId: number
      rpcUrl: string
      managerAddress: string
      uniswapV3Factory: string
      positionManager: string
      swapRouter: string
    }>('/api/config')
  }

  async getToken(address: string): Promise<Token> {
    return this.request<Token>(`/api/token/${address}`)
  }

  async getPool(tokenIn: string, tokenOut: string, fee?: number) {
    const feeParam = fee ? `&fee=${fee}` : ''
    return this.request<Pool | { pools: Pool[] }>(`/api/pool?tokenIn=${tokenIn}&tokenOut=${tokenOut}${feeParam}`)
  }

  async getPrice(poolAddress: string): Promise<PriceInfo> {
    return this.request<PriceInfo>(`/api/price?pool=${poolAddress}`)
  }

  async getOrders(user: string, offset = 0, limit = 10): Promise<OrdersResponse> {
    return this.request<OrdersResponse>(`/api/orders?user=${user}&offset=${offset}&limit=${limit}`)
  }
}

export const apiClient = new ApiClient(API_URL)
