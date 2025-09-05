'use client'

import { useMemo, useState, useEffect, useCallback } from 'react'
import { X, Search } from 'lucide-react'
import { useAccount } from 'wagmi'
import { readContract } from '@wagmi/core'
import { config } from '@/lib/wagmi'
import { formatTokenBalance } from '@/lib/format'
import { RPC_URL } from '@/lib/constants'
import { links } from '@/lib/links'

export interface SelectToken {
  address: string
  symbol: string
  name: string
  decimals: number
  balance?: string
  logoUrl?: string
  safetyLevel?: string
}

interface TokenSelectModalProps {
  isOpen: boolean
  onClose: () => void
  onSelect: (token: SelectToken) => void
}

// ERC20 ABI for balance checking
const ERC20_ABI = [
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: '_owner', type: 'address' }],
    outputs: [{ name: 'balance', type: 'uint256' }],
  },
] as const



// Get user's actual token balances using a more reliable method
async function getUserTokenBalances(userAddress: string): Promise<SelectToken[]> {
  try {
    console.log('🔍 Starting to scan user wallet for tokens...')
    
    // Get user's token balances

    // Get native token (MON) balance
    const tokensWithBalance: SelectToken[] = []

    try {
      console.log(`🔍 Getting native balance for address: ${userAddress}`)
      const rpcUrl = RPC_URL
      console.log(`🌐 Using RPC URL: ${rpcUrl}`)
      
      const nativeBalance = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 1,
          jsonrpc: '2.0',
          method: 'eth_getBalance',
          params: [userAddress, 'latest']
        })
      })
      
      const balanceData = await nativeBalance.json()
      console.log(`📊 RPC Response:`, balanceData)
      
      if (balanceData.error) {
        console.error('❌ RPC Error:', balanceData.error)
        return tokensWithBalance
      }
      
      const balance = balanceData.result
      console.log(`💰 Raw balance: ${balance}`)
      
      if (balance) {
        const balanceBigInt = BigInt(balance)
        const balanceInMON = Number(balanceBigInt) / 1e18
        
        console.log(`💰 Balance: ${balanceBigInt} wei = ${balanceInMON} MON`)
        
        // แสดง MON token แม้ balance = 0 เพื่อให้เห็นว่าทำงาน
        tokensWithBalance.push({
          address: 'native',
          symbol: 'MON',
          name: 'Monad',
          decimals: 18,
          balance: balance,
          // ไม่ใช้ logo เพื่อให้แสดงตัวอักษร MON แทน
        })
        
        if (balanceBigInt > 0n) {
          console.log(`✅ Found MON balance: ${balanceInMON} MON`)
        } else {
          console.log(`⚠️ MON balance is 0`)
        }
      } else {
        console.log(`❌ No balance received from RPC`)
      }
    } catch (error) {
      console.error('❌ Failed to get native balance:', error)
    }

    // Check for common ERC20 tokens by trying to read their balances
    // This is a more reliable approach than scanning transaction history
    const commonTokenAddresses: string[] = [
      // Add real Monad testnet ERC20 addresses here when available
      // For example:
      // '0x...', // USDC on Monad
      // '0x...', // USDT on Monad
    ]

    for (const tokenAddress of commonTokenAddresses) {
      try {
        const balance = await readContract(config, {
          address: tokenAddress as `0x${string}`,
          abi: ERC20_ABI,
          functionName: 'balanceOf',
          args: [userAddress as `0x${string}`],
        })

        if (balance && BigInt(balance.toString()) > 0n) {
          console.log(`✅ Found ERC20 balance for ${tokenAddress}: ${balance.toString()}`)
          
          // Get token metadata
          try {
            const [symbol, name, decimals] = await Promise.all([
              readContract(config, {
                address: tokenAddress as `0x${string}`,
                abi: [{
                  type: 'function',
                  name: 'symbol',
                  stateMutability: 'view',
                  inputs: [],
                  outputs: [{ name: '', type: 'string' }],
                }],
                functionName: 'symbol',
              }).catch(() => 'UNKNOWN'),
              
              readContract(config, {
                address: tokenAddress as `0x${string}`,
                abi: [{
                  type: 'function',
                  name: 'name',
                  stateMutability: 'view',
                  inputs: [],
                  outputs: [{ name: '', type: 'string' }],
                }],
                functionName: 'name',
              }).catch(() => 'Unknown Token'),
              
              readContract(config, {
                address: tokenAddress as `0x${string}`,
                abi: [{
                  type: 'function',
                  name: 'decimals',
                  stateMutability: 'view',
                  inputs: [],
                  outputs: [{ name: '', type: 'uint8' }],
                }],
                functionName: 'decimals',
              }).catch(() => 18)
            ])

            tokensWithBalance.push({
              address: tokenAddress,
              symbol: symbol as string,
              name: name as string,
              decimals: decimals as number,
              balance: balance.toString(),
            })
          } catch (metadataError) {
            console.error(`Failed to get metadata for ${tokenAddress}:`, metadataError)
          }
        }
      } catch (balanceError) {
        console.error(`Failed to check balance for ${tokenAddress}:`, balanceError)
      }
    }

    console.log(`🎉 Total tokens found: ${tokensWithBalance.length}`)
    return tokensWithBalance
  } catch (error) {
    console.error('❌ Failed to get user token balances:', error)
    return []
  }
}

