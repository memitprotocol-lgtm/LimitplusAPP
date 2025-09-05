const fs = require('fs')
const path = require('path')

// Check and create ABI placeholder if it doesn't exist
const abiPath = path.join(__dirname, '../src/abi/LimitOrderManager.json')
const abiDir = path.dirname(abiPath)

// Create directory if it doesn't exist
if (!fs.existsSync(abiDir)) {
  fs.mkdirSync(abiDir, { recursive: true })
  console.log('Created abi directory')
}

// Check if ABI file exists
if (!fs.existsSync(abiPath)) {
  console.log('ABI file not found, creating placeholder...')
  
  const placeholderABI = [
    {
      "type": "function",
      "name": "placeLimitOrder",
      "inputs": [
        {"name": "tokenIn", "type": "address"},
        {"name": "tokenOut", "type": "address"},
        {"name": "amountIn", "type": "uint256"},
        {"name": "targetPrice", "type": "uint256"}
      ],
      "outputs": [{"name": "id", "type": "uint256"}],
      "stateMutability": "nonpayable"
    },
    {
      "type": "function",
      "name": "cancel",
      "inputs": [{"name": "id", "type": "uint256"}],
      "outputs": [],
      "stateMutability": "nonpayable"
    },
    {
      "type": "function",
      "name": "executeFill",
      "inputs": [
        {"name": "id", "type": "uint256"},
        {"name": "minOut", "type": "uint256"}
      ],
      "outputs": [],
      "stateMutability": "nonpayable"
    },
    {
      "type": "event",
      "name": "OrderPlaced",
      "inputs": [
        {"name": "id", "type": "uint256", "indexed": true},
        {"name": "user", "type": "address", "indexed": true},
        {"name": "tokenIn", "type": "address", "indexed": false},
        {"name": "tokenOut", "type": "address", "indexed": false},
        {"name": "amountIn", "type": "uint256", "indexed": false},
        {"name": "targetPrice", "type": "uint256", "indexed": false}
      ]
    },
    {
      "type": "event",
      "name": "OrderCancelled",
      "inputs": [
        {"name": "id", "type": "uint256", "indexed": true},
        {"name": "user", "type": "address", "indexed": true}
      ]
    },
    {
      "type": "event",
      "name": "OrderFilled",
      "inputs": [
        {"name": "id", "type": "uint256", "indexed": true},
        {"name": "user", "type": "address", "indexed": true},
        {"name": "amountOut", "type": "uint256", "indexed": false},
        {"name": "tokenOut", "type": "address", "indexed": false}
      ]
    }
  ]
  
  fs.writeFileSync(abiPath, JSON.stringify(placeholderABI, null, 2))
  console.log('Created placeholder ABI file')
} else {
  console.log('ABI file exists')
}

