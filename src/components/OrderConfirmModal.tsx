'use client'

import { ArrowUpDown } from 'lucide-react'
import { Button } from './ui/Button'
import { formatFeeTier } from '@/lib/uniswap'
import { Token, OrderPreview } from '@/types/order'

interface OrderConfirmModalProps {
  sellToken: Token
  buyToken: Token
  sellAmount: string
  targetPrice: string
  marketPrice: number | null
  orderPreview: OrderPreview & { willCreatePool?: boolean; createPoolData?: string }
  isPending: boolean
  isConfirming: boolean
  txStatus: 'idle' | 'pending' | 'success' | 'error' | 'rejected'
  writeError?: Error | null
  getTokenBalance: (token: Token) => string
  onConfirm: () => void
  onCancel: () => void
  onRetry: () => void
}

export function OrderConfirmModal({
  sellToken,
  buyToken,
  sellAmount,
  targetPrice,
  marketPrice,
  orderPreview,
  isPending,
  isConfirming,
  txStatus,
  writeError,
  getTokenBalance,
  onConfirm,
  onCancel,
  onRetry
}: OrderConfirmModalProps) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-gray-900">Confirm Limit Order</h3>
        <button
          onClick={onCancel}
          className="text-gray-500 hover:text-gray-700 text-sm"
        >
          ← Back to Edit
        </button>
      </div>

      {/* Order Summary */}
      <div className="bg-gray-50 rounded-lg p-4 space-y-3">
        <div className="flex justify-between items-center">
          <span className="text-gray-800 font-medium">Sell</span>
          <div className="text-right">
            <div className="font-bold text-gray-900 text-lg">{sellAmount} {sellToken.symbol}</div>
            <div className="text-sm text-gray-700">Balance: {getTokenBalance(sellToken)}</div>
          </div>
        </div>

        <div className="flex justify-center">
          <ArrowUpDown className="w-4 h-4 text-gray-400" />
        </div>

        <div className="flex justify-between items-center">
          <span className="text-gray-800 font-medium">Buy (Expected)</span>
          <div className="text-right">
            <div className="font-bold text-gray-900 text-lg">{orderPreview.expectedOutput} {buyToken.symbol}</div>
            <div className="text-sm text-gray-700">At target price</div>
          </div>
        </div>
      </div>

      {/* Order Details */}
      <div className="space-y-3">
        <h4 className="font-medium text-gray-900">Order Details</h4>
        <div className="space-y-2 text-sm">
                      <div className="flex justify-between">
              <span className="text-gray-800">Your Input Price</span>
              <span className="font-medium text-gray-900">{targetPrice} {buyToken.symbol}/{sellToken.symbol}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-800">Actual Target Price</span>
              <span className="font-semibold text-gray-900">{orderPreview.targetPriceFloat.toFixed(6)} {buyToken.symbol}/{sellToken.symbol}</span>
            </div>
          <div className="flex justify-between">
            <span className="text-gray-800">Current Market Price</span>
            <span className="font-semibold text-gray-900">
              {marketPrice ? `${marketPrice.toFixed(5)} ${buyToken.symbol}/${sellToken.symbol}` : '--'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-800">Pool Fee</span>
            <span className="font-semibold text-gray-900">{formatFeeTier(orderPreview.feeTier)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-800">Protocol Fee</span>
            <span className="font-semibold text-gray-900">0% (No fee on orders)</span>
          </div>
          {orderPreview.willCreatePool && (
            <div className="flex justify-between">
              <span className="text-gray-800">Pool Status</span>
              <span className="font-semibold text-blue-600">🚀 Will create new pool</span>
            </div>
          )}
        </div>
      </div>

      {/* Price Adjustment Notice */}
      {parseFloat(targetPrice) !== orderPreview.targetPriceFloat && (
        <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
          <div className="text-sm text-blue-800">
            <div className="font-medium mb-1">📏 Price Adjustment</div>
            <div>Your target price has been adjusted from <strong>{targetPrice}</strong> to <strong>{orderPreview.targetPriceFloat.toFixed(6)}</strong> to align with the pool&apos;s tick spacing. This ensures your order can be executed properly.</div>
          </div>
        </div>
      )}

      {/* Risk Warning */}
      <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
        <div className="text-sm text-amber-800">
          <div className="font-medium mb-1">⚠️ Order Execution</div>
          <div>
            {orderPreview.willCreatePool 
              ? "A new pool will be created at your target price. You&apos;ll be the first liquidity provider and earn pool fees immediately. Your order will be executed when others trade through your price range."
              : "Your order will be executed when the market price reaches or exceeds your target price. You may earn pool fees while waiting."
            }
          </div>
        </div>
      </div>

      {/* Transaction Status */}
      {txStatus === 'success' && (
        <div className="p-3 bg-green-50 border border-green-200 rounded-lg">
          <div className="text-sm text-green-800">
            <div className="font-medium mb-1">✅ Order Placed Successfully!</div>
            <div>Your limit order has been created and is now active.</div>
          </div>
        </div>
      )}

      {txStatus === 'rejected' && (
        <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg">
          <div className="text-sm text-gray-700">
            <div className="font-medium mb-1">❌ Transaction Rejected</div>
            <div>You rejected the transaction. You can try again if needed.</div>
          </div>
        </div>
      )}

      {txStatus === 'error' && writeError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg">
          <div className="text-sm text-red-800">
            <div className="font-medium mb-1">❌ Transaction Failed</div>
            <div className="mb-2">{writeError.message}</div>
            <button 
              onClick={onRetry}
              className="text-red-700 hover:text-red-900 font-medium underline"
            >
              Try Again
            </button>
          </div>
        </div>
      )}

      {/* Confirm Buttons */}
      <div className="flex gap-3">
        <Button
          onClick={onCancel}
          variant="secondary"
          className="flex-1"
          disabled={txStatus === 'success'}
        >
          {txStatus === 'success' ? 'Closing...' : 'Cancel'}
        </Button>
        <Button
          onClick={txStatus === 'error' ? onRetry : onConfirm}
          className="flex-1"
          disabled={isPending || isConfirming || txStatus === 'success'}
          isLoading={isPending || isConfirming}
        >
          {txStatus === 'success' ? '✅ Order Created' :
           txStatus === 'error' ? 'Retry Transaction' :
           txStatus === 'rejected' ? 'Try Again' :
           isPending ? 'Submitting...' :
           isConfirming ? 'Confirming...' :
           'Confirm & Place Order'}
        </Button>
      </div>
    </div>
  )
}
