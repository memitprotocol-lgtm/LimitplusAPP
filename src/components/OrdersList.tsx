'use client'

import { useState, useEffect, useMemo, useRef } from 'react'
import { useAccount, useWriteContract, useWatchContractEvent, useReadContract, useWaitForTransactionReceipt, useReadContracts } from 'wagmi'
import { formatAddress, formatTokenAmount, formatTokenBalance } from '@/lib/format'
import { getTxUrl } from '@/lib/constants'
import { Button } from './ui/Button'
import { ExternalLink, X, Clock, CheckCircle, RefreshCw } from 'lucide-react'
import { MANAGER_ADDRESS } from '@/lib/constants'
import LimitOrderManagerABI from '@/abi/LimitOrderManager.json'

interface Order {
  id: bigint
  user: string
  tokenIn: string
  tokenOut: string
  amountIn: bigint
  targetPrice: bigint
  status: number // 0=Open, 1=Filled, 2=Cancelled
  tokenId: bigint
  createdAt: bigint
  collectedFees0: bigint
  collectedFees1: bigint
}

interface TokenInfo {
  symbol: string
  decimals: number
}

// ERC20 ABI for getting token info
const ERC20_ABI = [
  {
    type: 'function',
    name: 'symbol',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'string' }],
  },
  {
    type: 'function',
    name: 'decimals',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint8' }],
  },
] as const

// Position Manager ABI for checking if order is filled
const POSITION_MANAGER_ABI = [
  {
    type: 'function',
    name: 'positions',
    stateMutability: 'view',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [
      { name: 'nonce', type: 'uint96' },
      { name: 'operator', type: 'address' },
      { name: 'token0', type: 'address' },
      { name: 'token1', type: 'address' },
      { name: 'fee', type: 'uint24' },
      { name: 'tickLower', type: 'int24' },
      { name: 'tickUpper', type: 'int24' },
      { name: 'liquidity', type: 'uint128' },
      { name: 'feeGrowthInside0LastX128', type: 'uint256' },
      { name: 'feeGrowthInside1LastX128', type: 'uint256' },
      { name: 'tokensOwed0', type: 'uint128' },
      { name: 'tokensOwed1', type: 'uint128' }
    ]
  }
] as const

const POSITION_MANAGER_ADDRESS = '0x3dCc735C74F10FE2B9db2BB55C40fbBbf24490f7'

// Pool ABI for getting current tick
const POOL_ABI = [
  {
    type: 'function',
    name: 'slot0',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      { name: 'sqrtPriceX96', type: 'uint160' },
      { name: 'tick', type: 'int24' },
      { name: 'observationIndex', type: 'uint16' },
      { name: 'observationCardinality', type: 'uint16' },
      { name: 'observationCardinalityNext', type: 'uint16' },
      { name: 'feeProtocol', type: 'uint8' },
      { name: 'unlocked', type: 'bool' }
    ]
  }
] as const

