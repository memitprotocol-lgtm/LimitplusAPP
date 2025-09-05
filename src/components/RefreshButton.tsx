'use client'

import { Button } from './ui/Button'
import { RefreshCw } from 'lucide-react'

interface RefreshButtonProps {
  onRefresh: () => void
  isLoading?: boolean
}

export function RefreshButton({ onRefresh, isLoading }: RefreshButtonProps) {
  return (
    <Button
      variant="ghost" 
      size="sm"
      onClick={onRefresh}
      disabled={isLoading}
      className="text-white/80 hover:text-white hover:bg-white/10"
    >
      <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
    </Button>
  )
}
