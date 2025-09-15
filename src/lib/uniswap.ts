import { getAddress, encodeFunctionData } from 'viem'
import { Token, CurrencyAmount, Percent, Price } from '@uniswap/sdk-core'
import { Pool as UniswapPool, Position, nearestUsableTick, TickMath, encodeSqrtRatioX96, NonfungiblePositionManager } from '@uniswap/v3-sdk'
import { links } from './links'

const CHAIN_ID = 10143 // Monad testnet

// WMON address for native MON conversion
const WMON_ADDRESS = '0x760AfE86e5de5fa0Ee542fc7B7B713e1c5425701'

// Simple cache to prevent excessive API calls
const apiCache = new Map<string, { data: any; timestamp: number }>()
const CACHE_DURATION = 30_000 // 30 seconds cache

function getCacheKey(...params: string[]): string {
  return params.join('|')
}

function getFromCache<T>(key: string): T | null {
  const cached = apiCache.get(key)
  if (cached && Date.now() - cached.timestamp < CACHE_DURATION) {
    console.log(`🔄 Using cached result for: ${key}`)
    return cached.data
  }
  return null
}

function setCache(key: string, data: any): void {
  apiCache.set(key, { data, timestamp: Date.now() })
  console.log(`💾 Cached: ${key} (expires in ${CACHE_DURATION/1000}s)`)
}

export type Pool = {
  poolId: string
  token0: string
  token1: string
  fee: number
  tick: number
  liquidity: string
  sqrtPriceX96: string
  totalLiquidityUsd: string
}

export type BestPoolResult = {
  feeTier: number | null
  pool: `0x${string}` | null
  marketPrice?: number
}

export type QuoteResult = {
  inputAmount: string
  outputAmount: string
  price: number
  priceImpact: number
}

export type PriceHistoryPoint = {
  id: string
  token0Price: number
  token1Price: number
  timestamp: number
}

export type PriceHistoryResult = {
  priceHistory: PriceHistoryPoint[]
}

// Convert native MON address for Pool API (use WMON) + normalize to lowercase
function getTokenAddressForPool(tokenAddress: string): string {
  if (tokenAddress === 'native') {
    return WMON_ADDRESS.toLowerCase() // Use WMON for pool queries
  }
  return tokenAddress.toLowerCase() // Always lowercase for API consistency
}

// Convert native MON address for Quote API (use 0x000...000) + normalize to lowercase  
function getTokenAddressForQuote(tokenAddress: string): string {
  if (tokenAddress === 'native') {
    return '0x0000000000000000000000000000000000000000' // Use zero address for native token in quotes
  }
  return tokenAddress.toLowerCase() // Always lowercase for API consistency
}

// List all pools for a token pair
export async function listPools(tokenIn: string, tokenOut: string): Promise<Pool[]> {
  try {
    const token0Address = getTokenAddressForPool(tokenIn)
    const token1Address = getTokenAddressForPool(tokenOut)
    
    // Sort addresses for consistent API calls
    const [sortedToken0, sortedToken1] = token0Address.toLowerCase() < token1Address.toLowerCase() 
      ? [token0Address, token1Address]
      : [token1Address, token0Address]

    // Check cache first
    const cacheKey = getCacheKey('listPools', sortedToken0, sortedToken1)
    const cached = getFromCache<Pool[]>(cacheKey)
    if (cached) return cached

    console.log(`🔍 Listing pools for ${sortedToken0} / ${sortedToken1}`)

    const response = await fetch(links.uniswap.pools, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        chainId: CHAIN_ID,
        token0: sortedToken0,
        token1: sortedToken1,
        protocolVersions: ["PROTOCOL_VERSION_V3"],
        hooks: "0x0000000000000000000000000000000000000000"
      })
    })

    if (!response.ok) {
      console.error('❌ Failed to list pools:', response.statusText)
      return []
    }

    const data = await response.json()
    console.log(`📊 Found ${data.pools?.length || 0} pools`)
    
    const pools = data.pools || []
    
    // Filter out pools with extremely low liquidity (unusable for limit orders)
    const MIN_LIQUIDITY_USD = 1 // Minimum $1 liquidity
    const usablePools = pools.filter((pool: any) => {
      const liquidityUsd = parseFloat(pool.totalLiquidityUsd || '0')
      const isUsable = liquidityUsd >= MIN_LIQUIDITY_USD
      
      if (!isUsable) {
        console.log(`🚫 Filtered out unusable pool: fee ${pool.fee}, liquidity $${liquidityUsd}`)
      }
      
      return isUsable
    })
    
    console.log(`✅ Usable pools: ${usablePools.length}/${pools.length}`)
    
    setCache(cacheKey, usablePools) // Cache the filtered result
    return usablePools
  } catch (error) {
    console.error('❌ Error listing pools:', error)
    return []
  }
}