export function TokenSelectModal({ isOpen, onClose, onSelect }: TokenSelectModalProps) {
  const [query, setQuery] = useState('')
  const [searchTokens, setSearchTokens] = useState<SelectToken[]>([])
  const [userTokens, setUserTokens] = useState<SelectToken[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [isLoadingUserTokens, setIsLoadingUserTokens] = useState(false)
  const { address: userAddress } = useAccount()

  // Show user's tokens with balance when not searching, search results when searching
  const displayTokens = query.trim() ? searchTokens : userTokens

  // We no longer need useReadContracts since we're reading balances manually in loadUserTokens

  // Fetch user's tokens with balances
  const fetchTokens = useCallback(async (searchQuery: string = '') => {
    setIsLoading(true)
    try {
      if (!searchQuery.trim()) {
        setSearchTokens([])
        return
      }

      // If specific address search - check if it's a valid Monad testnet token contract
      if (searchQuery.length === 42 && searchQuery.startsWith('0x')) {
        console.log(`🔍 Searching for token by address: ${searchQuery}`)
        
        try {
          // Try to get token metadata directly from the contract on Monad
          const tokenAddress = searchQuery as `0x${string}`
          
          const [symbol, name, decimals] = await Promise.allSettled([
            readContract(config, {
              address: tokenAddress,
              abi: [{
                type: 'function',
                name: 'symbol',
                stateMutability: 'view',
                inputs: [],
                outputs: [{ name: '', type: 'string' }],
              }],
              functionName: 'symbol',
            }),
            readContract(config, {
              address: tokenAddress,
              abi: [{
                type: 'function',
                name: 'name',
                stateMutability: 'view',
                inputs: [],
                outputs: [{ name: '', type: 'string' }],
              }],
              functionName: 'name',
            }),
            readContract(config, {
              address: tokenAddress,
              abi: [{
                type: 'function',
                name: 'decimals',
                stateMutability: 'view',
                inputs: [],
                outputs: [{ name: '', type: 'uint8' }],
              }],
              functionName: 'decimals',
            })
          ])

          // Check if we got valid token metadata
          if (symbol.status === 'fulfilled' && name.status === 'fulfilled' && decimals.status === 'fulfilled') {
            console.log(`✅ Found valid Monad token: ${symbol.value}`)
            
            const foundToken: SelectToken = {
              address: searchQuery,
              symbol: symbol.value as string,
              name: name.value as string,
              decimals: decimals.value as number,
              safetyLevel: 'VERIFIED'
            }
            
            // Get balance if user is connected
            if (userAddress) {
              try {
                const balance = await readContract(config, {
                  address: tokenAddress,
                  abi: ERC20_ABI,
                  functionName: 'balanceOf',
                  args: [userAddress],
                })
                
                foundToken.balance = balance?.toString() || '0'
                console.log(`💰 Token balance: ${balance?.toString() || '0'}`)
              } catch (error) {
                console.error(`Failed to read balance for ${foundToken.symbol}:`, error)
                foundToken.balance = '0'
              }
            }
            
            setSearchTokens([foundToken])
            return
          } else {
            console.log(`❌ Invalid token contract at address: ${searchQuery}`)
            setSearchTokens([])
            return
          }
        } catch (error) {
          console.error('❌ Failed to fetch token metadata from contract:', error)
          setSearchTokens([])
          return
        }
      }

      // Handle specific token searches
      let searchResults: SelectToken[] = []
      
      // Special handling for MON
      if (searchQuery.toLowerCase().includes('mon')) {
        console.log('🔍 Searching for MON (native token)')
        
        const monToken: SelectToken = {
          address: 'native',
          symbol: 'MON',
          name: 'Monad',
          decimals: 18,
          // ไม่ใช้ logo เพื่อให้แสดงตัวอักษร MON แทน
        }
        
        // Get balance if user is connected
        if (userAddress) {
          try {
            const nativeBalance = await fetch(RPC_URL, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                id: 1,
                jsonrpc: '2.0',
                method: 'eth_getBalance',
                params: [userAddress, 'latest']
              })
            })
            
            const balanceData = await nativeBalance.json()
            const balance = balanceData.result
            
            monToken.balance = balance || '0'
            console.log(`✅ Found MON balance for search: ${balance} (hex)`)
            
            if (balance && BigInt(balance) > 0n) {
              const humanReadable = Number(BigInt(balance)) / Math.pow(10, 18)
              console.log(`💰 MON human-readable: ${humanReadable} MON`)
            }
          } catch (error) {
            console.error('Failed to get MON balance for search:', error)
            monToken.balance = '0'
          }
        }
        
        searchResults.push(monToken)
      }

      // Search for Monad testnet tokens using real Uniswap v2 API
      console.log(`🔍 Searching for tokens on Monad testnet: "${searchQuery}"`)
      
      try {
        const response = await fetch(links.uniswap.search, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            searchQuery: searchQuery.trim(),
            chainIds: [10143], // Monad testnet chain ID
            searchType: "TOKEN",
            page: 1,
            size: 15
          })
        })

        if (response.ok) {
          const data = await response.json()
          console.log(`📊 Uniswap v2 API response:`, data)
          
          if (data.tokens && data.tokens.length > 0) {
            // Filter out spam tokens unless they're explicitly verified
            const validTokens = data.tokens.filter((token: any) => 
              token.isSpam === "FALSE" || token.safetyLevel === "VERIFIED"
            )
            
            console.log(`✅ Found ${validTokens.length} valid tokens (filtered out ${data.tokens.length - validTokens.length} spam tokens)`)
            
            const foundTokens = validTokens.map((token: any) => ({
              address: token.address,
              symbol: token.symbol,
              name: token.name,
              decimals: token.decimals,
              logoUrl: token.logoUrl || undefined,
              safetyLevel: token.safetyLevel,
              balance: '0' // Will be updated if user is connected
            }))
            
            // Get balances for found tokens if user is connected
            if (userAddress && foundTokens.length > 0) {
              console.log(`💰 Getting balances for ${foundTokens.length} tokens...`)
              
              const tokensWithBalances = await Promise.allSettled(
                foundTokens.map(async (token: SelectToken) => {
                  try {
                    const balance = await readContract(config, {
                      address: token.address as `0x${string}`,
                      abi: ERC20_ABI,
                      functionName: 'balanceOf',
                      args: [userAddress],
                    })
                    
                    const balanceString = balance?.toString() || '0'
                    console.log(`💰 ${token.symbol} balance: ${balanceString} (raw) with ${token.decimals} decimals`)
                    
                    // Debug: Calculate human-readable amount
                    if (balance && BigInt(balanceString) > 0n) {
                      const humanReadable = Number(BigInt(balanceString)) / Math.pow(10, token.decimals)
                      console.log(`💰 ${token.symbol} human-readable: ${humanReadable}`)
                    }
                    
                    return {
                      ...token,
                      balance: balanceString
                    }
                  } catch (error) {
                    console.error(`Failed to read balance for ${token.symbol}:`, error)
                    return {
                      ...token,
                      balance: '0'
                    }
                  }
                })
              )
              
              const finalTokens = tokensWithBalances
                .filter((result): result is PromiseFulfilledResult<SelectToken> => result.status === 'fulfilled')
                .map(result => result.value)
              
              searchResults = [...searchResults, ...finalTokens]
            } else {
              searchResults = [...searchResults, ...foundTokens]
            }
            
            console.log(`🎉 Total search results: ${searchResults.length}`)
          } else {
            console.log(`⚠️ No tokens found for query: "${searchQuery}"`)
          }
        } else {
          console.error(`❌ Uniswap v2 API error: ${response.status} ${response.statusText}`)
        }
      } catch (searchError) {
        console.error('❌ Failed to search tokens via Uniswap v2 API:', searchError)
      }

      setSearchTokens(searchResults)
      
    } catch (error) {
      console.error('❌ Failed to fetch tokens:', error)
      setSearchTokens([])
    } finally {
      setIsLoading(false)
    }
  }, [userAddress])

  // Load user's tokens with balance when modal opens or user connects
  const loadUserTokens = useCallback(async () => {
    if (!userAddress) {
      setUserTokens([])
      return
    }

    setIsLoadingUserTokens(true)
    try {
      console.log(`🔍 Scanning wallet ${userAddress} for tokens with balance...`)
      
      // Use the improved method to get user's token balances
      const userTokensFound = await getUserTokenBalances(userAddress)
      
      console.log(`✅ Found ${userTokensFound.length} tokens with balance in wallet:`, userTokensFound)
      setUserTokens(userTokensFound)
    } catch (error) {
      console.error('❌ Failed to load user tokens:', error)
      setUserTokens([])
    } finally {
      setIsLoadingUserTokens(false)
    }
  }, [userAddress])

  // Load user tokens when modal opens or user connects
  useEffect(() => {
    if (isOpen) {
      if (userAddress) {
        loadUserTokens()
      } else {
        fetchTokens() // Load search if no user connected
      }
    }
  }, [isOpen, userAddress, loadUserTokens, fetchTokens])

  // Handle search with debouncing
  useEffect(() => {
    if (!isOpen) return
    
    const timeout = setTimeout(() => {
      if (query.trim()) {
        fetchTokens(query.trim())
      } else {
        fetchTokens()
      }
    }, 300)

    return () => clearTimeout(timeout)
  }, [query, isOpen, fetchTokens])

  // For search tokens, we need to get their balances. For user tokens, balance is already included
  const tokensWithBalances = useMemo(() => {
    return displayTokens // displayTokens already include balance when they are userTokens
  }, [displayTokens])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return tokensWithBalances
    return tokensWithBalances.filter(t =>
      t.symbol.toLowerCase().includes(q) ||
      t.name.toLowerCase().includes(q) ||
      t.address.toLowerCase().includes(q)
    )
  }, [query, tokensWithBalances])

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative w-full max-w-xl rounded-2xl shadow-2xl border border-gray-200 bg-white text-gray-900 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
          <div className="text-sm font-medium text-gray-900">Select token</div>
          <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-md text-gray-600">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-3">
          <div className="relative">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or paste address"
              className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-10 pr-3 py-2.5 outline-none focus:ring-2 focus:ring-brand text-gray-900 placeholder-gray-500"
            />
            <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
          </div>
        </div>

        <div className="max-h-80 overflow-y-auto px-2 pb-2">
          {!query.trim() && (
            <div className="px-4 py-2 mb-2">
              <div className="flex items-center gap-2 text-sm font-medium text-gray-700">
                <div className="w-4 h-4 bg-gray-400 rounded-full flex items-center justify-center">
                  <div className="w-2 h-2 bg-white rounded-full"></div>
                </div>
                Your tokens
              </div>
            </div>
          )}
          
          {(isLoading || isLoadingUserTokens) ? (
            <div className="flex items-center justify-center py-8">
              <div className="w-6 h-6 border-2 border-gray-300 border-t-blue-500 rounded-full animate-spin"></div>
              <span className="ml-2 text-gray-600">Loading tokens...</span>
            </div>
          ) : (
            <>
              {filtered.map((t) => (
                <button
                  key={t.address}
                  onClick={() => { onSelect(t); onClose() }}
                  className="w-full flex items-center justify-between gap-3 p-4 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-2xl mb-2 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    {t.logoUrl ? (
                      <img 
                        src={t.logoUrl} 
                        alt={t.symbol}
                        className="w-9 h-9 rounded-full"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                          const nextEl = e.currentTarget.nextElementSibling as HTMLElement;
                          if (nextEl) nextEl.style.display = 'flex';
                        }}
                      />
                    ) : null}
                    <div 
                      className={`w-9 h-9 rounded-full bg-brand flex items-center justify-center text-xs font-bold text-gray-900 ${t.logoUrl ? 'hidden' : ''}`}
                    >
                      {t.symbol[0]}
                    </div>
                    <div className="text-left">
                      <div className="text-sm font-semibold text-gray-900">{t.symbol}</div>
                      <div className="text-[11px] text-gray-600">
                        {!t.address || t.address === 'native' ? 'Native Token' : `${t.address.slice(0,6)}...${t.address.slice(-4)}`}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    {userAddress && t.balance !== undefined ? (
                      <div className="text-sm font-medium text-gray-900">
                        {formatTokenBalance(t.balance, t.decimals)}
                      </div>
                    ) : userAddress ? (
                      <div className="text-sm text-gray-500">
                        Loading...
                      </div>
                    ) : (
                      <div className="text-sm text-gray-500">
                        Connect wallet
                      </div>
                    )}
                    <div className="flex items-center gap-2 justify-end">
                      <div className="text-[11px] text-gray-600 max-w-[120px] truncate">{t.name}</div>
                      {t.safetyLevel && (
                        <div className={`text-xs px-1.5 py-0.5 rounded text-white ${
                          t.safetyLevel === 'VERIFIED' 
                            ? 'bg-green-500' 
                            : t.safetyLevel === 'STRONG_WARNING'
                            ? 'bg-red-500'
                            : 'bg-yellow-500'
                        }`}>
                          {t.safetyLevel === 'VERIFIED' ? '✓' : '⚠'}
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              ))}
              {filtered.length === 0 && !(isLoading || isLoadingUserTokens) && (
                <div className="text-center text-gray-600 text-sm py-8">
                  {query ? 'No tokens found for this search' : userAddress ? 'No tokens with balance found' : 'Connect your wallet to see your tokens'}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}


