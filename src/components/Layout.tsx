import type { ReactNode } from 'react'

export function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-full max-w-md mx-auto flex flex-col">
      {children}
    </div>
  )
}
