import { defaultWagmiConfig } from '@web3modal/wagmi/react/config'
import { cookieStorage, createStorage } from 'wagmi'
import { defineChain, type Chain } from 'viem'
import { mainnet, sepolia } from 'wagmi/chains'
import { links } from './links'

// Get config from environment variables  
const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PID || 'demo-project-id'
const chainId = parseInt(process.env.NEXT_PUBLIC_CHAIN_ID || '10143', 10)
const rpcUrl = links.rpc

// Define Monad testnet
export const monadTestnet = defineChain({
  id: 10143,
  name: 'Monad Testnet',
  network: 'monad-testnet',
  nativeCurrency: {
    decimals: 18,
    name: 'MON',
    symbol: 'MON',
  },
  rpcUrls: {
    default: {
      http: [rpcUrl],
    },
    public: {
      http: [rpcUrl],
    },
  },
  blockExplorers: {
    default: { name: 'Monad Explorer', url: links.explorer },
  },
})

// Supported chains (include Monad Testnet + Sepolia fallback)
const chains = [monadTestnet, sepolia] as const satisfies readonly [Chain, ...Chain[]]

// Create wagmi config
export const config = defaultWagmiConfig({
  chains,
  projectId,
  metadata: {
    name: 'BOND Limit Order',
    description: 'Decentralized Limit Orders on Monad',
    url: links.walletConnect.appUrl,
    icons: [typeof window !== 'undefined' ? `${window.location.origin}/bond-logo.svg` : '/bond-logo.svg']
  },
  ssr: true,
  storage: createStorage({
    storage: cookieStorage
  }),
})
