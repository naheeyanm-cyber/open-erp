import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'OpenHR',
  description: 'Open-source HR & ERP: time tracking, leave, advances, documents and more.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans antialiased">{children}</body>
    </html>
  )
}