// Get the best pool with routing support (multi-hop via quote API)
export async function getBestPool(
  tokenIn: string, 
  tokenOut: string, 
  tokenInDecimals: number = 18,
  tokenOutDecimals: number = 18
): Promise<BestPoolResult> {
  try {
    // First try direct pools
    const pools = await listPools(tokenIn, tokenOut)
    
    if (pools.length > 0) {
      // Direct pool exists - use it
      const sortedPools = pools.sort((a, b) => {
        if (a.fee !== b.fee) return a.fee - b.fee
        return parseFloat(b.totalLiquidityUsd) - parseFloat(a.totalLiquidityUsd)
      })

      const bestPool = sortedPools[0]
      console.log(`✅ Direct pool: ${bestPool.poolId} (fee: ${bestPool.fee}, liquidity: $${bestPool.totalLiquidityUsd})`)

      // Get market price from the pool
      const marketPrice = await getMarketPrice(tokenIn, tokenOut, tokenInDecimals, tokenOutDecimals, bestPool)

      return { 
        feeTier: bestPool.fee, 
        pool: bestPool.poolId as `0x${string}`,
        marketPrice: marketPrice || undefined
      }
    }

    // No direct pool - try routing via Quote API
    console.log('⚠️ No direct pools found, trying multi-hop routing...')
    
    const marketPrice = await getMarketPrice(tokenIn, tokenOut, tokenInDecimals, tokenOutDecimals)
    
    if (marketPrice) {
      console.log(`✅ Multi-hop route found! Price: ${marketPrice}`)
      
      // For multi-hop, use default fee tier and indicate no direct pool
      return { 
        feeTier: 3000, // Default fee tier for routing
        pool: null, // No direct pool
        marketPrice
      }
    }

    console.log('❌ No route found')
    return { feeTier: null, pool: null }
    
  } catch (error) {
    console.error('❌ Error getting best pool:', error)
    return { feeTier: null, pool: null }
  }
}

export function formatFeeTier(fee?: number | null): string {
  if (!fee && fee !== 0) return '--'
  if (fee === 500) return '0.05%'
  if (fee === 3000) return '0.3%'
  if (fee === 10000) return '1%'
  return `${fee / 10000}%`
}

