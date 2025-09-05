'use client'

import { ReactNode, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { WagmiProvider } from 'wagmi'
import { createWeb3Modal } from '@web3modal/wagmi/react'
import { config } from '@/lib/wagmi'
import { ToastContainer, ToastProps } from '@/components/ui/Toast'

// Get project ID from environment - use demo project if not set
const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PID || 'demo-project-id'

// Create Web3Modal with fallback
createWeb3Modal({
  wagmiConfig: config,
  projectId,
  enableAnalytics: false,
  enableOnramp: false,
  themeMode: 'light',
  themeVariables: {
    '--w3m-accent': '#8fcef8',
    '--w3m-border-radius-master': '12px',
  },
  featuredWalletIds: [
    'c57ca95b47569778a828d19178114f4db188b89b763c899ba0be274e97267d96', // MetaMask
    '4622a2b2d6af1c9844944291e5e7351a6aa24cd7b23099efac1b2fd875da31a0', // Trust Wallet
  ]
})

interface ProvidersProps {
  children: ReactNode
}

export function Providers({ children }: ProvidersProps) {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        retry: 2,
        staleTime: 60_000, // 1 minute default stale time
        refetchOnWindowFocus: false, // หยุด refetch เมื่อ focus window
        refetchOnReconnect: false, // หยุด refetch เมื่อ reconnect internet
        refetchInterval: false, // หยุด background polling
        refetchOnMount: false, // หยุด refetch เมื่อ component mount
      },
    },
  }))

  // Toast state
  const [toasts, setToasts] = useState<ToastProps[]>([])

  const addToast = (toast: Omit<ToastProps, 'id' | 'onClose'>) => {
    const id = Math.random().toString(36).substr(2, 9)
    setToasts(prev => [...prev, { ...toast, id, onClose: removeToast }])
  }

  const removeToast = (id: string) => {
    setToasts(prev => prev.filter(toast => toast.id !== id))
  }

  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        {children}
        <ToastContainer toasts={toasts} onRemoveToast={removeToast} />
      </QueryClientProvider>
    </WagmiProvider>
  )
}
