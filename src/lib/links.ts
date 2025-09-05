// Centralized configuration for links
export const links = {
  // Applications
  app: 'https://app.bond.xyz',
  landing: 'https://bond.xyz', 
  docs: 'https://docs.bond.xyz',
  
  // Blockchain & API
  rpc: process.env.NEXT_PUBLIC_RPC_URL || 'https://testnet-rpc.monad.xyz',
  api: process.env.NEXT_PUBLIC_API_URL || 'https://api.bond.xyz',
  explorer: 'https://testnet.monadexplorer.com',
  
  // External APIs
  uniswap: {
    pools: 'https://interface.gateway.uniswap.org/v2/pools.v1.PoolsService/ListPools',
    quote: 'https://trading-api-labs.interface.gateway.uniswap.org/v1/quote',
    graphql: 'https://interface.gateway.uniswap.org/v1/graphql',
    search: 'https://interface.gateway.uniswap.org/v2/Search.v1.SearchService/SearchTokens'
  },
  
  // Social & Community
  github: 'https://github.com/bond-team/bond-monorepo',
  discord: 'https://discord.gg/bond',
  twitter: 'https://twitter.com/bond_protocol',
  
  // Wallet Connect
  walletConnect: {
    projectId: process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || '',
    appName: 'BOND Limit Orders',
    appDescription: 'Decentralized Limit Orders on Monad',
    appUrl: typeof window !== 'undefined' ? window.location.origin : 'https://bond-limit-order.app',
    appIcon: typeof window !== 'undefined' ? `${window.location.origin}/logo.png` : 'https://bond-limit-order.app/logo.png'
  }
} as const

// Type-safe way to get links
export type LinkCategory = keyof typeof links
export type UniswapEndpoint = keyof typeof links.uniswap
export type WalletConnectConfig = keyof typeof links.walletConnect