// Get market price using Uniswap quote API with proper token handling
export async function getMarketPrice(
  tokenIn: string, 
  tokenOut: string, 
  tokenInDecimals: number = 18,
  tokenOutDecimals: number = 18,
  pool?: Pool
): Promise<number | null> {
  try {
    const tokenInAddress = getTokenAddressForQuote(tokenIn)
    const tokenOutAddress = getTokenAddressForQuote(tokenOut)

    // Check cache first
    const cacheKey = getCacheKey('marketPrice', tokenIn, tokenOut, tokenInDecimals.toString(), tokenOutDecimals.toString())
    const cached = getFromCache<number>(cacheKey)
    if (cached) return cached

    console.log(`💰 Getting market price for ${tokenIn} (${tokenInAddress}) → ${tokenOut} (${tokenOutAddress})`)
    console.log(`🔢 Decimals: input=${tokenInDecimals}, output=${tokenOutDecimals}`)

    // Use 1 unit of input token based on its decimals
    const oneUnit = BigInt(10 ** tokenInDecimals).toString()
    console.log(`📏 Using amount: ${oneUnit} (1 token with ${tokenInDecimals} decimals)`)

    const response = await fetch(links.uniswap.quote, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': 'JoyCGj29tT4pymvhaGciK4r1aIPvqW6W53xT1fwo',
        'x-app-version': '',
        'x-request-source': 'uniswap-web',
        'x-uniquote-enabled': 'false',
        'x-universal-router-version': '2.0',
        'x-viem-provider-enabled': 'false',
      },
      body: JSON.stringify({
        amount: oneUnit,
        gasStrategies: [{
          limitInflationFactor: 1.15,
          displayLimitInflationFactor: 1,
          priceInflationFactor: 1.5,
          percentileThresholdFor1559Fee: 75,
          thresholdToInflateLastBlockBaseFee: 0,
          baseFeeMultiplier: 1.05,
          baseFeeHistoryWindow: 100,
          minPriorityFeeGwei: 2,
          maxPriorityFeeGwei: 9
        }],
        swapper: "0xAAAA44272dc658575Ba38f43C438447dDED45358",
        tokenIn: tokenInAddress,
        tokenInChainId: CHAIN_ID,
        tokenOut: tokenOutAddress,
        tokenOutChainId: CHAIN_ID,
        type: "EXACT_INPUT",
        urgency: "normal",
        protocols: ["V3", "V2", "V4"],
        hooksOptions: "V4_HOOKS_ONLY",
        autoSlippage: "DEFAULT"
      })
    })

    if (!response.ok) {
      console.error('❌ Failed to get quote:', response.statusText)
      return null
    }

    const data = await response.json()
    console.log(`📊 Quote response:`, data)
    
    if (data.quote?.output?.amount) {
      const inputAmount = data.quote.input.amount
      const outputAmount = data.quote.output.amount
      
      console.log(`📊 Raw amounts: input=${inputAmount}, output=${outputAmount}`)
      
      // Calculate price with proper decimal handling
      const inputAmountNormalized = parseFloat(inputAmount) / (10 ** tokenInDecimals)
      const outputAmountNormalized = parseFloat(outputAmount) / (10 ** tokenOutDecimals)
      const price = outputAmountNormalized / inputAmountNormalized
      
      console.log(`💰 Normalized amounts: input=${inputAmountNormalized}, output=${outputAmountNormalized}`)
      console.log(`💰 Final price: 1 ${tokenIn} = ${price} ${tokenOut}`)
      
      setCache(cacheKey, price) // Cache the result
      return price
    }

    console.log(`❌ No quote data received`)
    return null
  } catch (error) {
    console.error('❌ Error getting market price:', error)
    return null
  }
}

// Get quote for specific amount with proper decimal handling
export async function getQuote(
  tokenIn: string,
  tokenOut: string,
  amountIn: string,
  swapperAddress: string,
  tokenInDecimals: number = 18,
  tokenOutDecimals: number = 18
): Promise<QuoteResult | null> {
  try {
    const tokenInAddress = getTokenAddressForQuote(tokenIn)
    const tokenOutAddress = getTokenAddressForQuote(tokenOut)

    console.log(`💰 Getting quote: ${amountIn} ${tokenIn} (${tokenInAddress}) → ${tokenOut} (${tokenOutAddress})`)

    const response = await fetch(links.uniswap.quote, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': 'JoyCGj29tT4pymvhaGciK4r1aIPvqW6W53xT1fwo',
        'x-app-version': '',
        'x-request-source': 'uniswap-web',
        'x-uniquote-enabled': 'false',
        'x-universal-router-version': '2.0',
        'x-viem-provider-enabled': 'false',
      },
      body: JSON.stringify({
        amount: amountIn,
        gasStrategies: [{
          limitInflationFactor: 1.15,
          displayLimitInflationFactor: 1,
          priceInflationFactor: 1.5,
          percentileThresholdFor1559Fee: 75,
          thresholdToInflateLastBlockBaseFee: 0,
          baseFeeMultiplier: 1.05,
          baseFeeHistoryWindow: 100,
          minPriorityFeeGwei: 2,
          maxPriorityFeeGwei: 9
        }],
        swapper: swapperAddress,
        tokenIn: tokenInAddress,
        tokenInChainId: CHAIN_ID,
        tokenOut: tokenOutAddress,
        tokenOutChainId: CHAIN_ID,
        type: "EXACT_INPUT",
        urgency: "normal",
        protocols: ["V3", "V2", "V4"],
        hooksOptions: "V4_HOOKS_ONLY",
        autoSlippage: "DEFAULT"
      })
    })

    if (!response.ok) {
      console.error('❌ Failed to get quote:', response.statusText)
      return null
    }

    const data = await response.json()
    
    if (data.quote) {
      const inputAmount = data.quote.input.amount
      const outputAmount = data.quote.output.amount
      
      // Calculate price with proper decimal handling
      const inputAmountNormalized = parseFloat(inputAmount) / (10 ** tokenInDecimals)
      const outputAmountNormalized = parseFloat(outputAmount) / (10 ** tokenOutDecimals)
      const price = outputAmountNormalized / inputAmountNormalized
      const priceImpact = data.quote.priceImpact || 0

      console.log(`💰 Quote result: ${inputAmountNormalized} ${tokenIn} = ${outputAmountNormalized} ${tokenOut} (price: ${price})`)

      return {
        inputAmount,
        outputAmount,
        price,
        priceImpact
      }
    }

    return null
  } catch (error) {
    console.error('❌ Error getting quote:', error)
    return null
  }
}

