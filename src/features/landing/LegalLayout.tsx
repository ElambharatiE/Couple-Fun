import { Link } from 'react-router-dom'
import type { ReactNode } from 'react'
import { Logo } from '@/components/common/common'
import { Button } from '@/components/ui/button'

export function SiteFooter() {
  return (
    <footer className="border-t border-border/60 px-4 py-10 sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 sm:flex-row">
        <div className="flex flex-col items-center gap-1 sm:items-start">
          <Logo />
          <p className="text-xs text-muted-foreground">Your little world. Just the two of you.</p>
        </div>
        <nav aria-label="Footer" className="flex items-center gap-5 text-sm text-muted-foreground">
          <Link to="/privacy" className="hover:text-foreground">Privacy</Link>
          <Link to="/terms" className="hover:text-foreground">Terms</Link>
          <Link to="/login" className="hover:text-foreground">Log in</Link>
        </nav>
      </div>
      <p className="mt-6 text-center text-xs text-muted-foreground">&copy; {new Date().getFullYear()} True Lover</p>
    </footer>
  )
}

export function LegalLayout({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="border-b border-border/60 bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4 sm:px-6">
          <Logo />
          <Button asChild variant="ghost">
            <Link to="/">Back to home</Link>
          </Button>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
        <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Last updated: {updated}</p>
        <div role="note" className="mt-6 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <strong>Draft template.</strong> This document is a plain-language template and has not been reviewed by a lawyer. It must be reviewed by
          counsel and adapted to your jurisdiction and your actual operations before launch.
        </div>
        <div className="mt-8 space-y-8 text-sm leading-relaxed text-foreground/90 [&_h2]:mb-2 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_li]:py-0.5 [&_p+p]:mt-3 [&_ul]:mt-2">
          {children}
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}
