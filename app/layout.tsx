import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'
import { Providers } from './providers'

const inter = Inter({ subsets: ['latin'] })

export const metadata: Metadata = {
  title: 'BOND Limit Order',
  description: 'Decentralized Limit Orders on Monad',
  icons: {
    icon: '/favicon.ico',
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body className={inter.className}>
        <div className="min-h-screen bg-brand">
          <Providers>
            <div className="container mx-auto px-4 py-6 max-w-app">
              {children}
            </div>
          </Providers>
        </div>
      </body>
    </html>
  )
}