// Get price history for a pool using Uniswap GraphQL API
export async function getPoolPriceHistory(
  poolAddress: string,
  duration: 'DAY' | 'WEEK' | 'MONTH' | 'YEAR' = 'DAY'
): Promise<PriceHistoryResult | null> {
  try {
    // Check cache first
    const cacheKey = getCacheKey('priceHistory', poolAddress.toLowerCase(), duration)
    const cached = getFromCache<PriceHistoryResult>(cacheKey)
    if (cached) return cached

    console.log(`📊 Getting price history for pool: ${poolAddress} (${duration})`)

    // Use duration directly (no mapping needed)
    const gqlDuration = duration

    const query = `
      query PoolPriceHistory($addressOrId: String!, $duration: HistoryDuration!, $isV4: Boolean!, $isV3: Boolean!, $isV2: Boolean!) {
        v4Pool(chain: MONAD_TESTNET, poolId: $addressOrId) @include(if: $isV4) {
          id
          priceHistory(duration: $duration) {
            id
            token0Price
            token1Price
            timestamp
          }
        }
        v3Pool(chain: MONAD_TESTNET, address: $addressOrId) @include(if: $isV3) {
          id
          priceHistory(duration: $duration) {
            id
            token0Price
            token1Price
            timestamp
          }
        }
        v2Pair(chain: MONAD_TESTNET, address: $addressOrId) @include(if: $isV2) {
          id
          priceHistory(duration: $duration) {
            id
            token0Price
            token1Price
            timestamp
          }
        }
      }
    `

    const response = await fetch(links.uniswap.graphql, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query,
        variables: {
          addressOrId: poolAddress.toLowerCase(),
          duration: gqlDuration,
          isV4: true,
          isV3: true,
          isV2: true
        }
      })
    })

    if (!response.ok) {
      console.error(`❌ Failed to get price history: ${response.status} ${response.statusText}`)
      return null
    }

    const data = await response.json()
    console.log(`📊 Price history response:`, data)
    
    // Try to get price history from v4, v3, or v2 pools
    const priceHistory = 
      data.data?.v4Pool?.priceHistory ||
      data.data?.v3Pool?.priceHistory ||
      data.data?.v2Pair?.priceHistory

    if (priceHistory && priceHistory.length > 0) {
      const result: PriceHistoryResult = {
        priceHistory: priceHistory
      }
      setCache(cacheKey, result) // Cache for 30 seconds
      console.log(`✅ Got ${priceHistory.length} price history points from ${data.data?.v4Pool ? 'v4' : data.data?.v3Pool ? 'v3' : 'v2'} pool`)
      return result
    }

    console.log(`❌ No price history data received from any pool version`)
    return null
  } catch (error) {
    console.error('❌ Error getting price history:', error)
    return null
  }
}