export function OrdersList() {
  const { address, isConnected } = useAccount()
  const [orders, setOrders] = useState<Order[]>([])
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null)
  const [cancelSuccess, setCancelSuccess] = useState<string | null>(null)
  const [tokenInfoCache, setTokenInfoCache] = useState<Record<string, TokenInfo>>({})
  const [activeTab, setActiveTab] = useState<'active' | 'all'>('active')
  const [currentPage, setCurrentPage] = useState(1)
  const [executingOrderId, setExecutingOrderId] = useState<string | null>(null)
  const [executeSuccess, setExecuteSuccess] = useState<string | null>(null)
  const ORDERS_PER_PAGE = 10
  
  const { writeContract, data: hash, isPending, isError, isSuccess } = useWriteContract()
  
  const { isLoading: isConfirming, isSuccess: isConfirmed } = useWaitForTransactionReceipt({
    hash,
  })

  // Get user's order IDs from contract
  const { data: orderIds, refetch } = useReadContract({
    address: MANAGER_ADDRESS,
    abi: LimitOrderManagerABI,
    functionName: 'getUserOrders',
    args: [address],
    query: {
      enabled: isConnected && !!address && !!MANAGER_ADDRESS,
      // Reduce frequency to avoid rate limits
      refetchInterval: 60_000, // Refetch every 60 seconds only
      refetchOnWindowFocus: false, // Disable to reduce requests
      refetchOnReconnect: false,
      refetchOnMount: false,
      staleTime: 30_000, // 30 seconds cache
      gcTime: 300_000, // 5 minutes
    }
  }) as { data: bigint[] | undefined, refetch: () => void }

  // Stable key for orderIds to avoid rebuilding contracts when content identical
  const orderIdsKey = useMemo(() => (orderIds || []).map(String).join(','), [orderIds?.length, ...(orderIds || []).slice(0, 1)])

  // Create contracts for getting all order details (memoized by key)
  const orderContracts = useMemo(() => {
    const ids = orderIds || []
    if (ids.length === 0) return [] as any[]
    return ids.map((orderId) => ({
      address: MANAGER_ADDRESS as `0x${string}`,
      abi: LimitOrderManagerABI,
      functionName: 'getOrder' as const,
      args: [orderId],
    }))
  }, [orderIdsKey, MANAGER_ADDRESS])

  // Get all order details
  const { data: orderData, refetch: refetchOrderDetails } = useReadContracts({
    contracts: orderContracts as any,
    query: {
      enabled: orderContracts.length > 0,
      // Do initial fetch once; subsequent refresh via events/manual only
      refetchInterval: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: false,
      staleTime: 120_000,
      gcTime: 600_000,
      retry: 0,
    }
  })

  // Extract unique token addresses from processed orders (more stable)
  const uniqueTokens = useMemo(() => {
    const s = new Set<string>()
    for (const o of orders) {
      if (o?.tokenIn && o.tokenIn !== '0x0000000000000000000000000000000000000000') s.add(o.tokenIn.toLowerCase())
      if (o?.tokenOut && o.tokenOut !== '0x0000000000000000000000000000000000000000') s.add(o.tokenOut.toLowerCase())
    }
    return Array.from(s)
  }, [orders])

  // Create contracts for getting token info
  const tokenContracts = useMemo(() => uniqueTokens.flatMap(tokenAddress => [
    {
      address: tokenAddress as `0x${string}`,
      abi: ERC20_ABI,
      functionName: 'symbol' as const,
    },
    {
      address: tokenAddress as `0x${string}`,
      abi: ERC20_ABI,
      functionName: 'decimals' as const,
    }
  ]), [uniqueTokens])

  // Get token info
  const { data: tokenData, refetch: refetchTokenMeta } = useReadContracts({
    contracts: tokenContracts as any,
    query: {
      enabled: tokenContracts.length > 0,
      // token metadata rarely changes; cache long and avoid periodic refetch
      refetchInterval: false,
      staleTime: 600_000, // 10 minutes
      gcTime: 600_000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: false,
      retry: 0,
    }
  })

  // (moved) position reads after pagination; see below

  // Process token data into cache
  useEffect(() => {
    if (!tokenData || !uniqueTokens.length) return

    const newCache: Record<string, TokenInfo> = { ...tokenInfoCache }
    
    // Native token
    newCache['0x0000000000000000000000000000000000000000'] = { symbol: 'MON', decimals: 18 }

    uniqueTokens.forEach((tokenAddress, index) => {
      const symbolResult = tokenData[index * 2]
      const decimalsResult = tokenData[index * 2 + 1]
      
      if (symbolResult?.status === 'success' && decimalsResult?.status === 'success') {
        newCache[tokenAddress.toLowerCase()] = {
          symbol: symbolResult.result as string,
          decimals: Number(decimalsResult.result)
        }
      }
    })

    setTokenInfoCache(newCache)
  }, [tokenData, uniqueTokens])

  // Process orders (attach orderId from orderIds to the returned struct)
  useEffect(() => {
    if (!orderData) return

    const processedOrders: Order[] = (orderData as any[])
      .filter((r) => r.status === 'success' && r.result)
      .map((r, idx) => {
        const core = r.result as any
        return {
          id: orderIds?.[idx] ?? 0n,
          ...core,
        } as Order
      })

    // Only update state if content actually changed (prevent re-renders/refetch loops)
    const sig = (arr: Order[]) => arr.map(o => `${o.id}-${o.status}-${o.tokenId}-${o.tokenIn}-${o.tokenOut}-${o.amountIn}-${o.targetPrice}`).join('|')
    const nextSig = sig(processedOrders)
    const prevSig = sig(orders)
    if (nextSig !== prevSig) {
      setOrders(processedOrders)
    }
  }, [orderData, orderIds, orders])

  // Debug logging
  useEffect(() => {
    console.log('📋 OrdersList Debug:')
    console.log('  isConnected:', isConnected)
    console.log('  address:', address)
    console.log('  MANAGER_ADDRESS:', MANAGER_ADDRESS)
    console.log('  orderIds:', orderIds)
    console.log('  orderData:', orderData)
    console.log('  orders.length:', orders.length)
  }, [isConnected, address, MANAGER_ADDRESS, orderIds, orderData, orders])

  // Debounced refetch to prevent spam
  const debouncedRefetch = useRef<NodeJS.Timeout>()
  const didInitialFetchRef = useRef<boolean>(false)
  const triggerRefetch = () => {
    // Throttle event-driven refresh to avoid spam
    if (debouncedRefetch.current) {
      clearTimeout(debouncedRefetch.current)
    }
    debouncedRefetch.current = setTimeout(() => {
      console.log('🔄 Event-driven refetch')
      refetch()
      refetchOrderDetails?.()
      refetchTokenMeta?.()
      refetchPagePositions?.()
    }, 1000) // batch within 1s
  }

  // Trigger initial reads once after mount when enabled
  useEffect(() => {
    if (didInitialFetchRef.current) return
    if (isConnected && address && MANAGER_ADDRESS) {
      didInitialFetchRef.current = true
      setTimeout(() => {
        refetch()
        refetchOrderDetails?.()
        refetchTokenMeta?.()
        refetchPagePositions?.()
      }, 0)
    }
  }, [isConnected, address, MANAGER_ADDRESS])

  // Listen for OrderPlaced events to refresh orders
  useWatchContractEvent({
    address: MANAGER_ADDRESS,
    abi: LimitOrderManagerABI,
    eventName: 'OrderPlaced',
    onLogs(logs) {
      console.log('📋 OrderPlaced event detected, refreshing orders...')
      triggerRefetch()
    },
    enabled: isConnected && !!MANAGER_ADDRESS,
  })

  // Listen for OrderCancelled events
  useWatchContractEvent({
    address: MANAGER_ADDRESS,
    abi: LimitOrderManagerABI,
    eventName: 'OrderCancelled',
    onLogs(logs) {
      console.log('📋 OrderCancelled event detected, updating orders...')
      logs.forEach((log: any) => {
        const orderId = log.args?.id?.toString()
        if (orderId) {
          // Immediately update order status in local state
          setOrders(prevOrders => 
            prevOrders.map(order => 
              order.id.toString() === orderId 
                ? { ...order, status: 2 } // Set status to Cancelled (2)
                : order
            )
          )
        }
      })
      triggerRefetch()
    },
    enabled: isConnected && !!MANAGER_ADDRESS,
  })

  // Filter orders based on active tab
  const filteredOrders = useMemo(() => {
    if (activeTab === 'active') {
      return orders.filter(order => order.status === 0) // Only Open orders
    }
    return orders // All orders
  }, [orders, activeTab])

  // Paginate filtered orders
  const paginatedOrders = useMemo(() => {
    const startIndex = (currentPage - 1) * ORDERS_PER_PAGE
    const endIndex = startIndex + ORDERS_PER_PAGE
    return filteredOrders.slice(startIndex, endIndex)
  }, [filteredOrders, currentPage, ORDERS_PER_PAGE])

  // Build position reads only for orders shown on current page
  const pagePositionContracts = useMemo(() => {
    const page = paginatedOrders
      .filter(order => order.status === 0 && order.tokenId)
      .map(order => ({
        address: POSITION_MANAGER_ADDRESS as `0x${string}`,
        abi: POSITION_MANAGER_ABI,
        functionName: 'positions' as const,
        args: [order.tokenId],
      }))
    return page
  }, [paginatedOrders])

  const { data: pagePositionData, refetch: refetchPagePositions } = useReadContracts({
    contracts: pagePositionContracts as any,
    query: {
      enabled: pagePositionContracts.length > 0,
      refetchInterval: false, // no auto refetch
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
      refetchOnMount: false,
      staleTime: 60_000,
      gcTime: 300_000,
      retry: 0,
    }
  })

  // Count orders by status and calculate pagination
  const orderCounts = useMemo(() => {
    const active = orders.filter(order => order.status === 0).length
    const total = orders.length
    const totalPages = Math.ceil(filteredOrders.length / ORDERS_PER_PAGE)
    return { active, total, totalPages }
  }, [orders, filteredOrders.length, ORDERS_PER_PAGE])

  // Reset to page 1 when switching tabs
  useEffect(() => {
    setCurrentPage(1)
  }, [activeTab])

  // Format timestamp
  const formatTimestamp = (timestamp: bigint) => {
    const date = new Date(Number(timestamp) * 1000)
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  // Check if order is filled by looking at position data
  const getOrderFillStatus = (order: Order): 'active' | 'filled' | 'ready' => {
    if (order.status !== 0) return 'active' // Only check open orders
    
    const openOrdersOnPage = paginatedOrders.filter(o => o.status === 0 && o.tokenId)
    const orderIndex = openOrdersOnPage.findIndex(o => o.id === order.id)
    
    if (orderIndex === -1 || !pagePositionData?.[orderIndex]) {
      console.log(`🔍 Order ${order.id}: No position data available (index: ${orderIndex})`)
      return 'active'
    }
    
    const positionResult = pagePositionData[orderIndex]
    if (positionResult.status !== 'success') {
      console.log(`🔍 Order ${order.id}: Position query failed:`, positionResult.error)
      
      // Check if it's "Invalid token ID" error - means position was burned/collected
      const errorMsg = positionResult.error?.message || positionResult.error?.toString() || ''
      if (errorMsg.includes('Invalid token ID')) {
        console.warn(`⚠️ Order ${order.id}: Position NFT ${order.tokenId} not found (burned/collected?)`)
        console.info(`🔍 This likely means the order was filled and position was collected`)
        return 'filled' // Position NFT gone = order was filled and collected
      }
      
      return 'active'
    }
    
    const position = positionResult.result as any
    const [, , token0, token1, fee, tickLower, tickUpper, liquidity, , , tokensOwed0, tokensOwed1] = position
    
    console.log(`🔍 Order ${order.id} Position Status:`)
    console.log(`  TokenId: ${order.tokenId}`)
    console.log(`  Fee Tier: ${fee}`)
    console.log(`  Tick Range: ${tickLower} to ${tickUpper}`)
    console.log(`  Liquidity: ${liquidity}`)
    console.log(`  TokensOwed0: ${tokensOwed0}`)
    console.log(`  TokensOwed1: ${tokensOwed1}`)
    
    // Omit pool debug to avoid extra RPCs
    
    // Order is filled if:
    // 1) price is in range (ready to be swapped)
    // OR 2) liquidity = 0 (already swapped)
    // OR 3) there are tokens owed (fees or partial fills)
    // Determine fill status based on position state
    const hasTokensOwed = tokensOwed0 > 0n || tokensOwed1 > 0n
    const liquidityGone = liquidity === 0n
    
    if (hasTokensOwed) {
      console.log(`✅ Order ${order.id} READY to collect fees:`)
      console.log(`  TokensOwed0: ${tokensOwed0}`)
      console.log(`  TokensOwed1: ${tokensOwed1}`)
      return 'ready' // Has fees to collect
    }
    
    if (liquidityGone) {
      console.log(`✅ Order ${order.id} FILLED (liquidity consumed):`)
      console.log(`  Liquidity: ${liquidity}`)
      return 'filled' // Order completely filled
    }
    
    return 'active' // Still waiting
  }

  // Handle transaction success
  useEffect(() => {
    if (isConfirmed && (cancellingOrderId || executingOrderId)) {
      if (cancellingOrderId) {
        console.log('✅ Order cancelled successfully')
        setCancelSuccess(cancellingOrderId)
        setCancellingOrderId(null)
        
        // Immediately update order status in local state
        setOrders(prevOrders => 
          prevOrders.map(order => 
            order.id.toString() === cancellingOrderId 
              ? { ...order, status: 2 } // Set status to Cancelled (2)
              : order
          )
        )
        
        // Hide success message after 3 seconds
        setTimeout(() => {
          setCancelSuccess(null)
        }, 3000)
      }
      
      if (executingOrderId) {
        console.log('✅ Order executed successfully')
        setExecuteSuccess(executingOrderId)
        setExecutingOrderId(null)
        
        // Immediately update order status in local state
        setOrders(prevOrders => 
          prevOrders.map(order => 
            order.id.toString() === executingOrderId 
              ? { ...order, status: 1 } // Set status to Filled (1)
              : order
          )
        )
        
        // Hide success message after 3 seconds
        setTimeout(() => {
          setExecuteSuccess(null)
        }, 3000)
      }
      
      // Refetch from blockchain to ensure consistency
      setTimeout(() => {
        refetch()
      }, 1000)
    }
  }, [isConfirmed, cancellingOrderId, executingOrderId, refetch])



  // Handle cancel error
  useEffect(() => {
    if (isError && cancellingOrderId) {
      console.log('❌ Order cancellation failed')
      setCancellingOrderId(null)
    }
  }, [isError, cancellingOrderId])

  // Debounced refetch to avoid spamming when multiple logs arrive at once
  const refetchTimerRef = useRef<number | null>(null)
  const lastEventBlockRef = useRef<number | null>(null)
  const scheduleRefetch = () => {
    if (refetchTimerRef.current) return
    refetchTimerRef.current = window.setTimeout(() => {
      refetch()
      refetchTimerRef.current = null
    }, 1000)
  }

  // Single lightweight listeners without HTTP polling (uses WS if available)
  useWatchContractEvent({
    address: MANAGER_ADDRESS,
    abi: LimitOrderManagerABI,
    eventName: 'OrderPlaced',
    poll: false,
    onLogs() {
      scheduleRefetch()
    },
    enabled: isConnected && !!MANAGER_ADDRESS,
  })
  useWatchContractEvent({
    address: MANAGER_ADDRESS,
    abi: LimitOrderManagerABI,
    eventName: 'OrderCancelled',
    poll: false,
    onLogs() {
      scheduleRefetch()
    },
    enabled: isConnected && !!MANAGER_ADDRESS,
  })
  useWatchContractEvent({
    address: MANAGER_ADDRESS,
    abi: LimitOrderManagerABI,
    eventName: 'OrderFilled',
    poll: false,
    onLogs() {
      scheduleRefetch()
    },
    enabled: isConnected && !!MANAGER_ADDRESS,
  })

  const handleCancelOrder = async (orderId: string) => {
    if (!MANAGER_ADDRESS) return
    
    setCancellingOrderId(orderId)
    try {
      console.log(`🗑️ Cancelling order ${orderId}`)
      writeContract({
        address: MANAGER_ADDRESS,
        abi: LimitOrderManagerABI,
        functionName: 'cancel',
        args: [BigInt(orderId)],
      })
    } catch (error) {
      console.error('Error cancelling order:', error)
      setCancellingOrderId(null)
    }
  }

  const handleCollectFees = async (orderId: string) => {
    if (!MANAGER_ADDRESS) return
    
    try {
      console.log(`💰 Collecting fees for order ${orderId}`)
      writeContract({
        address: MANAGER_ADDRESS,
        abi: LimitOrderManagerABI,
        functionName: 'collectFees',
        args: [BigInt(orderId)],
      })
    } catch (error) {
      console.error('Error collecting fees:', error)
    }
  }

  const handleExecuteOrder = async (orderId: string) => {
    if (!MANAGER_ADDRESS) return
    
    setExecutingOrderId(orderId)
    try {
      console.log(`🚀 Executing order ${orderId}`)
      writeContract({
        address: MANAGER_ADDRESS,
        abi: LimitOrderManagerABI,
        functionName: 'executeFill',
        args: [BigInt(orderId), 0n, 0n], // minAmount0, minAmount1 = 0 (accept any amount)
      })
    } catch (error) {
      console.error('Error executing order:', error)
      setExecutingOrderId(null)
    }
  }

  const getStatusIcon = (status: number) => {
    switch (status) {
      case 0: // Open
        return <Clock className="w-4 h-4 text-yellow-500" />
      case 1: // Filled
        return <CheckCircle className="w-4 h-4 text-green-500" />
      case 2: // Cancelled
        return <X className="w-4 h-4 text-red-500" />
      default:
        return null
    }
  }

  const getStatusText = (status: number) => {
    switch (status) {
      case 0:
        return 'Open'
      case 1:
        return 'Filled'
      case 2:
        return 'Cancelled'
      default:
        return 'Unknown'
    }
  }

  if (!isConnected) {
    return (
      <div className="bg-white rounded-2xl p-6 border border-gray-200 shadow-lg">
        <h2 className="text-xl font-semibold text-gray-900 mb-4">My Orders</h2>
        <div className="text-center py-8 text-gray-600">
          Connect your wallet to view orders
        </div>
      </div>
    )
  }

  return (
    <div className="bg-white rounded-2xl p-6 border border-gray-200 shadow-lg">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-xl font-semibold text-gray-900">My Orders</h2>
        <div className="flex items-center gap-2">
          <button 
            onClick={() => refetch()}
            className="p-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
            title="Refresh Orders"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
          {orderCounts.totalPages > 1 && (
            <span className="text-sm text-gray-500">
              Page {currentPage} of {orderCounts.totalPages}
            </span>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex space-x-1 mb-6 bg-gray-100 p-1 rounded-lg">
        <button
          onClick={() => setActiveTab('active')}
          className={`flex-1 py-2 px-4 rounded-md text-sm font-medium transition-colors ${
            activeTab === 'active'
              ? 'bg-white text-gray-900 shadow-sm'
              : 'text-gray-600 hover:text-gray-900'
          }`}
        >
          Active Orders ({orderCounts.active})
        </button>
        <button
          onClick={() => setActiveTab('all')}
          className={`flex-1 py-2 px-4 rounded-md text-sm font-medium transition-colors ${
            activeTab === 'all'
              ? 'bg-white text-gray-900 shadow-sm'
              : 'text-gray-600 hover:text-gray-900'
          }`}
        >
          All Orders ({orderCounts.total})
        </button>
      </div>
      
      {paginatedOrders.length === 0 ? (
        <div className="text-center py-8 text-gray-600">
          <div className="text-lg mb-2">
            {activeTab === 'active' ? 'No active orders' : 'No orders yet'}
          </div>
          <div className="text-sm">
            {activeTab === 'active' 
              ? 'All your orders have been completed or cancelled'
              : 'Place your first limit order to get started!'
            }
          </div>
        </div>
      ) : (
        <div className="border border-gray-200 rounded-lg overflow-hidden">
          {paginatedOrders.map((order: Order, index: number) => {
            // Skip if order data is incomplete
            if (!order || !order.id) return null
            
            // Get token info from cache
            const getTokenInfo = (address: string): TokenInfo => {
              const addr = address.toLowerCase()
              return tokenInfoCache[addr] || { symbol: 'TOKEN', decimals: 18 }
            }
            
            const tokenInInfo = getTokenInfo(order.tokenIn)
            const tokenOutInfo = getTokenInfo(order.tokenOut)
            const fillStatus = getOrderFillStatus(order)
            
            return (
              <div
                key={`order-${order.id?.toString() || index}`}
                className="p-4 border-b border-gray-100 last:border-b-0 hover:bg-gray-50 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      {getStatusIcon(order.status)}
                      <span className="text-sm font-medium text-gray-900">
                        Order #{order.id?.toString() || 'N/A'}
                      </span>
                      <span className={`text-xs px-2 py-1 rounded-full ${
                        order.status === 0 ? (
                          fillStatus === 'filled' ? 'bg-blue-100 text-blue-700' :
                          fillStatus === 'ready' ? 'bg-orange-100 text-orange-700' : 
                          'bg-green-100 text-green-700'
                        ) : 
                        order.status === 1 ? 'bg-blue-100 text-blue-700' : 
                        'bg-gray-100 text-gray-700'
                      }`}>
                        {order.status === 0 ? (
                          fillStatus === 'filled' ? 'Filled' :
                          fillStatus === 'ready' ? 'Ready to Execute' : 
                          'Active'
                        ) : getStatusText(order.status)}
                      </span>
                    </div>
                    <div className="text-sm text-gray-700">
                      <div>Sell: <span className="font-medium">{formatTokenBalance(order.amountIn?.toString() || '0', tokenInInfo.decimals)} {tokenInInfo.symbol}</span></div>
                      <div>Target: <span className="font-medium">{(Number(order.targetPrice || 0n) / 1e18).toFixed(4)} {tokenOutInfo.symbol}/{tokenInInfo.symbol}</span></div>
                      <div>Fees Earned: <span className="font-medium text-green-600">
                        {((order.collectedFees0 || 0n) > 0n || (order.collectedFees1 || 0n) > 0n) 
                          ? `${formatTokenBalance((order.collectedFees0 || 0n).toString(), tokenInInfo.decimals)} + ${formatTokenBalance((order.collectedFees1 || 0n).toString(), tokenOutInfo.decimals)}`
                          : '0 (waiting for trades)'
                        }
                      </span></div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-gray-600">
                      #{order.tokenId?.toString() || 'N/A'}
                      <div className="text-xs text-gray-600">
                        {formatTimestamp(order.createdAt || 0n)}
                      </div>
                    </div>
                  </div>
                </div>
                
                {cancelSuccess === order.id?.toString() && (
                  <div className="mt-2 text-xs text-green-700 font-medium">
                    ✅ Order cancelled successfully!
                  </div>
                )}
                
                {executeSuccess === order.id?.toString() && (
                  <div className="mt-2 text-xs text-blue-700 font-medium">
                    ✅ Order executed successfully!
                  </div>
                )}

                {order.status === 0 && order.id && ( // Only show buttons for open orders with valid ID
                  <div className="mt-3 pt-3 border-t border-gray-100">
                    <div className="flex gap-2">
                      {fillStatus === 'ready' ? (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => handleExecuteOrder(order.id.toString())}
                          disabled={executingOrderId === order.id.toString() || isPending}
                          isLoading={executingOrderId === order.id.toString()}
                          className="bg-orange-600 hover:bg-orange-700 text-white"
                        >
                          Execute Fill
                        </Button>
                      ) : fillStatus === 'filled' ? (
                        <div className="text-sm text-blue-600 font-medium px-3 py-2 bg-blue-50 rounded-lg">
                          ✅ Order Completed Successfully
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleCancelOrder(order.id.toString())}
                          disabled={cancellingOrderId === order.id.toString() || isPending}
                          isLoading={cancellingOrderId === order.id.toString()}
                        >
                          Cancel Order
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost" 
                        onClick={() => handleCollectFees(order.id.toString())}
                      >
                        Collect Fees
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Cancel Success Notification */}
      {cancelSuccess && (
        <div className="fixed top-4 right-4 z-50 bg-green-50 border border-green-200 text-green-800 px-4 py-3 rounded-lg shadow-lg max-w-sm">
          <div className="flex items-center gap-2">
            <div className="text-green-600">✅</div>
            <div>
              <div className="font-medium">Order Cancelled</div>
              <div className="text-sm">Order #{cancelSuccess} cancelled successfully</div>
            </div>
          </div>
        </div>
      )}

      {/* Pagination */}
      {orderCounts.totalPages > 1 && (
        <div className="flex items-center justify-between mt-6 pt-4 border-t border-gray-200">
          <div className="text-sm text-gray-600">
            Showing {((currentPage - 1) * ORDERS_PER_PAGE) + 1} to {Math.min(currentPage * ORDERS_PER_PAGE, filteredOrders.length)} of {filteredOrders.length} orders
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
              disabled={currentPage === 1}
              className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Previous
            </button>
            <span className="text-sm text-gray-600">
              {currentPage} / {orderCounts.totalPages}
            </span>
            <button
              onClick={() => setCurrentPage(prev => Math.min(prev + 1, orderCounts.totalPages))}
              disabled={currentPage === orderCounts.totalPages}
              className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

