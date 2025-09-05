'use client'

import React, { useState } from 'react'
import { ConnectBar } from '@/components/ConnectBar'
import { MarketView } from '@/components/MarketView'
import { OrderForm } from '@/components/OrderForm'
import { OrdersList } from '@/components/OrdersList'
import { BondLogo } from '@/components/BondLogo'
import { links } from '@/lib/links'

interface Token {
  address: string
  symbol: string
  name: string
  decimals: number
}

export default function HomePage() {
  const [selectedTokens, setSelectedTokens] = useState<{sellToken?: Token, buyToken?: Token}>({})
  const [currentMarketPrice, setCurrentMarketPrice] = useState<number>(0)
  const [targetPrice, setTargetPrice] = useState<number>(0)
  const [poolInfo, setPoolInfo] = useState<{fee: number; poolAddress: string} | undefined>()

  const handleOrderPlaced = () => {
    // Refresh orders list or show success toast
    console.log('Order placed successfully!')
  }

  const handleTokensChanged = (
    sellToken: Token, 
    buyToken: Token, 
    marketPrice?: number, 
    targetPriceValue?: number,
    poolData?: { fee: number; poolAddress: string }
  ) => {
    console.log('📡 HomePage: Tokens changed', { sellToken: sellToken.symbol, buyToken: buyToken.symbol, marketPrice })
    setSelectedTokens({ sellToken, buyToken })
    if (marketPrice) setCurrentMarketPrice(marketPrice)
    if (targetPriceValue) setTargetPrice(targetPriceValue)
    if (poolData) setPoolInfo(poolData)
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <BondLogo size="md" />
          <div>
            <h1 className="text-2xl font-bold text-white">Limit Order</h1>
            <p className="text-white/80">Decentralized limit orders on Monad</p>
          </div>
        </div>
        <ConnectBar />
      </header>

      {/* Main Content */}
      <main className="grid gap-6 desktop:grid-cols-2">
        {/* Left Column - Combined Trading Panel */}
        <div className="space-y-6">
          <div className="hidden desktop:block">
            <OrderForm 
              onOrderPlaced={handleOrderPlaced}
              onTokensChanged={handleTokensChanged}
              externalMarketPrice={currentMarketPrice}
              externalPoolInfo={poolInfo}
            />
          </div>
        </div>

        {/* Right Column - Market Data and Orders */}
        <div className="space-y-6">
          <MarketView 
            tokenIn={selectedTokens.sellToken}
            tokenOut={selectedTokens.buyToken}
            currentPrice={currentMarketPrice}
            targetPrice={targetPrice}
            poolInfo={poolInfo}
            onPriceUpdate={(newPrice, newPoolInfo) => {
              console.log(`📡 MarketView price update: ${newPrice}`, newPoolInfo)
              setCurrentMarketPrice(newPrice)
              if (newPoolInfo) {
                setPoolInfo(newPoolInfo)
              }
              // This will trigger OrderForm to update via externalMarketPrice/externalPoolInfo props
            }}
          />
          
          <div className="hidden desktop:block">
            <OrdersList />
          </div>
        </div>

        {/* Mobile/Tablet Layout - Full Width Components */}
        <div className="col-span-full space-y-6 desktop:hidden">
          <OrderForm 
            onOrderPlaced={handleOrderPlaced}
            onTokensChanged={handleTokensChanged}
            externalMarketPrice={currentMarketPrice}
            externalPoolInfo={poolInfo}
          />
          <OrdersList />
        </div>
      </main>

      {/* Footer */}
      <footer className="mt-12 py-6 border-t border-white/20">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between text-white/60 text-sm">
          <div className="flex items-center gap-2">
            <BondLogo size="sm" />
            <div>
              <p>BOND Limit Order v0.1.0</p>
              <p>Built for Monad Testnet</p>
            </div>
          </div>
          <div className="flex gap-4">
            <a href={links.docs} className="hover:text-white transition-colors">Docs</a>
            <a href={links.github} className="hover:text-white transition-colors">GitHub</a>
            <a href={links.discord} className="hover:text-white transition-colors">Discord</a>
          </div>
        </div>
      </footer>
    </div>
  )
}
