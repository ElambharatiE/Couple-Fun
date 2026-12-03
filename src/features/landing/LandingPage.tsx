import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight, BookHeart, Brain, Calendar, Flame, Gamepad2, Gift, Heart, Images, KeyRound, Lock, Menu, MessageCircleHeart,
  Moon, Music2, PenLine, Scissors, ShieldCheck, Sparkles, Sun, Target, Trophy, UserRoundCheck, Wand2, X, type LucideIcon,
} from 'lucide-react'
import { Logo } from '@/components/common/common'
import { SiteFooter } from './LegalLayout'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/providers/AuthProvider'
import { useTheme } from '@/providers/ThemeProvider'
import { cn } from '@/lib/utils'

interface Feature {
  icon: LucideIcon
  title: string
  body: string
}

const FEATURES: Feature[] = [
  { icon: MessageCircleHeart, title: 'Private chat & calls', body: 'A conversation space for just the two of you, with reactions, voice notes, photos and calls.' },
  { icon: KeyRound, title: 'Couple code & QR connect', body: 'Share a one-time couple code or QR to link up. Once two people are connected, nobody else can join.' },
  { icon: Gamepad2, title: 'Games hub', body: 'Play together: quizzes, would-you-rather, and playful ways to learn something new about each other.' },
  { icon: Target, title: 'Daily challenges', body: 'A small prompt each day to keep the spark going, one sweet thing at a time.' },
  { icon: Gift, title: 'Love Points & rewards', body: 'Earn Love Points together and redeem rewards for each other, from a back rub to a date night.' },
  { icon: Brain, title: 'AI Love Mediator & Romantic Assistant', body: 'Optional AI help to talk through a disagreement or plan something thoughtful. Only the text you choose to submit is sent.' },
  { icon: Gift, title: 'Wishlists', body: 'Keep gift ideas in one place. Turn on surprise protection so claimed gifts stay hidden from the person receiving them.' },
  { icon: Calendar, title: 'Shared calendar', body: 'Plans, dates and reminders. Anniversaries are added for you.' },
  { icon: Images, title: 'Memories & On This Day', body: 'Save moments with photos and notes, then look back at what happened on this day in past years.' },
  { icon: BookHeart, title: 'Journal', body: 'Write privately, or share an entry with your partner when you are ready.' },
  { icon: Scissors, title: 'Scrapbook', body: 'Arrange photos, stickers and notes into pages you can revisit together.' },
  { icon: PenLine, title: 'Drawing', body: 'Sketch something silly or sweet and send it to your partner.' },
  { icon: Music2, title: 'Listen & watch together', body: 'Share a song or a video link and enjoy it side by side.' },
  { icon: Flame, title: 'Streaks', body: 'Keep a daily streak going by showing up for each other.' },
  { icon: Trophy, title: 'Levels & achievements', body: 'Grow your level as a couple and unlock achievements along the way.' },
]

const STEPS = [
  { n: '1', title: 'Create your account', body: 'Sign up with your email and set up your profile in a minute.' },
  { n: '2', title: 'Connect with your person', body: 'Create a couple code and share it or its QR. Your partner enters it to join.' },
  { n: '3', title: 'Build your little world', body: 'Chat, play, plan and save memories in a space only the two of you can open.' },
]

const PRIVACY_POINTS = [
  { icon: Lock, title: 'Private by design', body: 'Your space is not public and has no feed, no followers and no ads.' },
  { icon: UserRoundCheck, title: 'Two people only', body: 'A couple has exactly two members. Access is tied to your connection, and ends when it does.' },
  { icon: ShieldCheck, title: 'Enforced in the database', body: 'Row-level security rules in the database decide who can read each row. Photos and files live in private storage.' },
]

const HEARTS = [
  { left: '8%', size: 18, delay: '0s', duration: '14s' },
  { left: '22%', size: 12, delay: '3s', duration: '11s' },
  { left: '38%', size: 22, delay: '6s', duration: '16s' },
  { left: '56%', size: 14, delay: '1.5s', duration: '12s' },
  { left: '71%', size: 20, delay: '4.5s', duration: '15s' },
  { left: '88%', size: 13, delay: '8s', duration: '13s' },
]

