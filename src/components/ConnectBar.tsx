'use client'

import { useAccount, useDisconnect } from 'wagmi'
import { useWeb3Modal } from '@web3modal/wagmi/react'
import { formatAddress } from '@/lib/format'
import { Button } from './ui/Button'

export function ConnectBar() {
  const { address, isConnected } = useAccount()
  const { disconnect } = useDisconnect()
  const { open } = useWeb3Modal()

  if (!isConnected) {
    return (
      <div className="flex justify-end">
        <Button
          onClick={() => open()}
          variant="primary"
          size="md"
        >
          Connect Wallet
        </Button>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-4">
      <div className="flex items-center gap-2 px-3 py-2 bg-white rounded-lg shadow-md border border-gray-200">
        <div className="w-2 h-2 bg-green-500 rounded-full"></div>
        <span className="text-sm font-medium text-gray-900">
          {formatAddress(address || '')}
        </span>
      </div>
      
      <Button
        variant="outline"
        size="sm"
        onClick={() => disconnect()}
      >
        Disconnect
      </Button>
    </div>
  )
}
