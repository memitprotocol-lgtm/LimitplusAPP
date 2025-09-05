'use client'

import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useAccount, useWriteContract, useWaitForTransactionReceipt, useReadContracts, useSimulateContract, usePublicClient } from 'wagmi'
import { parseUnits, decodeFunctionData, encodeFunctionData } from 'viem'
import { Input } from './ui/Input'
import { Button } from './ui/Button'
import { ChevronDown, ArrowUpDown, ExternalLink } from 'lucide-react'
import { TokenSelectModal } from './TokenSelectModal'
import { parseTokenAmount, formatTokenBalance } from '@/lib/format'
import { MANAGER_ADDRESS, RPC_URL } from '@/lib/constants'
import { getBestPool, formatFeeTier, createLimitOrderPosition, listPools, createAndInitPoolCalldata } from '@/lib/uniswap'
import { encodeSqrtRatioX96, TickMath } from '@uniswap/v3-sdk'
import LimitOrderManagerABI from '@/abi/LimitOrderManager.json'
import { OrderConfirmModal } from './OrderConfirmModal'
import { Token, OrderPreview, OrderFormProps } from '@/types/order'

// ERC20 ABI for balance checking, approval, and decimals
const ERC20_ABI = [
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: '_owner', type: 'address' }],
    outputs: [{ name: 'balance', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'allowance',
    stateMutability: 'view',
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'spender', type: 'address' }
    ],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'approve',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint256' }
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    type: 'function',
    name: 'decimals',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint8' }],
  },
  {
    type: 'function',
    name: 'symbol',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'string' }],
  },
] as const



// Default tokens to start with (user can change via TokenSelectModal)
const DEFAULT_SELL_TOKEN: Token = {
  address: 'native',
  symbol: 'MON',
  name: 'Monad',
  decimals: 18
}

const DEFAULT_BUY_TOKEN: Token = {
  address: 'placeholder',
  symbol: 'Select Token',
  name: 'Choose a token to buy',
  decimals: 18
}

