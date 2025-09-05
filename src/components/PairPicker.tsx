'use client'

import React, { useState, useEffect } from 'react'
import { ArrowUpDown } from 'lucide-react'
import { Button } from './ui/Button'

interface Token {
  address: string
  symbol: string
  name: string
  decimals: number
  balance?: string
}

interface PairPickerProps {
  sellToken: Token | null
  buyToken: Token | null
  onSwap: () => void
}

export function PairPicker({ sellToken, buyToken, onSwap }: PairPickerProps) {
  const formatBalance = (balance?: string, decimals?: number) => {
    if (!balance || !decimals) return '0'
    const value = parseFloat(balance) / Math.pow(10, decimals)
    return value.toFixed(4)
  }

  const TokenDisplay = ({ token, type }: { token: Token | null, type: 'sell' | 'buy' }) => (
    <div className="flex flex-col">
      <span className="text-xs text-gray-500 mb-1 capitalize">{type}</span>
      {token ? (
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 bg-primary-400 rounded-full flex items-center justify-center">
            <span className="text-xs font-bold text-white">{token.symbol.charAt(0)}</span>
          </div>
          <div>
            <div className="font-semibold text-gray-900">{token.symbol}</div>
            {token.balance && (
              <div className="text-xs text-gray-600">
                Balance: {formatBalance(token.balance, token.decimals)}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="text-gray-400 text-sm">Select token</div>
      )}
    </div>
  )

  return (
    <div className="bg-white rounded-xl p-4 border border-gray-200">
      <div className="flex items-center justify-between">
        {/* Sell Token */}
        <TokenDisplay token={sellToken} type="sell" />

        {/* Swap Button */}
        <Button
          onClick={onSwap}
          variant="ghost"
          size="sm"
          className="p-2 hover:bg-gray-100 rounded-full mx-4"
        >
          <ArrowUpDown className="w-4 h-4" />
        </Button>

        {/* Buy Token */}
        <TokenDisplay token={buyToken} type="buy" />
      </div>

      {/* Trading Pair Summary */}
      {sellToken && buyToken && (
        <div className="mt-3 text-center text-sm text-gray-600">
          {sellToken.symbol} → {buyToken.symbol}
        </div>
      )}
    </div>
  )
}