const LANDING_CSS = `
@keyframes tl-hearts-rise { 0% { transform: translateY(0) rotate(-8deg); opacity: 0 } 10% { opacity: .55 } 90% { opacity: .35 } 100% { transform: translateY(-520px) rotate(10deg); opacity: 0 } }
@keyframes tl-glow { 0%, 100% { transform: scale(1); opacity: .55 } 50% { transform: scale(1.12); opacity: .8 } }
.tl-heart { animation: tl-hearts-rise var(--d, 14s) ease-in-out var(--delay, 0s) infinite; }
.tl-glow { animation: tl-glow 8s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { .tl-heart, .tl-glow { animation: none; } .tl-heart { opacity: .25; } }
`

function ThemeToggle() {
  const { resolved, setTheme } = useTheme()
  const dark = resolved === 'dark'
  return (
    <Button variant="ghost" size="icon" aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} onClick={() => setTheme(dark ? 'light' : 'dark')}>
      {dark ? <Sun /> : <Moon />}
    </Button>
  )
}

const NAV_LINKS = [
  { href: '#features', label: 'Features' },
  { href: '#how-it-works', label: 'How it works' },
  { href: '#privacy', label: 'Privacy' },
]

function Nav() {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)

  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-xl">
      <nav aria-label="Main" className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Logo />
        <div className="hidden items-center gap-6 md:flex">
          {NAV_LINKS.map((l) => (
            <a key={l.href} href={l.href} className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
              {l.label}
            </a>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <ThemeToggle />
          {user ? (
            <Button asChild variant="gradient" className="hidden sm:inline-flex">
              <Link to="/app">Open app</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost" className="hidden sm:inline-flex">
                <Link to="/login">Log in</Link>
              </Button>
              <Button asChild variant="gradient" className="hidden sm:inline-flex">
                <Link to="/signup">Sign up free</Link>
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            aria-controls="landing-mobile-menu"
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X /> : <Menu />}
          </Button>
        </div>
      </nav>
      {open && (
        <div id="landing-mobile-menu" className="animate-fade-in border-t border-border/60 bg-background px-4 pb-4 pt-2 md:hidden">
          <div className="flex flex-col">
            {NAV_LINKS.map((l) => (
              <a key={l.href} href={l.href} onClick={close} className="rounded-lg px-2 py-3 text-sm font-medium hover:bg-secondary">
                {l.label}
              </a>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            {user ? (
              <Button asChild variant="gradient" className="flex-1">
                <Link to="/app" onClick={close}>Open app</Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="outline" className="flex-1">
                  <Link to="/login" onClick={close}>Log in</Link>
                </Button>
                <Button asChild variant="gradient" className="flex-1">
                  <Link to="/signup" onClick={close}>Sign up free</Link>
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  )
}

function Hero() {
  const { user } = useAuth()
  return (
    <section className="gradient-hero relative isolate overflow-hidden">
      <div aria-hidden className="tl-glow pointer-events-none absolute left-1/2 top-10 -z-10 h-72 w-72 -translate-x-1/2 rounded-full bg-brand-rose/30 blur-3xl sm:h-96 sm:w-96" />
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        {HEARTS.map((h, i) => (
          <Heart
            key={i}
            className="tl-heart absolute bottom-0 text-brand-rose"
            style={{ left: h.left, width: h.size, height: h.size, '--d': h.duration, '--delay': h.delay } as CSSProperties}
            fill="currentColor"
          />
        ))}
      </div>
      <div className="mx-auto max-w-4xl px-4 pb-20 pt-16 text-center sm:px-6 sm:pb-28 sm:pt-24">
        <span className="glass inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium text-muted-foreground">
          <Sparkles className="h-3.5 w-3.5 text-brand-rose" aria-hidden /> A private app for couples
        </span>
        <h1 className="mt-6 font-display text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">
          <span className="text-gradient">Your little world.</span>
          <br />
          Just the two of you.
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-base text-muted-foreground sm:text-lg">
          True Lover is a private home for your relationship: chat, play, plan, remember and grow together, in a space only the two of you can open.
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          {user ? (
            <Button asChild size="lg" variant="gradient">
              <Link to="/app">Open app <ArrowRight /></Link>
            </Button>
          ) : (
            <>
              <Button asChild size="lg" variant="gradient">
                <Link to="/signup">Create your space <ArrowRight /></Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link to="/login">I already have an account</Link>
              </Button>
            </>
          )}
        </div>
        <p className="mt-4 text-xs text-muted-foreground">You must be 13 or older. Both partners need their own account.</p>
      </div>
    </section>
  )
}

function SectionHeading({ eyebrow, title, body }: { eyebrow: string; title: string; body?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-xs font-semibold uppercase tracking-widest text-brand-rose">{eyebrow}</p>
      <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h2>
      {body && <p className="mt-3 text-muted-foreground">{body}</p>}
    </div>
  )
}

function Features() {
  return (
    <section id="features" className="scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24">
      <div className="mx-auto max-w-6xl">
        <SectionHeading eyebrow="Everything in one place" title="Made for the two of you" body="Fifteen ways to stay close, all in one private app." />
        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <li key={f.title} className="group rounded-2xl border border-border bg-card p-5 shadow-soft transition-all hover:-translate-y-0.5 hover:shadow-glow">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-brand-rose/20 to-brand-lavender/30 text-brand-burgundy dark:text-brand-blush">
                <f.icon className="h-5 w-5" aria-hidden />
              </span>
              <h3 className="mt-4 font-sans text-base font-semibold">{f.title}</h3>
              <p className="mt-1.5 text-sm text-muted-foreground">{f.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-20 bg-secondary/40 px-4 py-16 sm:px-6 sm:py-24">
      <div className="mx-auto max-w-5xl">
        <SectionHeading eyebrow="How it works" title="Up and running in three steps" />
        <ol className="mt-12 grid gap-6 md:grid-cols-3">
          {STEPS.map((s) => (
            <li key={s.n} className="relative rounded-2xl border border-border bg-card p-6 shadow-soft">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-brand-rose to-brand-burgundy font-display text-lg font-semibold text-white">
                {s.n}
              </span>
              <h3 className="mt-4 font-sans text-base font-semibold">{s.title}</h3>
              <p className="mt-1.5 text-sm text-muted-foreground">{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

function PrivacySection() {
  return (
    <section id="privacy" className="scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24">
      <div className="mx-auto max-w-5xl">
        <SectionHeading
          eyebrow="Privacy & security"
          title="Your relationship is nobody else's business"
          body="We built True Lover so that what you share stays between you and your partner."
        />
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {PRIVACY_POINTS.map((p) => (
            <div key={p.title} className="rounded-2xl border border-border bg-card p-6 shadow-soft">
              <p.icon className="h-6 w-6 text-brand-rose" aria-hidden />
              <h3 className="mt-3 font-sans text-base font-semibold">{p.title}</h3>
              <p className="mt-1.5 text-sm text-muted-foreground">{p.body}</p>
            </div>
          ))}
        </div>
        <p className="mt-6 text-center text-sm text-muted-foreground">
          Read the full details in our <Link to="/privacy" className="font-medium text-primary underline-offset-4 hover:underline">Privacy Policy</Link>.
        </p>
      </div>
    </section>
  )
}

function FinalCta() {
  const { user } = useAuth()
  return (
    <section className="px-4 pb-16 sm:px-6 sm:pb-24">
      <div className={cn('mx-auto max-w-4xl rounded-3xl bg-gradient-to-br from-brand-burgundy via-brand-burgundy to-brand-rose p-8 text-center text-white shadow-glow sm:p-14')}>
        <Wand2 className="mx-auto h-8 w-8 opacity-90" aria-hidden />
        <h2 className="mt-4 font-display text-3xl font-semibold sm:text-4xl">Ready to start your little world?</h2>
        <p className="mx-auto mt-3 max-w-xl text-white/80">It takes about a minute to set up. Then invite the person you love.</p>
        <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
          {user ? (
            <Button asChild size="lg" className="bg-white text-brand-burgundy hover:bg-white/90">
              <Link to="/app">Open app</Link>
            </Button>
          ) : (
            <>
              <Button asChild size="lg" className="bg-white text-brand-burgundy hover:bg-white/90">
                <Link to="/signup">Sign up free</Link>
              </Button>
              <Button asChild size="lg" variant="ghost" className="text-white hover:bg-white/10 hover:text-white">
                <Link to="/login">Log in</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </section>
  )
}

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <style>{LANDING_CSS}</style>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2">
        Skip to content
      </a>
      <Nav />
      <main id="main">
        <Hero />
        <Features />
        <HowItWorks />
        <PrivacySection />
        <FinalCta />
      </main>
      <SiteFooter />
    </div>
  )
}