export function OrderForm({ onOrderPlaced, onTokensChanged, externalMarketPrice, externalPoolInfo }: OrderFormProps) {
  const { address, isConnected } = useAccount()
  const [sellAmount, setSellAmount] = useState('')
  const [buyAmount, setBuyAmount] = useState('')
  const [targetPrice, setTargetPrice] = useState('')
  const [lastEdited, setLastEdited] = useState<'sell' | 'buy' | null>(null)
  const [sellToken, setSellToken] = useState<Token>(DEFAULT_SELL_TOKEN)
  const [buyToken, setBuyToken] = useState<Token>(DEFAULT_BUY_TOKEN)
  const [showSell, setShowSell] = useState(false)
  const [showBuy, setShowBuy] = useState(false)
  const [bestFeeTier, setBestFeeTier] = useState<number | null>(null)
  const [bestPool, setBestPool] = useState<string | null>(null)
  const [marketPrice, setMarketPrice] = useState<number | null>(null)
  const [nativeBalance, setNativeBalance] = useState<string>('0')
  const [isQuoting, setIsQuoting] = useState<boolean>(false)
  const explorerBase = (process.env.NEXT_PUBLIC_EXPLORER_URL || '').replace(/\/$/, '')
  
  // 2-step order flow states
  const [orderPreview, setOrderPreview] = useState<OrderPreview & { 
    createPoolData?: string 
    willCreatePool?: boolean 
  } | null>(null)
  const [isPreparing, setIsPreparing] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [txStatus, setTxStatus] = useState<'idle' | 'pending' | 'success' | 'error' | 'rejected'>('idle')
  const [needsApproval, setNeedsApproval] = useState(false)
  const [isApproving, setIsApproving] = useState(false)
  const [needsWrap, setNeedsWrap] = useState(false)
  const [isWrapping, setIsWrapping] = useState(false)
  
  // Stabilize external callbacks/values to avoid effect loops after quote
  const onTokensChangedRef = useRef(onTokensChanged)
  useEffect(() => { onTokensChangedRef.current = onTokensChanged }, [onTokensChanged])
  const targetPriceRef = useRef(targetPrice)
  useEffect(() => { targetPriceRef.current = targetPrice }, [targetPrice])
  // Guard re-entrancy and duplicate work for same pair
  const detectingRef = useRef(false)
  const lastPairKeyRef = useRef<string | null>(null)
  const lastNotifiedKeyRef = useRef<string | null>(null)
  
  const { writeContract, data: hash, isPending, error: writeError, reset } = useWriteContract()
  const publicClient = usePublicClient()

  // Track transaction states
  useEffect(() => {
    if (isPending) {
      console.log('🔄 Transaction pending...')
      setTxStatus('pending')
    }
  }, [isPending])

  // Track transaction hash
  useEffect(() => {
    if (hash) {
      console.log('✅ Transaction hash received:', hash)
      console.log('🔄 Waiting for confirmation...')
    }
  }, [hash])



  useEffect(() => {
    if (writeError) {
      console.log('❌ Transaction error:', writeError.message)
      if (writeError.message.includes('User rejected') || writeError.message.includes('rejected')) {
        setTxStatus('rejected')
      } else {
        setTxStatus('error')
      }
      // Reset approval state if approval transaction fails
      setIsApproving(false)
      setIsWrapping(false)
    }
  }, [writeError])

  // Fetch native balance when user connects (แก้ infinite loop)
  useEffect(() => {
    if (!isConnected || !address) {
      setNativeBalance('0')
      return
    }

    let cancelled = false

    const fetchBalance = async () => {
      try {
        console.log(`💰 Fetching native balance for ${address}`)
        const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL || 'https://testnet-rpc.monad.xyz'
        const response = await fetch(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: 1,
            jsonrpc: '2.0',
            method: 'eth_getBalance',
            params: [address, 'latest']
          })
        })
        
        const data = await response.json()
        if (!cancelled && data.result) {
          setNativeBalance(data.result)
          console.log(`✅ Got native balance: ${data.result}`)
        }
      } catch (error) {
        console.error('❌ Failed to fetch native balance:', error)
      }
    }

    fetchBalance()

    return () => {
      cancelled = true // Cleanup เพื่อป้องกัน race condition
    }
  }, [isConnected, address]) // ลบ fetchNativeBalance ออกจาก deps

  // Create balance read contracts for both tokens + allowance check + decimals
  const balanceContracts = useMemo(() => {
    if (!address || !MANAGER_ADDRESS) return []
    
    const contracts = []
    
    // Add sellToken contracts (for native, check WMON balance/allowance)
    if (sellToken.address === 'native') {
      // For native MON, check WMON balance and allowance
      const wmonAddress = '0x760AfE86e5de5fa0Ee542fc7B7B713e1c5425701'
      contracts.push({
        address: wmonAddress as `0x${string}`,
        abi: ERC20_ABI,
        functionName: 'balanceOf',
        args: [address],
      })
      contracts.push({
        address: wmonAddress as `0x${string}`,
        abi: ERC20_ABI,
        functionName: 'allowance',
        args: [address, MANAGER_ADDRESS],
      })
      contracts.push({
        address: wmonAddress as `0x${string}`,
        abi: ERC20_ABI,
        functionName: 'decimals',
        args: [],
      })
    } else if (sellToken.address !== 'placeholder' && sellToken.address.startsWith('0x')) {
      // Balance
      contracts.push({
        address: sellToken.address as `0x${string}`,
        abi: ERC20_ABI,
        functionName: 'balanceOf',
        args: [address],
      })
      
      // Allowance
      contracts.push({
        address: sellToken.address as `0x${string}`,
        abi: ERC20_ABI,
        functionName: 'allowance',
        args: [address, MANAGER_ADDRESS],
      })
      
      // Decimals
      contracts.push({
        address: sellToken.address as `0x${string}`,
        abi: ERC20_ABI,
        functionName: 'decimals',
        args: [],
      })
    }
    
    // Add buyToken contracts (skip if it's native/placeholder)
    if (buyToken.address !== 'native' && buyToken.address !== 'placeholder' && buyToken.address.startsWith('0x')) {
      // Balance
      contracts.push({
        address: buyToken.address as `0x${string}`,
        abi: ERC20_ABI,
        functionName: 'balanceOf',
        args: [address],
      })
      
      // Decimals
      contracts.push({
        address: buyToken.address as `0x${string}`,
        abi: ERC20_ABI,
        functionName: 'decimals',
        args: [],
      })
    }
    
    console.log(`📋 Created ${contracts.length} contract calls`)
    return contracts
  }, [address, sellToken.address, buyToken.address, MANAGER_ADDRESS])

  // Read token balances
  const { data: balances } = useReadContracts({
    contracts: balanceContracts,
    query: {
      enabled: isConnected && balanceContracts.length > 0,
      staleTime: 30_000, // 30 seconds for more frequent updates
    },
  })

  // Update token decimals from contract calls
  useEffect(() => {
    if (!balances || !Array.isArray(balances)) return
    
    console.log('💳 Balances data updated:')
    console.log('  Contracts:', balanceContracts.length)
    console.log('  Results:', balances.length)
    
    const sellIsErc20 = sellToken.address !== 'native' && sellToken.address !== 'placeholder' && sellToken.address.startsWith('0x')
    const buyIsErc20 = buyToken.address !== 'native' && buyToken.address !== 'placeholder' && buyToken.address.startsWith('0x')
    const baseOffset = sellIsErc20 || sellToken.address === 'native' ? 3 : 0

    // Update sellToken decimals (only for ERC-20 sell)
    if (sellIsErc20) {
      const decimalsResult = balances[2] as any // [balance, allowance, decimals]
      if (decimalsResult?.status === 'success' && decimalsResult.result) {
        const actualDecimals = Number(decimalsResult.result)
        console.log(`📊 ${sellToken.symbol} actual decimals: ${actualDecimals}`)
        if (sellToken.decimals !== actualDecimals) {
          setSellToken(prev => ({ ...prev, decimals: actualDecimals }))
        }
      }
    }

    // Update buyToken decimals (only for ERC-20 buy)
    if (buyIsErc20) {
      const decimalsResult = balances[baseOffset + 1] as any // [buyBalance, buyDecimals]
      if (decimalsResult?.status === 'success' && decimalsResult.result) {
        const actualDecimals = Number(decimalsResult.result)
        console.log(`📊 ${buyToken.symbol} actual decimals: ${actualDecimals}`)
        if (buyToken.decimals !== actualDecimals) {
          setBuyToken(prev => ({ ...prev, decimals: actualDecimals }))
        }
      }
    }
  }, [balances, balanceContracts, sellToken.symbol, buyToken.symbol])

  // Get balance for a specific token
  const getTokenBalance = (token: Token): string => {
    if (!address || !isConnected) return '--'
    
    // Handle placeholder token
    if (token.address === 'placeholder') return '--'
    
    // Handle native token (MON) - use fetched balance
    if (token.address === 'native') {
      return nativeBalance ? formatTokenBalance(nativeBalance, token.decimals) : '--'
    }
    
    // Find balance from ERC20 contracts
    if (!balances || !Array.isArray(balances)) return '--'
    
    const sellIsErc20 = sellToken.address !== 'native' && sellToken.address !== 'placeholder' && sellToken.address.startsWith('0x')
    const buyIsErc20 = buyToken.address !== 'native' && buyToken.address !== 'placeholder' && buyToken.address.startsWith('0x')
    const baseOffset = sellIsErc20 || sellToken.address === 'native' ? 3 : 0

    // If requesting balance for the sell ERC-20 token
    if (sellIsErc20 && token.address === sellToken.address) {
      const balanceResult = balances[0] as any // sell balance is at index 0
      return balanceResult?.status === 'success' && balanceResult.result
        ? formatTokenBalance(balanceResult.result.toString(), token.decimals)
        : '--'
    }

    // If requesting balance for the buy ERC-20 token
    if (buyIsErc20 && token.address === buyToken.address) {
      const balanceResult = balances[baseOffset] as any // buy balance after sell block
      return balanceResult?.status === 'success' && balanceResult.result
        ? formatTokenBalance(balanceResult.result.toString(), token.decimals)
        : '--'
    }
    
    return '--'
  }

  // Check if native token needs wrapping (we now send MON directly via msg.value)
  const checkWrapNeeded = (): boolean => {
    return false
  }

  // Check if token needs approval (for ERC20 including WMON)
  const checkApprovalNeeded = (): boolean => {
    console.log(`🔍 Running checkApprovalNeeded:`)
    console.log(`   address: ${address}`)
    console.log(`   MANAGER_ADDRESS: ${MANAGER_ADDRESS}`)
    console.log(`   sellAmount: ${sellAmount}`)
    console.log(`   sellToken: ${sellToken?.symbol} (${sellToken?.address})`)
    
    if (!address || !MANAGER_ADDRESS || !sellAmount || !sellToken) {
      console.log(`❌ Missing requirements for approval check`)
      return false
    }
    
    // Placeholder tokens don't need approval
    if (sellToken.address === 'placeholder') {
      console.log(`✅ Placeholder token - no approval needed`)
      return false
    }
    
    // Check allowance for sell token
    if (sellToken.address.startsWith('0x') && balances && Array.isArray(balances) && balances.length >= 2) {
      console.log(`🔍 Checking ERC-20 allowance:`)
      console.log(`   Balances array length: ${balances.length}`)
      console.log(`   All balances:`, balances)
      
      // For sell token: [0]=balance, [1]=allowance, [2]=decimals
      const allowanceIndex = 1
      
      const allowanceResult = balances[allowanceIndex] as any
      console.log(`   Allowance result [${allowanceIndex}]:`, allowanceResult)
      
      if (allowanceResult?.status === 'success' && allowanceResult.result !== undefined) {
        const currentAllowance = BigInt(allowanceResult.result.toString())
        const requiredAmount = parseTokenAmount(sellAmount, sellToken.decimals)
        
        console.log(`💳 Final approval check:`)
        console.log(`   Current allowance: ${currentAllowance.toString()}`)
        console.log(`   Required amount: ${requiredAmount.toString()}`)
        console.log(`   Needs approval: ${currentAllowance < requiredAmount}`)
        
        return currentAllowance < requiredAmount
      } else {
        console.log(`❌ Allowance result not ready: status=${allowanceResult?.status}, result=${allowanceResult?.result}`)
        return true // Default to needing approval if we can't check
      }
    } else {
      console.log(`❌ Not ready for allowance check: isERC20=${sellToken.address.startsWith('0x')}, hasBalances=${!!balances}, isArray=${Array.isArray(balances)}, length=${balances?.length}`)
    }
    
    return false
  }

  // Update wrap and approval status when data changes
  useEffect(() => {
    const needsWrap = checkWrapNeeded()
    const needsApproval = checkApprovalNeeded()
    console.log(`🔍 Status update:`)
    console.log(`   Token: ${sellToken?.symbol}`)
    console.log(`   Address: ${sellToken?.address}`)
    console.log(`   Amount: ${sellAmount}`)
    console.log(`   Needs wrap: ${needsWrap}`)
    console.log(`   Needs approval: ${needsApproval}`)
    setNeedsWrap(needsWrap)
    setNeedsApproval(needsApproval)
  }, [balances, sellAmount, sellToken, address, MANAGER_ADDRESS, nativeBalance])

  // Wrap native MON to WMON and approve in batch
  const handleWrapAndApprove = async () => {
    if (!sellToken || !address || !MANAGER_ADDRESS || sellToken.address !== 'native') return
    
    setIsWrapping(true)
    try {
      const requiredAmount = parseTokenAmount(sellAmount, sellToken.decimals)
      const wmonBalance = balances?.[0]?.status === 'success' ? BigInt((balances[0] as any).result.toString()) : 0n
      const needToWrap = requiredAmount - wmonBalance
      
      console.log(`🔄 Wrap and approve batch:`)
      console.log(`   Required: ${requiredAmount.toString()}`)
      console.log(`   Current WMON: ${wmonBalance.toString()}`)
      console.log(`   Need to wrap: ${needToWrap.toString()}`)
      
      if (needToWrap > 0n) {
        // Step 1: Wrap the needed amount
        console.log(`🔄 Wrapping ${needToWrap.toString()} MON to WMON`)
        
        await writeContract({
          address: '0x760AfE86e5de5fa0Ee542fc7B7B713e1c5425701' as `0x${string}`,
          abi: [
            {
              type: 'function',
              name: 'deposit',
              stateMutability: 'payable',
              inputs: [],
              outputs: [],
            }
          ] as const,
          functionName: 'deposit',
          value: needToWrap,
        })
        
        // Wait for wrap to complete before approving
        console.log(`⏳ Waiting for wrap to complete...`)
        // The useEffect will handle approval after wrap confirms
      } else {
        // Already have enough WMON, just approve
        console.log(`💳 Already have enough WMON, approving...`)
        setIsWrapping(false)
        setIsApproving(true)
        
        writeContract({
          address: '0x760AfE86e5de5fa0Ee542fc7B7B713e1c5425701' as `0x${string}`,
          abi: ERC20_ABI,
          functionName: 'approve',
          args: [MANAGER_ADDRESS, requiredAmount],
        })
      }
      
    } catch (error) {
      console.error('Error in wrap and approve:', error)
      setIsWrapping(false)
    }
  }

  // Approve token spending
  const handleApprove = async () => {
    if (!sellToken || !address || !MANAGER_ADDRESS) return
    
    setIsApproving(true)
    try {
      const amount = parseTokenAmount(sellAmount, sellToken.decimals)
      
      console.log(`💳 Approving token:`)
      console.log(`   Token: ${sellToken.symbol}`)
      console.log(`   Amount: ${amount.toString()}`)
      console.log(`   Spender: ${MANAGER_ADDRESS}`)
      
      // For native token, approve WMON instead
      const tokenAddress = sellToken.address === 'native' 
        ? '0x760AfE86e5de5fa0Ee542fc7B7B713e1c5425701' 
        : sellToken.address
      
      writeContract({
        address: tokenAddress as `0x${string}`,
        abi: ERC20_ABI,
        functionName: 'approve',
        args: [MANAGER_ADDRESS, amount],
      })
      
    } catch (error) {
      console.error('Error approving token:', error)
      setIsApproving(false)
    }
  }
  
  const { isLoading: isConfirming, isSuccess: isConfirmed, isError: receiptError } = useWaitForTransactionReceipt({
    hash,
    timeout: 60_000, // 60 second timeout
  })

  // Track confirmation state with timeout
  useEffect(() => {
    if (isConfirming && hash) {
      console.log('⏳ Transaction confirming...')
      
      // Set timeout to manually check transaction status
      const checkTxStatus = setTimeout(async () => {
        try {
          console.log('🔍 Manually checking transaction status...')
          const rpcUrl = RPC_URL
          
          const response = await fetch(rpcUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: 1,
              jsonrpc: '2.0',
              method: 'eth_getTransactionReceipt',
              params: [hash]
            })
          })
          
          const data = await response.json()
          console.log('📊 Manual receipt check:', data)
          
          if (data.result) {
            if (data.result.status === '0x0') {
              console.log('❌ Transaction failed (status: 0x0)')
              setTxStatus('error')
            } else if (data.result.status === '0x1') {
              console.log('✅ Transaction succeeded (status: 0x1)')
              setTxStatus('success')
            }
          }
        } catch (error) {
          console.error('❌ Failed to check transaction status:', error)
        }
      }, 10000) // Check after 10 seconds
      
      return () => clearTimeout(checkTxStatus)
    }
  }, [isConfirming, hash])

  // Handle receipt error
  useEffect(() => {
    if (receiptError) {
      console.log('❌ Receipt error:', receiptError)
      setTxStatus('error')
    }
  }, [receiptError])

  // Handle wrap success - auto approve WMON after wrap
  useEffect(() => {
    if (isConfirmed && isWrapping && sellToken.address === 'native') {
      console.log('✅ MON wrapped to WMON successfully - now approving WMON')
      setIsWrapping(false)
      setNeedsWrap(false)
      setTxStatus('idle')
      reset()
      
      // Auto approve WMON after wrap
      setTimeout(async () => {
        try {
          setIsApproving(true)
          const requiredAmount = parseTokenAmount(sellAmount, sellToken.decimals)
          
          console.log(`💳 Auto-approving WMON after wrap: ${requiredAmount.toString()}`)
          
          writeContract({
            address: '0x760AfE86e5de5fa0Ee542fc7B7B713e1c5425701' as `0x${string}`,
            abi: ERC20_ABI,
            functionName: 'approve',
            args: [MANAGER_ADDRESS as `0x${string}`, requiredAmount],
          })
        } catch (error) {
          console.error('Error auto-approving after wrap:', error)
          setIsApproving(false)
        }
      }, 1500)
    }
  }, [isConfirmed, isWrapping, reset, sellToken, sellAmount, MANAGER_ADDRESS])

  // Handle approval success 
  useEffect(() => {
    if (isConfirmed && isApproving) {
      console.log('✅ Token approved successfully')
      setIsApproving(false)
      setNeedsApproval(false)
      setTxStatus('idle')
      reset()
    }
  }, [isConfirmed, isApproving, reset])

  // Reset confirmation flow when transaction is confirmed
  useEffect(() => {
    if (isConfirmed && orderPreview && !isApproving && !isWrapping) {
      setTxStatus('success')
      // Auto-close after 2 seconds
      setTimeout(() => {
        setOrderPreview(null)
        setShowConfirm(false)
        setTxStatus('idle')
        // Reset form
        setSellAmount('')
        setBuyAmount('')
        setTargetPrice('')
        reset() // Reset wagmi state
        if (onOrderPlaced) {
          onOrderPlaced()
        }
      }, 2000)
    }
  }, [isConfirmed, orderPreview, onOrderPlaced, reset, isApproving])

  // Reset transaction error after 5 seconds
  useEffect(() => {
    if (txStatus === 'rejected' || txStatus === 'error') {
      const timer = setTimeout(() => {
        setTxStatus('idle')
        reset()
      }, 5000)
      return () => clearTimeout(timer)
    }
  }, [txStatus, reset])

  // Retry function for failed transactions
  const handleRetryTransaction = () => {
    setTxStatus('idle')
    reset()
  }

  // Calculate ticks from target price (simplified calculation)
  const calculateTicks = (targetPrice: number, feeTier: number): { tickLower: number, tickUpper: number } => {
    // Convert price to tick using Uniswap V3 formula: tick = log(price) / log(1.0001)
    const targetTick = Math.floor(Math.log(targetPrice) / Math.log(1.0001))
    
    // Get tick spacing based on fee tier
    const tickSpacing = feeTier === 500 ? 10 : feeTier === 3000 ? 60 : 200
    
    // Align to grid
    const alignedTick = Math.floor(targetTick / tickSpacing) * tickSpacing
    
    // Create 1-tick range around target
    return {
      tickLower: alignedTick,
      tickUpper: alignedTick + tickSpacing
    }
  }

  // Step 1: Prepare order data
  const handlePrepareOrder = async (e: React.FormEvent) => {
    e.preventDefault()
    
    console.log('🔍 handlePrepareOrder called')
    console.log('  isConnected:', isConnected)
    console.log('  sellToken:', sellToken?.symbol)
    console.log('  buyToken:', buyToken?.symbol)
    console.log('  sellAmount:', sellAmount)
    console.log('  targetPrice:', targetPrice)
    console.log('  MANAGER_ADDRESS:', MANAGER_ADDRESS)
    console.log('  address:', address)
    
    if (!isConnected || !sellToken || !buyToken || !sellAmount || !targetPrice || !MANAGER_ADDRESS || !address) {
      console.log('❌ Early return from handlePrepareOrder - missing requirements')
      return
    }

    setIsPreparing(true)
    try {
      const amountInWei = parseTokenAmount(sellAmount, sellToken.decimals)
      const targetPriceFloat = parseFloat(targetPrice)
      const targetPriceWei = parseUnits(targetPrice, 18)
      
      // Use detected fee tier or default to 3000; clamp to supported tiers
      const SUPPORTED_FEES = [100, 500, 3000, 10000]
      let feeTier = bestFeeTier || 3000
      if (!SUPPORTED_FEES.includes(feeTier)) {
        console.warn(`Unsupported fee tier ${feeTier}. Falling back to 3000`)
        feeTier = 3000
      }
      
      // Calculate minimum output (90% of expected output for slippage protection)
      const expectedOutput = parseFloat(sellAmount) * targetPriceFloat
      const minOutUser = parseTokenAmount((expectedOutput * 0.9).toString(), buyToken.decimals)
      
      console.log(`📝 Step 1: Getting pool info...`)
      
      // Get current pool info for SDK
      const pools = await listPools(sellToken.address, buyToken.address)
      
      let pool: any
      let createPoolData = ''
      let willCreatePool = false
      
      const matchingPool = pools.find(p => p.fee === feeTier)
      if (matchingPool) {
        pool = matchingPool
        console.log(`📝 Step 2: Using existing pool (fee ${feeTier})...`)
      } else {
        // Need to create new pool for the supported fee tier
        console.log(`📝 Step 2: Creating new pool at target price (fee ${feeTier})...`)
        willCreatePool = true

        // Generate calldata for PM.createAndInitializePoolIfNecessary (contract will forward to PM)
        createPoolData = await createAndInitPoolCalldata(
          sellToken.address,
          buyToken.address,
          feeTier,
          targetPriceFloat,
          sellToken.decimals,
          buyToken.decimals
        ) || ''

        if (!createPoolData) {
          console.error('❌ Failed to generate createPool calldata')
          setIsPreparing(false)
          return
        }

        // Synthetic pool assumes no liquidity yet; set sqrtPrice/tick using target price
        const sellAddr = (sellToken.address || '').toLowerCase()
        const buyAddr = (buyToken.address || '').toLowerCase()
        const token0Addr = sellAddr < buyAddr ? sellAddr : buyAddr
        const token1Addr = sellAddr < buyAddr ? buyAddr : sellAddr
        const decimals0 = token0Addr === sellAddr ? sellToken.decimals : buyToken.decimals
        const decimals1 = token1Addr === buyAddr ? buyToken.decimals : sellToken.decimals
        const priceToken1PerToken0 = token0Addr === sellAddr ? targetPriceFloat : (targetPriceFloat > 0 ? 1 / targetPriceFloat : 0)
        const PREC = 1_000_000n
        const num = BigInt(Math.round(priceToken1PerToken0 * Number(PREC))) * (10n ** BigInt(decimals1))
        const den = PREC * (10n ** BigInt(decimals0))
        const sqrtX96 = encodeSqrtRatioX96(num.toString(), den.toString())
        const tick = TickMath.getTickAtSqrtRatio(sqrtX96)
        pool = {
          sqrtPriceX96: sqrtX96.toString(),
          liquidity: '0',
          tick
        }
      }
      
      console.log(`📝 Step 2: Creating position with Uniswap V3 SDK...`)
      
      // Get position data using SDK
      const positionData = await createLimitOrderPosition(
        address,
        sellToken.address,
        buyToken.address,
        amountInWei.toString(),
        targetPriceFloat,
        feeTier,
        {
          sqrtPriceX96: pool.sqrtPriceX96?.toString() || "0",
          liquidity: pool.liquidity?.toString() || "0",
          tick: pool.tick || 0
        },
        MANAGER_ADDRESS, // Send NFT to contract instead of user
        sellToken.decimals,
        buyToken.decimals
      )
      
      if (!positionData) {
        console.error('❌ Failed to generate position data with SDK')
        setIsPreparing(false)
        return
      }
      
      console.log(`✅ Got position data from SDK`)
      
      // Use actual usable price from pool calculation
      const actualPrice = pool.actualPrice || targetPriceFloat
      const actualOutput = parseFloat(sellAmount) * actualPrice
      
      console.log(`💰 Price calculation for UI:`)
      console.log(`   User input: ${sellAmount} × ${targetPriceFloat} = ${expectedOutput}`)
      console.log(`   Actual usable: ${sellAmount} × ${actualPrice} = ${actualOutput}`)
      
      // Store preview data with actual price
      setOrderPreview({
        amountInWei,
        targetPriceWei,
        targetPriceFloat: actualPrice, // Use actual price instead of user input
        feeTier,
        pool,
        positionData,
        minOutUser,
        expectedOutput: actualOutput.toFixed(6),
        createPoolData,
        willCreatePool
      })
      
      setShowConfirm(true)
      setIsPreparing(false)
      
    } catch (error) {
      console.error('Error preparing order:', error)
      setIsPreparing(false)
    }
  }

  // Step 2: Confirm and send transaction
  const handleConfirmOrder = async () => {
    console.log('🚨 DEBUG: handleConfirmOrder called!')
    console.log('  orderPreview:', orderPreview ? 'exists' : 'null')
    console.log('  orderPreview data:', orderPreview)
    console.log('  isConnected:', isConnected)
    console.log('  address:', address)
    console.log('  MANAGER_ADDRESS:', MANAGER_ADDRESS)
    console.log('  writeContract function:', typeof writeContract)
    
    if (!orderPreview || !isConnected || !address || !MANAGER_ADDRESS) {
      console.log('❌ Early return from handleConfirmOrder due to missing requirements')
      return
    }

    try {
      console.log(`📝 Confirming limit order...`)
      console.log(`   ${sellAmount} ${sellToken.symbol} → ${buyToken.symbol}`)
      console.log(`   Target price: ${targetPrice} ${buyToken.symbol}/${sellToken.symbol}`)
      console.log(`   Fee tier: ${orderPreview.feeTier}`)
      
      console.log('🚀 Calling writeContract...')
      console.log(`   Will create pool: ${orderPreview.willCreatePool}`)
      
      console.log('🔧 About to call writeContract...')
      console.log('  Will create pool:', orderPreview.willCreatePool)
      console.log('  Contract address:', MANAGER_ADDRESS)
      console.log('  Calldata length:', orderPreview.positionData.calldata.length)
      
      // Use original calldata without normalization to avoid breaking selector
      let normalizedMintCalldata = orderPreview.positionData.calldata as `0x${string}`
      console.log('🧮 Using original mint calldata to preserve selector')

      const args = [
        sellToken.address === 'native' ? '0x0000000000000000000000000000000000000000' : sellToken.address, // Native → address(0)
        buyToken.address === 'native' ? '0x760AfE86e5de5fa0Ee542fc7B7B713e1c5425701' : buyToken.address, // Use WMON for native
        orderPreview.amountInWei,
        orderPreview.targetPriceWei,
        normalizedMintCalldata, // Position data (possibly normalized)
        '0x3dCc735C74F10FE2B9db2BB55C40fbBbf24490f7', // Position Manager address
        orderPreview.minOutUser
      ]
      
      console.log('📋 Function args:', args)
      console.log('📋 Position data value:', orderPreview.positionData.value)
      
      // Using native path when selling MON → decode mint calldata to get exact ETH needed
      let actualValue: bigint | undefined = undefined
      if (sellToken.address === 'native') {
        try {
          const PM_MINT_ABI = [{
            type: 'function',
            name: 'mint',
            stateMutability: 'payable',
            inputs: [{
              name: 'params',
              type: 'tuple',
              components: [
                { name: 'token0', type: 'address' },
                { name: 'token1', type: 'address' },
                { name: 'fee', type: 'uint24' },
                { name: 'tickLower', type: 'int24' },
                { name: 'tickUpper', type: 'int24' },
                { name: 'amount0Desired', type: 'uint256' },
                { name: 'amount1Desired', type: 'uint256' },
                { name: 'amount0Min', type: 'uint256' },
                { name: 'amount1Min', type: 'uint256' },
                { name: 'recipient', type: 'address' },
                { name: 'deadline', type: 'uint256' }
              ]
            }],
            outputs: [
              { name: 'tokenId', type: 'uint256' },
              { name: 'liquidity', type: 'uint128' },
              { name: 'amount0', type: 'uint256' },
              { name: 'amount1', type: 'uint256' }
            ]
          }] as const
          const decoded = decodeFunctionData({ abi: PM_MINT_ABI, data: orderPreview.positionData.calldata as `0x${string}` })
          const params: any = (decoded as any).args[0]
          const WMON = '0x760AfE86e5de5fa0Ee542fc7B7B713e1c5425701'.toLowerCase()
          if ((params.token0 as string).toLowerCase() === WMON) {
            actualValue = BigInt(params.amount0Desired)
          } else if ((params.token1 as string).toLowerCase() === WMON) {
            actualValue = BigInt(params.amount1Desired)
          } else {
            actualValue = BigInt(orderPreview.amountInWei)
          }
        } catch (e) {
          console.warn('Failed to decode mint calldata for exact ETH value, fallback to amountInWei')
          actualValue = BigInt(orderPreview.amountInWei)
        }
      }
      
      console.log('💰 Transaction value to send:', actualValue?.toString() || '0')
      console.log('💰 Is native token:', sellToken.address === 'native')
      console.log('🔍 Token details:')
      console.log(`   Sell token: ${sellToken.symbol} (${sellToken.address})`)
      console.log(`   Decimals: ${sellToken.decimals}`)
      console.log(`   Amount Wei: ${orderPreview.amountInWei.toString()}`)
      console.log(`   Amount Human: ${sellAmount}`)
      
      if (orderPreview.willCreatePool) {
        console.log('🏗️ Using placeLimitOrderWithPoolCreation')
        // Simulate first to avoid wallet "may fail" warning, then send using the same request
        try {
          if (!publicClient) throw new Error('No public client')
          const sim = await publicClient.simulateContract({
            account: address!,
            address: MANAGER_ADDRESS,
            abi: LimitOrderManagerABI as any,
            functionName: 'placeLimitOrderWithPoolCreation',
            args: [
              args[0], args[1], args[2], args[3],
              orderPreview.createPoolData || '0x',
              args[4], args[6]
            ] as any,
            value: actualValue
          })
          writeContract(sim.request)
        } catch (simErr) {
          console.error('❌ Simulation failed (placeLimitOrderWithPoolCreation):', simErr)
          setTxStatus('error')
          return
        }
      } else {
        console.log('🔄 Using placeLimitOrderWithData')
        // Simulate first to avoid wallet "may fail" warning, then send using the same request
        try {
          if (!publicClient) throw new Error('No public client')
          const sim = await publicClient.simulateContract({
            account: address!,
            address: MANAGER_ADDRESS,
            abi: LimitOrderManagerABI as any,
            functionName: 'placeLimitOrderWithData',
            args: args as any,
            value: actualValue
          })
          writeContract(sim.request)
        } catch (simErr) {
          console.error('❌ Simulation failed (placeLimitOrderWithData):', simErr)
          setTxStatus('error')
          return
        }
      }
      
      console.log('✅ writeContract called successfully')
      console.log('🔄 Waiting for transaction hash...')
      
    } catch (error) {
      console.error('Error confirming order:', error)
      setTxStatus('error')
    }
  }

  // Reset confirmation flow
  const handleCancelConfirm = () => {
    console.log('🔄 Cancel confirm - resetting preview data')
    setOrderPreview(null)
    setShowConfirm(false)
    setTxStatus('idle')
    reset() // Reset wagmi state
  }

  // Auto-calc the opposite side using targetPrice
  const recalcFromSell = (sellStr: string, priceStr: string) => {
    const s = parseFloat(sellStr)
    const p = parseFloat(priceStr)
    if (!isFinite(s) || !isFinite(p) || p === 0) return ''
    return (s * p).toString()
  }
  const recalcFromBuy = (buyStr: string, priceStr: string) => {
    const b = parseFloat(buyStr)
    const p = parseFloat(priceStr)
    if (!isFinite(b) || !isFinite(p) || p === 0) return ''
    return (b / p).toString()
  }

  // Recalculate when targetPrice or either side changes (respect last edited)
  function handleSellAmountChange(val: string) {
    setSellAmount(val)
    setLastEdited('sell')
    if (targetPrice) setBuyAmount(recalcFromSell(val, targetPrice))
  }
  function handleBuyAmountChange(val: string) {
    setBuyAmount(val)
    setLastEdited('buy')
    if (targetPrice) setSellAmount(recalcFromBuy(val, targetPrice))
  }

  function handleTargetPriceChange(val: string) {
    setTargetPrice(val)
    if (!val) return
    if (lastEdited === 'sell') setBuyAmount(recalcFromSell(sellAmount, val))
    if (lastEdited === 'buy') setSellAmount(recalcFromBuy(buyAmount, val))
    
    // Notify parent about target price change
    if (onTokensChanged && sellToken && buyToken && buyToken.address !== 'placeholder') {
      const poolData = bestFeeTier && bestPool ? { fee: bestFeeTier, poolAddress: bestPool } : undefined
      onTokensChanged(sellToken, buyToken, marketPrice || undefined, parseFloat(val), poolData)
    }
  }

  // Auto-detect best pool/fee whenever tokens change
  const detectBestPool = useCallback(async (tokenA?: Token, tokenB?: Token) => {
    if (!tokenA?.address || !tokenB?.address || tokenB.address === 'placeholder') {
      setBestFeeTier(null)
      setBestPool(null)
      setMarketPrice(null)
      return
    }
    
    const pairKey = `${tokenA.address.toLowerCase()}-${tokenB.address.toLowerCase()}`
    if (detectingRef.current) {
      return
    }
    // Skip if we just processed the same pair and nothing else changed
    if (lastPairKeyRef.current === pairKey) {
      return
    }
    detectingRef.current = true
    setIsQuoting(true)
    try {
      console.log(`🔍 Detecting best pool for ${tokenA.symbol} / ${tokenB.symbol}`)
      console.log(`📊 Using decimals: ${tokenA.symbol}=${tokenA.decimals}, ${tokenB.symbol}=${tokenB.decimals}`)
      const { feeTier, pool, marketPrice } = await getBestPool(
        tokenA.address, 
        tokenB.address, 
        tokenA.decimals, 
        tokenB.decimals
      )
      setBestFeeTier(feeTier)
      setBestPool(pool)
      setMarketPrice(marketPrice || null)
      
      if (marketPrice) {
        console.log(`💰 Market price: 1 ${tokenA.symbol} = ${marketPrice.toFixed(5)} ${tokenB.symbol}`)
      }
      
      // Notify parent component about token and price changes (only when changed)
      const poolInfo = feeTier && pool ? { fee: feeTier, poolAddress: pool } : undefined
      const notifyKey = `${pairKey}:${marketPrice ?? 'null'}`
      if (lastNotifiedKeyRef.current !== notifyKey && onTokensChangedRef.current) {
        onTokensChangedRef.current(
          tokenA,
          tokenB,
          marketPrice || undefined,
          targetPriceRef.current ? parseFloat(targetPriceRef.current) : undefined,
          poolInfo
        )
        lastNotifiedKeyRef.current = notifyKey
      }
      lastPairKeyRef.current = pairKey
    } finally {
      detectingRef.current = false
      setIsQuoting(false)
    }
  }, [])

  // Update internal state when external price/pool changes (from MarketView refresh)
  useEffect(() => {
    if (externalMarketPrice !== undefined) {
      console.log(`📡 OrderForm: Received external market price: ${externalMarketPrice}`)
      setMarketPrice(externalMarketPrice)
    }
  }, [externalMarketPrice])

  useEffect(() => {
    if (externalPoolInfo) {
      console.log(`📡 OrderForm: Received external pool info:`, externalPoolInfo)
      setBestFeeTier(externalPoolInfo.fee)
      setBestPool(externalPoolInfo.poolAddress)
    }
  }, [externalPoolInfo])

  // Trigger detection on token change
  useEffect(() => {
    detectBestPool(sellToken, buyToken)
  }, [sellToken.address, buyToken.address])

  const isFormValid = 
    isConnected && 
    sellToken && 
    buyToken && 
    sellAmount && 
    targetPrice && 
    parseFloat(sellAmount) > 0 && 
    parseFloat(targetPrice) > 0 &&
    !needsWrap && // No wrap required for native tokens
    !needsApproval // Require approval first for ERC-20 tokens

  return (
    <div className="bg-white rounded-2xl p-6 border border-gray-300 shadow-lg">
      <h2 className="text-xl font-semibold text-gray-800 mb-4">Trade - Select Pair & Place Limit Order</h2>
      
      {!showConfirm ? (
        <form onSubmit={handlePrepareOrder} className="space-y-5">
        {/* Inline Pair Picker */}
        <div className="space-y-3">
          {/* Sell */}
          <div className="relative">
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-medium text-gray-800">Sell</span>
              <span className="text-xs text-gray-700">Balance: {getTokenBalance(sellToken)}</span>
            </div>
            <div className="w-full flex items-center justify-between p-3 rounded-xl border bg-gray-100 hover:bg-gray-200 border-gray-300 transition-colors">
              <button
                type="button"
                onClick={() => setShowSell(true)}
                className="flex items-center gap-3"
              >
                {sellToken.logoUrl ? (
                  <img 
                    src={sellToken.logoUrl} 
                    alt={sellToken.symbol}
                    className="w-8 h-8 rounded-full"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                      const nextEl = e.currentTarget.nextElementSibling as HTMLElement;
                      if (nextEl) nextEl.style.display = 'flex';
                    }}
                  />
                ) : null}
                <div className={`w-8 h-8 rounded-full bg-blue-500 flex items-center justify-center text-xs font-bold text-gray-900 ${sellToken.logoUrl ? 'hidden' : ''}`}>
                  {sellToken.symbol[0]}
                </div>
                <div className="text-left">
                  <div className="font-semibold text-gray-800">{sellToken.symbol}</div>
                  <div className="text-sm text-gray-700">{sellToken.name}</div>
                </div>
                <ChevronDown className="w-4 h-4 text-gray-700" />
              </button>
              <input
                inputMode="decimal"
                placeholder="0"
                className="w-40 text-right text-2xl font-semibold bg-transparent outline-none placeholder-gray-600 text-gray-800"
                value={sellAmount}
                onChange={(e) => handleSellAmountChange(e.target.value)}
              />
            </div>
            <TokenSelectModal
              isOpen={showSell}
              onClose={() => setShowSell(false)}
              onSelect={(t) => {
                setSellToken(t)
                setShowSell(false)
              }}
            />
          </div>
          {/* Swap */}
          <div className="flex justify-center">
            <button
              type="button"
              className="p-2 rounded-full bg-gray-50 border border-gray-200 text-gray-700 hover:bg-gray-100 hover:text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand transition-colors"
              onClick={() => { const tmp = sellToken; setSellToken(buyToken); setBuyToken(tmp) }}
            >
              <ArrowUpDown className="w-4 h-4" />
            </button>
          </div>
          {/* Buy */}
          <div className="relative">
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-medium text-gray-800">Buy</span>
              <span className="text-xs text-gray-700">Balance: {getTokenBalance(buyToken)}</span>
            </div>
            <div className="w-full flex items-center justify-between p-3 rounded-xl border bg-gray-100 hover:bg-gray-200 border-gray-300 transition-colors">
              <button
                type="button"
                onClick={() => setShowBuy(true)}
                className="flex items-center gap-3"
              >
                {buyToken.logoUrl ? (
                  <img 
                    src={buyToken.logoUrl} 
                    alt={buyToken.symbol}
                    className="w-8 h-8 rounded-full"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                      const nextEl = e.currentTarget.nextElementSibling as HTMLElement;
                      if (nextEl) nextEl.style.display = 'flex';
                    }}
                  />
                ) : null}
                <div className={`w-8 h-8 rounded-full bg-green-500 flex items-center justify-center text-xs font-bold text-gray-900 ${buyToken.logoUrl ? 'hidden' : ''}`}>
                  {buyToken.symbol[0]}
                </div>
                <div className="text-left">
                  <div className="font-semibold text-gray-800">{buyToken.symbol}</div>
                  <div className="text-sm text-gray-700">{buyToken.name}</div>
                </div>
                <ChevronDown className="w-4 h-4 text-gray-700" />
              </button>
              <input
                inputMode="decimal"
                placeholder="0"
                className="w-40 text-right text-2xl font-semibold bg-transparent outline-none placeholder-gray-600 text-gray-800"
                value={buyAmount}
                onChange={(e) => handleBuyAmountChange(e.target.value)}
              />
            </div>
            <TokenSelectModal
              isOpen={showBuy}
              onClose={() => setShowBuy(false)}
              onSelect={(t) => {
                setBuyToken(t)
                setShowBuy(false)
              }}
            />
          </div>
        </div>

        {/* Target Price */}
        <div>
          <Input
            label={`Target Price (${buyToken?.symbol || 'Token'} per ${sellToken?.symbol || 'Token'})`}
            type="number"
            step="any"
            min="0"
            placeholder="0.0"
            value={targetPrice}
            onChange={(e) => handleTargetPriceChange(e.target.value)}
            disabled={!sellToken || !buyToken}
          />
          <div className="mt-1 text-xs text-gray-700 space-y-1">
            {isQuoting && (
              <div className="flex items-center gap-2">
                <span className="inline-block w-3 h-3 border-2 border-gray-400 border-t-blue-600 rounded-full animate-spin" />
                <span>Loading…</span>
              </div>
            )}
            {!isQuoting && marketPrice && sellToken.address !== 'placeholder' && buyToken.address !== 'placeholder' && (
              <div>
                Market price: <span className="font-medium text-gray-800">
                  {marketPrice.toFixed(5)} {buyToken.symbol} = 1 {sellToken.symbol}
                </span>
                {!bestPool && <span className="text-amber-600 ml-1">(multi-hop)</span>}
              </div>
            )}
            <div>
              Best fee: <span className="font-medium text-gray-800">{formatFeeTier(bestFeeTier)}</span>
            </div>
            <div>
              Pool: {bestPool ? (
                <span className="font-mono inline-flex items-center gap-1">
                  {`${bestPool.slice(0, 8)}…${bestPool.slice(-6)}`}
                  {explorerBase && (
                    <a
                      href={`${explorerBase}/address/${bestPool}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-600 hover:text-blue-800"
                      title="View in explorer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </span>
              ) : marketPrice ? (
                <span className="text-amber-600 font-medium">Multi-hop routing</span>
              ) : (
                <span className="font-mono">--</span>
              )}
            </div>
          </div>
        </div>

        {/* Order Details */}
        <div className="space-y-2 text-sm text-gray-700">
          <div className="flex justify-between">
            <span>Order Type</span>
            <span className="font-medium text-gray-800">Limit Order</span>
          </div>
          <div className="flex justify-between">
            <span>Execution</span>
            <span className="font-medium text-gray-800">When price ≥ target</span>
          </div>
          <div className="flex justify-between">
            <span>Fee</span>
            <span className="font-medium text-gray-800">0%</span>
          </div>
        </div>

          {/* Wrap & Approve Button (for native tokens) */}
          {(needsWrap || (sellToken.address === 'native' && needsApproval)) && (
            <Button
              onClick={handleWrapAndApprove}
              className="w-full"
              disabled={isWrapping || isApproving || isPending}
              isLoading={isWrapping || isApproving}
            >
              {isWrapping ? 'Wrapping MON...' : 
               isApproving ? 'Approving WMON...' :
               needsWrap ? `Wrap & Approve ${sellAmount} MON` : 
               'Approve WMON'}
            </Button>
          )}

          {/* Approval Button (for ERC-20 tokens only) */}
          {needsApproval && sellToken.address !== 'native' && (
            <Button
              onClick={handleApprove}
              className="w-full"
              disabled={isApproving || isPending}
              isLoading={isApproving}
            >
              {isApproving ? 'Approving Token...' : `Approve ${sellToken.symbol}`}
            </Button>
          )}

          {/* Submit Button */}
          {!needsWrap && !needsApproval && (
            <Button
              type="submit"
              className="w-full"
              disabled={!isFormValid || isPreparing}
              isLoading={isPreparing}
            >
              {!isConnected ? 'Connect Wallet' :
               !sellToken || !buyToken ? 'Select Trading Pair' :
               isPreparing ? 'Preparing Order...' :
               !bestPool && marketPrice ? 'Create Pool & Preview Order' :
               'Preview Order'}
            </Button>
          )}

          {/* Warnings */}
          {!bestPool && marketPrice && (
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
              <div className="text-sm text-blue-800">
                <div className="font-medium mb-1">🚀 Pool Creation Required</div>
                <div>No direct pool exists between {sellToken.symbol} and {buyToken.symbol}. A new pool will be created at your target price when you place this order. You&apos;ll be the first liquidity provider!</div>
              </div>
            </div>
          )}
          
          {!MANAGER_ADDRESS && (
            <div className="p-3 bg-yellow-50 border border-yellow-200 rounded-lg">
              <div className="text-sm text-yellow-800 font-medium">
                Contract address not configured. Please set NEXT_PUBLIC_MANAGER_ADDRESS.
              </div>
            </div>
          )}
        </form>
      ) : (
        orderPreview && (
          <OrderConfirmModal
            sellToken={sellToken}
            buyToken={buyToken}
            sellAmount={sellAmount}
            targetPrice={targetPrice}
            marketPrice={marketPrice}
            orderPreview={orderPreview}
            isPending={isPending}
            isConfirming={isConfirming}
            txStatus={txStatus}
            writeError={writeError}
            getTokenBalance={getTokenBalance}
            onConfirm={handleConfirmOrder}
            onCancel={handleCancelConfirm}
            onRetry={handleRetryTransaction}
          />
        )
      )}
      
      {/* Status Notifications */}
      {txStatus === 'success' && (
        <div className="fixed top-4 right-4 z-50 bg-green-50 border border-green-200 text-green-800 px-4 py-3 rounded-lg shadow-lg max-w-sm">
          <div className="flex items-center gap-2">
            <div className="text-green-600">✅</div>
            <div>
              <div className="font-medium">Order Placed Successfully!</div>
              <div className="text-sm">Your limit order is now active</div>
            </div>
          </div>
        </div>
      )}
      
      {txStatus === 'rejected' && (
        <div className="fixed top-4 right-4 z-50 bg-gray-50 border border-gray-200 text-gray-700 px-4 py-3 rounded-lg shadow-lg max-w-sm">
          <div className="flex items-center gap-2">
            <div className="text-gray-500">❌</div>
            <div>
              <div className="font-medium">Transaction Rejected</div>
              <div className="text-sm">You can try again if needed</div>
            </div>
          </div>
        </div>
      )}
      
      {txStatus === 'error' && writeError && (
        <div className="fixed top-4 right-4 z-50 bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-lg shadow-lg max-w-sm">
          <div className="flex items-center gap-2">
            <div className="text-red-600">❌</div>
            <div>
              <div className="font-medium">Transaction Failed</div>
              <div className="text-sm">{writeError.message.slice(0, 100)}...</div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