// Create pool calldata using ethers Interface
// Create calldata for NonfungiblePositionManager.createAndInitializePoolIfNecessary
export async function createAndInitPoolCalldata(
  tokenA: string,
  tokenB: string,
  feeTier: number,
  initialPrice: number,
  tokenADecimals?: number,
  tokenBDecimals?: number
): Promise<string | null> {
  try {
    console.log(`🏗️ Creating pool + initialize calldata for ${tokenA}/${tokenB} at price ${initialPrice}`)

    // Build calldata for NonfungiblePositionManager.createAndInitializePoolIfNecessary
    const tokenAAddress = getTokenAddressForPool(tokenA)
    const tokenBAddress = getTokenAddressForPool(tokenB)

    // Sort tokens (Uniswap requirement) and align decimals
    const aFirst = tokenAAddress.toLowerCase() < tokenBAddress.toLowerCase()
    const token0 = aFirst ? tokenAAddress : tokenBAddress
    const token1 = aFirst ? tokenBAddress : tokenAAddress
    const d0 = (aFirst ? (tokenADecimals ?? 18) : (tokenBDecimals ?? 18))
    const d1 = (aFirst ? (tokenBDecimals ?? 18) : (tokenADecimals ?? 18))

    // Convert target price (buy per sell) to token1 per token0 depending on ordering
    const priceToken1PerToken0 = aFirst ? initialPrice : (initialPrice > 0 ? 1 / initialPrice : 0)

    // Calculate sqrtPriceX96 with decimals alignment
    const PRECISION = 1_000_000n // 1e6 to preserve precision
    const numerator = BigInt(Math.round(priceToken1PerToken0 * Number(PRECISION))) * (10n ** BigInt(d1))
    const denominator = PRECISION * (10n ** BigInt(d0))
    const sqrtPrice = encodeSqrtRatioX96(numerator.toString(), denominator.toString())
    const sqrtPriceX96 = BigInt(sqrtPrice.toString())

    // Encode createAndInitializePoolIfNecessary (to be called via our manager contract)
    const calldata = encodeFunctionData({
      abi: [{
        type: 'function',
        name: 'createAndInitializePoolIfNecessary',
        inputs: [
          { name: 'token0', type: 'address' },
          { name: 'token1', type: 'address' },
          { name: 'fee', type: 'uint24' },
          { name: 'sqrtPriceX96', type: 'uint160' }
        ],
        outputs: [{ name: 'pool', type: 'address' }],
        stateMutability: 'payable'
      }],
      functionName: 'createAndInitializePoolIfNecessary',
      args: [token0 as `0x${string}`, token1 as `0x${string}`, feeTier, sqrtPriceX96]
    })

    console.log(`✅ Generated create+init calldata`)
    console.log(`   Token0: ${token0}`)
    console.log(`   Token1: ${token1}`)
    console.log(`   Fee: ${feeTier}`)
    return calldata
    
  } catch (error) {
    console.error('❌ Error creating pool calldata:', error)
    return null
  }
}

// Create calldata for Factory.createPool (used by current contract implementation)
export async function createPoolCalldata(
  tokenA: string,
  tokenB: string,
  feeTier: number
): Promise<string | null> {
  try {
    const tokenAAddress = getTokenAddressForPool(tokenA)
    const tokenBAddress = getTokenAddressForPool(tokenB)

    const [token0, token1] = tokenAAddress.toLowerCase() < tokenBAddress.toLowerCase()
      ? [tokenAAddress, tokenBAddress]
      : [tokenBAddress, tokenAAddress]

    const calldata = encodeFunctionData({
      abi: [{
        type: 'function',
        name: 'createPool',
        inputs: [
          { name: 'tokenA', type: 'address' },
          { name: 'tokenB', type: 'address' },
          { name: 'fee', type: 'uint24' }
        ],
        outputs: [{ name: 'pool', type: 'address' }],
        stateMutability: 'nonpayable'
      }],
      functionName: 'createPool',
      args: [token0 as `0x${string}`, token1 as `0x${string}`, feeTier]
    })

    console.log(`✅ Generated factory.createPool calldata`)
    console.log(`   Token0: ${token0}`)
    console.log(`   Token1: ${token1}`)
    console.log(`   Fee: ${feeTier}`)
    return calldata
  } catch (error) {
    console.error('❌ Error creating factory calldata:', error)
    return null
  }
}

