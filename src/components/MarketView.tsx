'use client'

import { formatPrice } from '@/lib/format'
import { TrendingUp, ExternalLink, RefreshCw } from 'lucide-react'
import { useState, useEffect } from 'react'
import { getPoolPriceHistory, PriceHistoryPoint, getBestPool } from '@/lib/uniswap'

interface Token {
  address: string
  symbol: string
  name: string
  decimals: number
}

interface MarketViewProps {
  tokenIn?: Token
  tokenOut?: Token
  currentPrice?: number
  targetPrice?: number
  poolInfo?: {
    fee: number
    poolAddress: string
  }
  onPriceUpdate?: (newPrice: number, newPoolInfo?: { fee: number; poolAddress: string }) => void
}

export function MarketView({ tokenIn, tokenOut, currentPrice = 0, targetPrice = 0, poolInfo, onPriceUpdate }: MarketViewProps) {
  const [priceHistory, setPriceHistory] = useState<PriceHistoryPoint[]>([])
  const [priceChange24h, setPriceChange24h] = useState<number>(0)
  const [selectedTimeframe, setSelectedTimeframe] = useState<'1DAY' | '7DAY' | 'ALL'>('1DAY')
  const [isLoadingChart, setIsLoadingChart] = useState<boolean>(false)
  const [hoveredPoint, setHoveredPoint] = useState<{price: number, timestamp: number, x: number, y: number} | null>(null)
  const explorerBase = (process.env.NEXT_PUBLIC_EXPLORER_URL || '').replace(/\/$/, '')

  // Get real price history from Uniswap GraphQL
  useEffect(() => {
    if (poolInfo?.poolAddress && tokenIn && tokenOut && tokenOut.address !== 'placeholder') {
      console.log(`📊 MarketView: Getting real price history for pool ${poolInfo.poolAddress}`)
      
      const fetchPriceHistory = async () => {
        setIsLoadingChart(true)
        try {
          // Map our timeframes to GraphQL duration
          const gqlDuration = selectedTimeframe === '1DAY' ? 'DAY' : selectedTimeframe === '7DAY' ? 'WEEK' : 'YEAR'
          const result = await getPoolPriceHistory(poolInfo.poolAddress, gqlDuration)
          
          if (result?.priceHistory && result.priceHistory.length > 0) {
            console.log(`📊 Got ${result.priceHistory.length} price points from API`)
            
            // Slice data to show only relevant time period
            let displayData = result.priceHistory
            if (selectedTimeframe === '1DAY') {
              // 1 Day: เอา 6 points ล่าสุด (24 ชั่วโมง / 4 ชั่วโมง = 6 จุด)
              displayData = result.priceHistory.slice(-6)
              console.log(`📊 1DAY: Taking last 6 points from ${result.priceHistory.length} total`)
            } else if (selectedTimeframe === '7DAY') {
              // 7 Days: คำนวณจาก data จริงที่มี แทนที่จะเดา
              // หา points ที่อยู่ใน 7 วันล่าสุด
              const now = Date.now() / 1000
              const sevenDaysAgo = now - (7 * 24 * 60 * 60)
              displayData = result.priceHistory.filter(p => p.timestamp >= sevenDaysAgo)
              console.log(`📊 7DAY: Found ${displayData.length} points in last 7 days from ${result.priceHistory.length} total`)
            }
            // ALL: แสดงทั้งหมดที่มี
            
            console.log(`📊 Showing ${displayData.length} points for ${selectedTimeframe}`)
            setPriceHistory(displayData)
            
            // Calculate change using token1Price consistently
            const prices = displayData.map(p => p.token1Price)
            
            const firstPrice = prices[0]
            const lastPrice = prices[prices.length - 1]
            const change24h = ((lastPrice - firstPrice) / firstPrice) * 100
            setPriceChange24h(change24h)
            
            console.log(`📊 Price change calculation (token1Price): ${firstPrice.toFixed(6)} → ${lastPrice.toFixed(6)} = ${change24h.toFixed(2)}%`)
          } else {
            console.log(`⚠️ No price history data available`)
            setPriceHistory([])
            setPriceChange24h(0)
          }
        } catch (error) {
          console.error('❌ Failed to fetch price history:', error)
          setPriceHistory([])
          setPriceChange24h(0)
        } finally {
          setIsLoadingChart(false)
        }
      }
      
      fetchPriceHistory()
    } else {
      setPriceHistory([])
      setPriceChange24h(0)
    }
  }, [poolInfo?.poolAddress, selectedTimeframe, tokenIn, tokenOut])

  // Use props directly (no more API calls here)
  const displayCurrentPrice = currentPrice || 0
  const displayTargetPrice = targetPrice || 0
  
  // Calculate price difference (only if both prices are valid)
  const priceDiff = displayTargetPrice > 0 && displayCurrentPrice > 0 
    ? displayTargetPrice - displayCurrentPrice 
    : 0
  const pricePercent = displayCurrentPrice > 0 && displayTargetPrice > 0
    ? (priceDiff / displayCurrentPrice) * 100 
    : 0

  // Manual refresh function
  const handleRefresh = async () => {
    if (!poolInfo?.poolAddress || !tokenIn || !tokenOut || tokenOut.address === 'placeholder') {
      return
    }

    console.log('🔄 Manual refresh triggered - fetching both price history and current quote')
    setIsLoadingChart(true)
    
    try {
      // 1. Fetch fresh current price and pool info via getBestPool
      console.log(`💰 Refreshing current price for ${tokenIn.symbol}/${tokenOut.symbol}`)
      const { feeTier, pool, marketPrice: freshCurrentPrice } = await getBestPool(
        tokenIn.address,
        tokenOut.address,
        tokenIn.decimals,
        tokenOut.decimals
      )
      
      if (freshCurrentPrice && onPriceUpdate) {
        console.log(`✅ Got fresh current price: ${freshCurrentPrice}`)
        const freshPoolInfo = feeTier && pool ? { fee: feeTier, poolAddress: pool } : undefined
        onPriceUpdate(freshCurrentPrice, freshPoolInfo)
      }
      
      // 2. Fetch fresh price history
      const gqlDuration = selectedTimeframe === '1DAY' ? 'DAY' : selectedTimeframe === '7DAY' ? 'WEEK' : 'YEAR'
      const result = await getPoolPriceHistory(poolInfo.poolAddress, gqlDuration)
      
      if (result?.priceHistory && result.priceHistory.length > 0) {
        // Same logic as useEffect
        let displayData = result.priceHistory
        if (selectedTimeframe === '1DAY') {
          displayData = result.priceHistory.slice(-6)
        } else if (selectedTimeframe === '7DAY') {
          const now = Date.now() / 1000
          const sevenDaysAgo = now - (7 * 24 * 60 * 60)
          displayData = result.priceHistory.filter(p => p.timestamp >= sevenDaysAgo)
        }
        
        setPriceHistory(displayData)
        
        const prices = displayData.map(p => p.token1Price)
        const firstPrice = prices[0]
        const lastPrice = prices[prices.length - 1]
        const change24h = ((lastPrice - firstPrice) / firstPrice) * 100
        setPriceChange24h(change24h)
        
        console.log(`✅ Refreshed price history: ${displayData.length} points`)
      }
    } catch (error) {
      console.error('❌ Failed to refresh price data:', error)
    } finally {
      setIsLoadingChart(false)
    }
  }

  return (
    <div className="bg-white rounded-2xl p-6 border border-gray-200 shadow-lg">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-semibold text-gray-900">Market</h2>
        <button
          onClick={handleRefresh}
          disabled={isLoadingChart}
          className="p-2 rounded-lg hover:bg-gray-100 text-gray-600 hover:text-gray-900 transition-colors disabled:opacity-50"
          title="Refresh price data"
        >
          <RefreshCw className={`w-4 h-4 ${isLoadingChart ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Current Pair */}
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-2">
          <span className="text-2xl font-bold text-gray-900">
            {tokenIn?.symbol || 'MON'} / {tokenOut?.symbol === 'Select Token' ? 'Select Token' : tokenOut?.symbol || 'Token'}
          </span>
        </div>
        <div className="text-sm text-gray-700">
          {poolInfo ? (
            <span>
              Pool Fee: {(poolInfo.fee / 10000).toFixed(2)}% 
                <div className="text-sm text-gray-700">
                Pool Contract: <span className="font-mono">{poolInfo.poolAddress}</span>
                </div>
            </span>
          ) : (
            tokenOut?.address === 'placeholder' ? 'Select a token to view market data' :
            'Select Tokens to view market data'
          )}
        </div>
      </div>

      {/* Price Display */}
      <div className="space-y-4 mb-6">
        {/* Current Price */}
        <div className="flex items-center justify-between p-4 bg-gray-50 rounded-lg border border-gray-200">
          <div>
            <div className="text-sm text-gray-700">Current Price</div>
            <div className="text-xl font-semibold text-gray-900">
              {displayCurrentPrice > 0 ? formatPrice(displayCurrentPrice) : 
               tokenOut?.address === 'placeholder' ? '--' : 'No price data'}
            </div>
          </div>
          {displayCurrentPrice > 0 && (
            <div className={`flex items-center gap-1 ${priceChange24h >= 0 ? 'text-green-600' : 'text-red-600'}`}>
              <TrendingUp className={`w-4 h-4 ${priceChange24h < 0 ? 'rotate-180' : ''}`} />
              <span className="text-sm font-medium">
                {priceChange24h >= 0 ? '+' : ''}{priceChange24h.toFixed(2)}%
              </span>
            </div>
          )}
        </div>

        {/* Target Price */}
        {displayTargetPrice > 0 && displayCurrentPrice > 0 && (
          <div className="flex items-center justify-between p-4 bg-primary-50 rounded-lg border-2 border-primary-200">
            <div>
              <div className="text-sm text-primary-700 font-medium">Target Price</div>
              <div className="text-xl font-semibold text-primary-800">{formatPrice(displayTargetPrice)}</div>
            </div>
            <div className="text-right">
              <div className="text-sm text-primary-700 font-medium">
                {priceDiff > 0 ? '+' : ''}{formatPrice(Math.abs(priceDiff))}
              </div>
              <div className="text-sm text-primary-700">
                ({pricePercent > 0 ? '+' : ''}{pricePercent.toFixed(2)}%)
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Price Chart */}
      <div className="bg-gray-50 rounded-lg p-4 border border-gray-200">
        <div className="flex items-center justify-between mb-3">
          <div className="text-sm text-gray-700 font-medium">Price Chart</div>
          
          {/* Timeframe Selector */}
          <div className="flex gap-2">
            {(['1DAY', '7DAY', 'ALL'] as const).map((timeframe) => (
              <button
                key={timeframe}
                onClick={() => setSelectedTimeframe(timeframe)}
                className={`px-3 py-1.5 text-sm rounded-lg font-medium transition-all ${
                  selectedTimeframe === timeframe
                    ? 'bg-blue-500 text-white shadow-md'
                    : 'bg-white text-gray-700 hover:bg-blue-50 border border-gray-200'
                }`}
              >
                {timeframe === '1DAY' ? '1 Day' : timeframe === '7DAY' ? '7 Days' : 'All Time'}
              </button>
            ))}
          </div>
        </div>

        {isLoadingChart ? (
          <div className="h-32 flex items-center justify-center">
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 border-2 border-gray-300 border-t-blue-500 rounded-full animate-spin"></div>
              <span className="text-sm text-gray-600">Loading chart...</span>
            </div>
          </div>
        ) : priceHistory.length > 0 ? (
          <div 
            className="h-32 relative bg-white rounded-md p-3 border border-gray-100"
            onMouseLeave={() => setHoveredPoint(null)}
          >
            {/* Simple line chart like CoinMarketCap */}
            <svg className="w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none">
              {(() => {
                // GraphQL price history should be used directly (already normalized)
                // Just use token1Price since that matches our current price calculation
                const prices = priceHistory.map(p => p.token1Price)
                
                console.log(`📊 Using token1Price directly from GraphQL`)
                console.log(`📊 Price range: ${Math.min(...prices).toFixed(8)} - ${Math.max(...prices).toFixed(8)}`)
                console.log(`📊 Current market price for comparison: ${currentPrice}`)
                console.log(`📊 First few prices: ${prices.slice(0, 3).map(p => p.toFixed(6)).join(', ')}`)
                
                const minPrice = Math.min(...prices)
                const maxPrice = Math.max(...prices)
                
                // Determine if price is going up or down overall
                const firstPrice = prices[0]
                const lastPrice = prices[prices.length - 1]
                const isUpTrend = lastPrice >= firstPrice
                
                // Colors like CoinMarketCap
                const lineColor = isUpTrend ? "#16a34a" : "#dc2626" // green-600 : red-600
                const gradientColor = isUpTrend ? "#16a34a" : "#dc2626"
                
                const points = priceHistory.map((point, i) => {
                  const actualPrice = point.token1Price // Use token1Price consistently
                  const x = (i / Math.max(1, priceHistory.length - 1)) * 100
                  const normalizedPrice = maxPrice > minPrice 
                    ? ((actualPrice - minPrice) / (maxPrice - minPrice))
                    : 0.5
                  const y = 5 + (1 - normalizedPrice) * 90 // 5% padding top/bottom
                  return { x, y, price: actualPrice, timestamp: point.timestamp, id: point.id }
                })
                
                const pathD = points.length > 1 
                  ? `M ${points[0].x},${points[0].y} ` + points.slice(1).map(p => `L ${p.x},${p.y}`).join(' ')
                  : `M 50,50`
                
                // Area fill path
                const areaPath = points.length > 1
                  ? `${pathD} L 100,95 L 0,95 Z`
                  : `M 50,50 L 50,95 Z`
                
                return (
                  <>
                    <defs>
                      <linearGradient id="dynamicGradient" x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor={gradientColor} stopOpacity="0.2" />
                        <stop offset="100%" stopColor={gradientColor} stopOpacity="0.02" />
                      </linearGradient>
                    </defs>
                    
                    {/* Area fill */}
                    <path
                      d={areaPath}
                      fill="url(#dynamicGradient)"
                    />
                    
                    {/* Price line */}
                    <path
                      d={pathD}
                      stroke={lineColor}
                      strokeWidth="2"
                      fill="none"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                    />
                    
                    {/* Invisible hover areas */}
                    {points.map((point, i) => {
                      return (
                        <g key={point.id}>
                          {/* Invisible hover area */}
                          <rect
                            x={Math.max(0, point.x - 2)}
                            y="0"
                            width="4"
                            height="100"
                            fill="transparent"
                            className="cursor-crosshair"
                            onMouseEnter={() => setHoveredPoint({
                              price: point.price,
                              timestamp: point.timestamp,
                              x: point.x,
                              y: point.y
                            })}
                          />
                          {/* Hover point (show only when hovered) */}
                          {hoveredPoint?.timestamp === point.timestamp && (
                            <circle
                              cx={point.x}
                              cy={point.y}
                              r="3"
                              fill={lineColor}
                              stroke="white"
                              strokeWidth="2"
                              className="pointer-events-none"
                            />
                          )}
                        </g>
                      )
                    })}
                  </>
                )
              })()}
            </svg>
            
            {/* Floating price tooltip */}
            {hoveredPoint && (
              <div 
                className="absolute pointer-events-none z-10 bg-gray-900 text-white text-xs rounded-md px-2 py-1.5 shadow-lg"
                style={{
                  left: `${hoveredPoint.x}%`,
                  top: `${Math.max(0, hoveredPoint.y - 15)}%`,
                  transform: hoveredPoint.x > 80 ? 'translateX(-100%)' : hoveredPoint.x < 20 ? 'translateX(0%)' : 'translateX(-50%)'
                }}
              >
                <div className="font-medium">
                  {(() => {
                    const tokenInDecimals = tokenIn?.decimals || 18
                    const tokenOutDecimals = tokenOut?.decimals || 18
                    const decimalAdjustment = Math.pow(10, tokenOutDecimals - tokenInDecimals)
                    const adjustedPrice = hoveredPoint.price * decimalAdjustment
                    return formatPrice(adjustedPrice)
                  })()} {tokenOut?.symbol}
                </div>
                <div className="text-gray-300 text-xs">
                  {new Date(hoveredPoint.timestamp * 1000).toLocaleDateString()}
                  {selectedTimeframe === '1DAY' && (
                    <span> {new Date(hoveredPoint.timestamp * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="h-32 flex items-center justify-center">
            <div className="text-center text-gray-600">
              {tokenOut?.address === 'placeholder' ? 
                'Select tokens to view price chart' :
                poolInfo ? 'No price history available for this pool' : 'Pool data not available'
              }
            </div>
          </div>
        )}
        
        {/* Chart legend */}
        {priceHistory.length > 0 && (
          <div className="mt-2 text-xs text-gray-600 space-y-1">
            <div className="flex justify-between">
              {(() => {
                // Use token1Price consistently like the chart
                const prices = priceHistory.map(p => p.token1Price)
                const minPrice = Math.min(...prices)
                const maxPrice = Math.max(...prices)

                // Align legend scale with the current price shown
                // so Low/High use the same units/decimals as Current Price
                const lastSeriesPrice = prices[prices.length - 1] || 0
                const scale = (displayCurrentPrice > 0 && lastSeriesPrice > 0)
                  ? (displayCurrentPrice / lastSeriesPrice)
                  : 1
                const adjustedMinPrice = minPrice * scale
                const adjustedMaxPrice = maxPrice * scale
                
                return (
                  <>
                    <span>Low: {formatPrice(adjustedMinPrice)}</span>
                    <span>High: {formatPrice(adjustedMaxPrice)}</span>
                  </>
                )
              })()}
            </div>
            <div className="flex justify-between">
              <span>From: {new Date(priceHistory[0].timestamp * 1000).toLocaleDateString()}</span>
              <span>To: {new Date(priceHistory[priceHistory.length - 1].timestamp * 1000).toLocaleDateString()}</span>
            </div>
            <div className="text-center">
              {selectedTimeframe === '1DAY' 
                ? `Last 24 hours`
                : selectedTimeframe === '7DAY'
                ? `Last 7 days`
                : `All available data`
              }
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
