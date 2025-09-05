import { formatUnits, parseUnits } from 'viem'

// Format address to show first 6 and last 4 characters
export function formatAddress(address: string): string {
  if (!address) return ''
  return `${address.slice(0, 6)}...${address.slice(-4)}`
}

// Format token amount with appropriate decimals
export function formatTokenAmount(
  amount: bigint | string,
  decimals: number = 18,
  displayDecimals: number = 4
): string {
  if (!amount) return '0'
  const formatted = formatUnits(BigInt(amount), decimals)
  const num = parseFloat(formatted)
  
  if (num === 0) return '0'
  if (num < 0.0001) return '< 0.0001'
  
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: displayDecimals,
  })
}

// Format price with appropriate precision
export function formatPrice(price: number | string): string {
  const num = typeof price === 'string' ? parseFloat(price) : price
  
  if (num === 0) return '0'
  if (num < 0.000001) return '< 0.000001'
  if (num < 1) return num.toFixed(6)
  if (num < 1000) return num.toFixed(4)
  
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

// Parse token amount to bigint
export function parseTokenAmount(
  amount: string,
  decimals: number = 18
): bigint {
  if (!amount || amount === '') return 0n
  try {
    return parseUnits(amount, decimals)
  } catch {
    return 0n
  }
}

// Format transaction hash for display
export function formatTxHash(hash: string): string {
  if (!hash) return ''
  return `${hash.slice(0, 10)}...${hash.slice(-8)}`
}

// Format balance for token lists - compact display for large numbers
export function formatTokenBalance(
  balance: string | number,
  decimals: number = 18,
  compact: boolean = true
): string {
  if (!balance || balance === '0') return '0'
  
  let num: number
  if (typeof balance === 'string') {
    try {
      // Normalize and validate
      const balanceBigInt = BigInt(balance)
      if (balanceBigInt < 0n) return '0'

      // Clamp decimals to a sane range and make it an integer
      let safeDecimals = Number.isFinite(decimals) && decimals >= 0 ? Math.floor(decimals) : 18
      if (safeDecimals > 36) safeDecimals = 36

      try {
        num = parseFloat(formatUnits(balanceBigInt, safeDecimals))
      } catch (formatError) {
        console.error('formatUnits failed, using manual calculation:', formatError)
        // Manual calculation using pure BigInt to avoid Number overflow/Infinity
        const divisor = 10n ** BigInt(safeDecimals)
        const wholePart = balanceBigInt / divisor
        const fracPart = balanceBigInt % divisor

        const wholeStr = wholePart.toString()
        const fracStrFull = fracPart.toString().padStart(safeDecimals, '0')
        // Trim trailing zeros for readability
        const fracStr = fracStrFull.replace(/0+$/, '')
        const combined = fracStr.length > 0 ? `${wholeStr}.${fracStr}` : wholeStr

        num = Number(combined)

        // Fallback if still not finite (extremely huge numbers)
        if (!Number.isFinite(num)) {
          const digits = wholeStr.length
          if (digits >= 10) {
            // ~ Billions and above
            const head = wholeStr.slice(0, Math.max(1, digits - 9))
            const tail = wholeStr.slice(Math.max(0, digits - 9), Math.max(0, digits - 7))
            return `${head}${tail ? '.' + tail : ''}B`
          }
          if (digits >= 7) {
            // ~ Millions
            const head = wholeStr.slice(0, Math.max(1, digits - 6))
            const tail = wholeStr.slice(Math.max(0, digits - 6), Math.max(0, digits - 4))
            return `${head}${tail ? '.' + tail : ''}M`
          }
          if (digits >= 4) {
            // ~ Thousands
            const head = wholeStr.slice(0, Math.max(1, digits - 3))
            const tail = wholeStr.slice(Math.max(0, digits - 3), Math.max(0, digits - 1))
            return `${head}${tail ? '.' + tail : ''}K`
          }
          // Small but non-finite parse case, just return combined string safely shortened
          return combined.slice(0, 18)
        }
      }
    } catch (error) {
      // Fallback if BigInt conversion fails
      console.error('Error formatting balance:', error)
      return '--'
    }
  } else {
    num = balance
  }
  
  if (num === 0) return '0'
  if (num < 0.000001) return '< 0.000001'
  
  if (!compact) {
    return num.toLocaleString('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 6,
    })
  }
  
  // Compact format for large numbers
  if (num >= 1_000_000_000) {
    return (num / 1_000_000_000).toFixed(2) + 'B'
  }
  if (num >= 1_000_000) {
    return (num / 1_000_000).toFixed(2) + 'M'
  }
  if (num >= 1_000) {
    return (num / 1_000).toFixed(2) + 'K'
  }
  if (num >= 1) {
    return num.toFixed(4)
  }
  if (num >= 0.01) {
    return num.toFixed(4)
  }
  if (num >= 0.0001) {
    return num.toFixed(6)
  }
  
  return '< 0.0001'
}