// Create LP position using Uniswap V3 SDK (ง่ายกว่า API)
export async function createLimitOrderPosition(
  walletAddress: string,
  tokenIn: string,
  tokenOut: string,
  amountIn: string,
  targetPrice: number,
  feeTier: number,
  poolInfo: { sqrtPriceX96: string; liquidity: string; tick: number; actualPrice?: number },
  contractAddress?: string, // NFT recipient (contract address for our business model)
  tokenInDecimals?: number,
  tokenOutDecimals?: number
): Promise<{ calldata: string; value: string } | null> {
  try {
    console.log(`🏗️ Creating LP position via Uniswap V3 SDK`)
    console.log(`   ${tokenIn} → ${tokenOut}`)
    console.log(`   Amount: ${amountIn}`)
    console.log(`   Target price: ${targetPrice}`)
    console.log(`   Fee: ${feeTier}`)

    const tokenInAddress = getTokenAddressForPool(tokenIn)
    const tokenOutAddress = getTokenAddressForPool(tokenOut)
    
    // Create Token instances
    const token0Address = tokenInAddress.toLowerCase() < tokenOutAddress.toLowerCase() ? tokenInAddress : tokenOutAddress
    const token1Address = tokenInAddress.toLowerCase() < tokenOutAddress.toLowerCase() ? tokenOutAddress : tokenInAddress

    // Apply actual decimals for each token
    const decimals0 = (token0Address.toLowerCase() === tokenInAddress.toLowerCase()) ? (tokenInDecimals ?? 18) : (tokenOutDecimals ?? 18)
    const decimals1 = (token1Address.toLowerCase() === tokenOutAddress.toLowerCase()) ? (tokenOutDecimals ?? 18) : (tokenInDecimals ?? 18)

    const token0 = new Token(CHAIN_ID, token0Address, decimals0, 'TOKEN0', 'Token 0')
    const token1 = new Token(CHAIN_ID, token1Address, decimals1, 'TOKEN1', 'Token 1')
    
    // Create Pool instance
    const pool = new UniswapPool(
      token0,
      token1,
      feeTier,
      poolInfo.sqrtPriceX96,
      poolInfo.liquidity,
      poolInfo.tick
    )
    
    // Calculate actual usable price based on pool tick spacing
    const currentTick = poolInfo.tick
    // Tick spacing mapping must match Uniswap V3 fee tiers: 100→1, 500→10, 3000→60, 10000→200
    const tickSpacing = feeTier === 100 ? 1 : feeTier === 500 ? 10 : feeTier === 3000 ? 60 : 200
    
    console.log(`🎯 Price calculation:`)
    console.log(`   User target price: ${targetPrice}`)
    console.log(`   Current pool tick: ${currentTick}`)
    console.log(`   Tick spacing: ${tickSpacing}`)
    
    // Convert target price to tick
    // Convert target price to token1/token0 considering token ordering
    const priceToken1PerToken0 = (token0Address.toLowerCase() === tokenInAddress.toLowerCase())
      ? targetPrice
      : (targetPrice > 0 ? 1 / targetPrice : 0)
    const PRECISION = 1_000_000n
    const priceNum = BigInt(Math.round(priceToken1PerToken0 * Number(PRECISION))) * (10n ** BigInt(decimals1))
    const priceDen = PRECISION * (10n ** BigInt(decimals0))
    const targetSqrtPriceX96 = encodeSqrtRatioX96(priceNum.toString(), priceDen.toString())
    let targetTick = TickMath.getTickAtSqrtRatio(targetSqrtPriceX96)
    
    // Align target tick to pool's tick spacing
    const alignedTargetTick = nearestUsableTick(targetTick, tickSpacing)
    
    // Calculate actual price from aligned tick
    const actualSqrtPriceX96 = TickMath.getSqrtRatioAtTick(alignedTargetTick)
    const actualPrice = (Number(actualSqrtPriceX96.toString()) / (2 ** 96)) ** 2
    
    console.log(`   Aligned target tick: ${alignedTargetTick}`)
    console.log(`   Actual usable price: ${actualPrice.toFixed(6)}`)
    
    // For limit orders, position must be placed correctly relative to current price
    let tickLower: number
    let tickUpper: number
    const isToken0In = token0Address.toLowerCase() === tokenInAddress.toLowerCase()

    // Determine order type based on target price vs current market price
    const targetPriceToken1PerToken0 = isToken0In ? targetPrice : (1 / targetPrice)
    const currentPriceToken1PerToken0 = (Number(poolInfo.sqrtPriceX96) / (2 ** 96)) ** 2
    const targetAboveMarket = targetPriceToken1PerToken0 > currentPriceToken1PerToken0
    
    console.log(`   Target price (token1/token0): ${targetPriceToken1PerToken0}`)
    console.log(`   Current price (token1/token0): ${currentPriceToken1PerToken0}`)
    console.log(`   Target above market: ${targetAboveMarket}`)
    console.log(`   Is token0 input: ${isToken0In}`)

    // Correct: Place position AT target tick with proper direction
    if (alignedTargetTick < currentTick) {
      // Target price higher → want to sell when price reaches target
      // Position AT target tick (will fill when price crosses down to here)
      tickUpper = alignedTargetTick
      tickLower = alignedTargetTick - tickSpacing
      console.log(`   🎯 Position AT target tick (sell when price reaches target)`)
    } else {
      // Target price lower → want to buy when price reaches target  
      // Position AT target tick (will fill when price crosses up to here)
      tickLower = alignedTargetTick
      tickUpper = alignedTargetTick + tickSpacing
      console.log(`   🎯 Position AT target tick (buy when price reaches target)`)
    }
    
    // Ensure valid tick alignment
    tickLower = nearestUsableTick(tickLower, tickSpacing)
    tickUpper = nearestUsableTick(tickUpper, tickSpacing)
    
    // Store actual price in pool data for UI
    poolInfo.actualPrice = actualPrice
    
    // Debug pool info
    console.log(`🔍 Pool debug:`)
    console.log(`   Current sqrtPriceX96: ${poolInfo.sqrtPriceX96}`)
    console.log(`   Current tick: ${poolInfo.tick}`)
    console.log(`   Target sqrtPriceX96: ${targetSqrtPriceX96.toString()}`)
    console.log(`   Target tick: ${targetTick}`)
    console.log(`   Aligned target tick: ${alignedTargetTick}`)
    console.log(`   Tick range: ${tickLower} - ${tickUpper}`)
    
    // Validate tick range and show detailed info for debugging
    console.log(`🔍 Position Analysis:`)
    console.log(`   Current tick: ${currentTick}`)
    console.log(`   Target tick: ${alignedTargetTick}`)
    console.log(`   Position range: ${tickLower} to ${tickUpper}`)
    console.log(`   Range width: ${tickUpper - tickLower} ticks`)
    console.log(`   Target above market: ${targetAboveMarket}`)
    console.log(`   Token direction: ${isToken0In ? 'token0→token1' : 'token1→token0'}`)
    
    if (targetAboveMarket && tickLower <= currentTick) {
      console.warn(`⚠️ SELL position NOT above current tick - may fail`)
    }
    if (!targetAboveMarket && tickUpper >= currentTick) {
      console.warn(`⚠️ BUY position NOT below current tick - may fail`)
    }
    
    // Create position with proper amounts
    const isToken0 = tokenInAddress.toLowerCase() === token0Address.toLowerCase()
    console.log(`   Is token0: ${isToken0} (${tokenInAddress} vs ${token0Address})`)
    
    // For limit orders, create position using the simpler fromAmounts method
    console.log(`   Current pool tick: ${currentTick}`)
    console.log(`   Target position tick range: ${tickLower} to ${tickUpper}`)
    
    // Determine direction based on tick position
    const isSellingForHigherPrice = alignedTargetTick > currentTick
    console.log(`   Is selling for higher price: ${isSellingForHigherPrice}`)
    
    // Calculate proper amounts based on tick position
    const currentPoolTick = poolInfo.tick
    let amount0: CurrencyAmount<Token>
    let amount1: CurrencyAmount<Token>
    
    // Always use single-sided liquidity for limit orders
    // For limit sells above current price: provide the selling token only
    if (isToken0) {
      // Providing token0 only (sell token0 for token1)
      console.log(`   Providing token0 only: ${amountIn} (for ${targetAboveMarket ? 'SELL' : 'BUY'})`)
      amount0 = CurrencyAmount.fromRawAmount(token0, amountIn)
      amount1 = CurrencyAmount.fromRawAmount(token1, '0')
    } else {
      // Providing token1 only (sell token1 for token0) 
      console.log(`   Providing token1 only: ${amountIn} (for ${targetAboveMarket ? 'SELL' : 'BUY'})`)
      amount0 = CurrencyAmount.fromRawAmount(token0, '0')
      amount1 = CurrencyAmount.fromRawAmount(token1, amountIn)
    }
    
    console.log(`   Amount0: ${amount0.quotient.toString()}`)
    console.log(`   Amount1: ${amount1.quotient.toString()}`)
    
    // For new pools, use fromAmount methods instead of fromAmounts
    let position: Position
    
    if (poolInfo.liquidity === "0") {
      console.log(`   New pool: using fromAmount method`)
      if (isToken0 && amount0.quotient.toString() !== '0') {
        position = Position.fromAmount0({
          pool,
          tickLower,
          tickUpper,
          amount0: amountIn,
          useFullPrecision: true
        })
      } else if (!isToken0 && amount1.quotient.toString() !== '0') {
        position = Position.fromAmount1({
          pool,
          tickLower,
          tickUpper,
          amount1: amountIn
        })
      } else {
        throw new Error('Invalid token configuration for new pool')
      }
    } else {
      console.log(`   Existing pool: using single-sided method`)
      if (isToken0 && amount0.quotient.toString() !== '0') {
        position = Position.fromAmount0({
          pool,
          tickLower,
          tickUpper,
          amount0: amountIn,
          useFullPrecision: true
        })
      } else if (!isToken0 && amount1.quotient.toString() !== '0') {
        position = Position.fromAmount1({
          pool,
          tickLower,
          tickUpper,
          amount1: amountIn
        })
      } else {
        // Fallback (shouldn't happen): try fromAmounts but it may yield zero liquidity
        position = Position.fromAmounts({
          pool,
          tickLower,
          tickUpper,
          amount0: amount0.quotient.toString(),
          amount1: amount1.quotient.toString(),
          useFullPrecision: true
        })
      }
    }

    // Safety: if liquidity is still zero (can happen around boundary), widen range by one spacing and retry once
    if ((position as any)?.liquidity?.toString?.() === '0') {
      console.warn('Position computed with zero liquidity. Widening range by one tickSpacing and retrying once...')
      if (alignedTargetTick < currentTick) {
        // Target price higher (tick lower) - move range further down
        tickUpper = nearestUsableTick(tickUpper - tickSpacing, tickSpacing)
        tickLower = tickUpper - tickSpacing
      } else {
        // Target price lower (tick higher) - move range further up
        tickLower = nearestUsableTick(tickLower + tickSpacing, tickSpacing)
        tickUpper = tickLower + tickSpacing
      }

      if (isToken0) {
        position = Position.fromAmount0({
          pool,
          tickLower,
          tickUpper,
          amount0: amountIn,
          useFullPrecision: true
        })
      } else {
        position = Position.fromAmount1({
          pool,
          tickLower,
          tickUpper,
          amount1: amountIn
        })
      }
    }
    
    console.log(`   Position liquidity: ${position.liquidity.toString()}`)
    console.log(`   Position amount0: ${position.amount0.quotient.toString()}`)
    console.log(`   Position amount1: ${position.amount1.quotient.toString()}`)
    
    // Check if position has valid liquidity
    if (position.liquidity.toString() === '0') {
      console.error('❌ Position has zero liquidity - this will fail!')
      console.log('   Trying to create position outside of price range')
      throw new Error('Invalid position: zero liquidity')
    }
    
    // Generate calldata  
    // Always use the contract address as recipient since contract will validate recipient == address(this)
    const recipient = contractAddress || walletAddress
    const { calldata, value } = NonfungiblePositionManager.addCallParameters(position, {
      slippageTolerance: new Percent(50, 10000), // 0.5% slippage
      recipient: recipient,
      deadline: Math.floor(Date.now() / 1000) + 60 * 20 // 20 minutes
    })
    
    console.log(`📋 Transaction params:`)
    console.log(`   Recipient: ${recipient}`)
    console.log(`   Slippage: 0.5%`)
    console.log(`   Deadline: ${Math.floor(Date.now() / 1000) + 60 * 20}`)
    
    console.log(`📍 NFT recipient: ${recipient} ${contractAddress ? '(contract)' : '(user wallet)'}`)
    
    console.log(`✅ Generated calldata via SDK`)
    console.log(`   Ticks: ${tickLower} - ${tickUpper}`)
    console.log(`   Calldata length: ${calldata.length}`)
    
    return { calldata, value }
  } catch (error) {
    console.error('❌ Error creating LP position with SDK:', error)
    return null
  }
}


