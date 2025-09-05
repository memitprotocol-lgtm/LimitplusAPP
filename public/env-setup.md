# Environment Setup Guide

To enable wallet connection, create a `.env.local` file in the app directory with:

```env
NEXT_PUBLIC_RPC_URL=https://testnet-rpc.monad.xyz
NEXT_PUBLIC_CHAIN_ID=10143
NEXT_PUBLIC_MANAGER_ADDRESS=
NEXT_PUBLIC_WALLETCONNECT_PID=demo-project-id
```

## Monad Testnet Details
- **RPC URL**: https://testnet-rpc.monad.xyz
- **Chain ID**: 10143 (0x2797)
- **Explorer**: https://testnet.monadexplorer.com
- **Faucet**: Available on the explorer for getting testnet MON

For production, get a real WalletConnect Project ID from https://cloud.walletconnect.com
