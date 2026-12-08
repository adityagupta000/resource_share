"use client"

import { useState } from "react"
import Link from "next/link"
import Image from "next/image"
import {
  ArrowRight,
  BookOpen,
  CheckSquare,
  Menu,
  Search,
  X,
} from "lucide-react"
import { ThemeToggle } from "@/components/theme-toggle"
import { Button } from "@/components/ui/button"
import { PreviewEntry } from "@/components/preview/preview-entry"

const navigation = [
  { href: "#features", label: "What you can do" },
  { href: "#how-it-helps", label: "How it helps" },
]

const tools = [
  {
    number: "01",
    icon: BookOpen,
    title: "Find your course materials",
    description: "Notes and past papers, organized by semester and branch.",
  },
  {
    number: "02",
    icon: CheckSquare,
    title: "Keep deadlines in view",
    description: "Track assignments and know what needs attention next.",
  },
  {
    number: "03",
    icon: Search,
    title: "Help lost things get home",
    description: "Post or find belongings around your campus.",
  },
]

const features = [
  {
    label: "STUDY",
    title: "Materials that make sense",
    description:
      "Share notes, guides, and previous papers with the people taking the same courses.",
  },
  {
    label: "STAY ON TRACK",
    title: "A clearer view of your week",
    description:
      "Keep due dates and priorities together instead of scattered across apps and messages.",
  },
  {
    label: "LOOK OUT FOR EACH OTHER",
    title: "A campus that helps itself",
    description:
      "Make it easier to pass useful resources along and reconnect people with lost belongings.",
  },
]

export default function HomePage() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  const closeMobileMenu = () => setMobileMenuOpen(false)

  return (
    <div className="min-h-svh bg-background">
      <a
        href="#main-content"
        className="sr-only z-[60] rounded-md bg-background px-4 py-2 text-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-50 bg-background/95 backdrop-blur">
        <div className="container mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="CampusConnect home"
          >
            <Image
              src="/icon.svg"
              alt=""
              width={36}
              height={36}
              className="h-9 w-9 shrink-0"
            />
            <span className="text-base font-bold tracking-tight sm:text-lg">
              CampusConnect
            </span>
          </Link>

          <nav aria-label="Main navigation" className="hidden items-center gap-7 md:flex">
            {navigation.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="hidden items-center gap-2 md:flex">
            <ThemeToggle />
            <Button asChild variant="ghost" className="font-medium">
              <Link href="/auth/login">Sign in</Link>
            </Button>
            <Button asChild variant="destructive" className="font-semibold">
              <Link href="#preview">Try a demo</Link>
            </Button>
            <Button asChild className="font-semibold">
              <Link href="/auth/sign-up">
                Join CampusConnect
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>

          <button
            type="button"
            className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-border md:hidden"
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-navigation"
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            {mobileMenuOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>

        {mobileMenuOpen && (
          <nav
            id="mobile-navigation"
            aria-label="Mobile navigation"
            className="border-t border-border bg-background px-4 py-4 md:hidden"
          >
            <div className="mx-auto flex max-w-7xl flex-col gap-2">
              {navigation.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={closeMobileMenu}
                  className="rounded-md px-3 py-2.5 text-sm font-medium hover:bg-muted"
                >
                  {item.label}
                </Link>
              ))}
              <Button asChild variant="destructive" className="mt-1 w-full font-semibold">
                <Link href="#preview" onClick={closeMobileMenu}>
                  Try a demo
                </Link>
              </Button>
              <div className="mt-2 flex items-center gap-2 border-t border-border pt-3">
                <ThemeToggle />
                <Button asChild variant="outline" className="flex-1">
                  <Link href="/auth/login" onClick={closeMobileMenu}>
                    Sign in
                  </Link>
                </Button>
                <Button asChild className="flex-1">
                  <Link href="/auth/sign-up" onClick={closeMobileMenu}>
                    Join
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </div>
          </nav>
        )}
      </header>

      <main id="main-content">
        <section>
          <div className="container mx-auto grid max-w-7xl items-center gap-12 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:px-8 lg:py-24">
            <div className="max-w-2xl">
              <p className="mb-5 flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                <span className="h-2 w-2 rounded-full bg-primary" />
                A shared space for student life
              </p>
              <h1 className="text-balance text-4xl font-semibold leading-[1.04] tracking-[-0.04em] sm:text-5xl lg:text-7xl">
                Campus life,
                <span className="block text-primary">with fewer loose ends.</span>
              </h1>
              <p className="mt-6 max-w-xl text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">
                Find course notes, keep deadlines in view, and help lost
                belongings find their way back. The useful parts of campus life,
                together in one place.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Button asChild size="lg" className="w-full sm:w-auto">
                  <Link href="/auth/sign-up">
                    Create your account
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline" className="w-full sm:w-auto">
                  <Link href="#features">See what you can do</Link>
                </Button>
              </div>
              <p className="mt-5 text-sm text-muted-foreground">
                Made for students. Useful from your first week onward.
              </p>
            </div>

            <aside
              aria-label="CampusConnect tools"
              className="rounded-xl border border-border bg-card p-5 sm:p-7"
            >
              <div className="flex items-center justify-between gap-4 border-b border-border pb-5">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
                    CampusConnect
                  </p>
                  <h2 className="mt-2 text-xl font-semibold tracking-tight sm:text-2xl">
                    The everyday essentials
                  </h2>
                </div>
                <span className="hidden rounded-md border border-border px-2.5 py-1 text-xs text-muted-foreground sm:inline-flex">
                  For campus life
                </span>
              </div>

              <ol className="divide-y divide-border">
                {tools.map((tool) => (
                  <li
                    key={tool.number}
                    className="grid grid-cols-[2rem_2.5rem_1fr] items-start gap-3 py-5 sm:grid-cols-[2.5rem_2.75rem_1fr] sm:gap-4"
                  >
                    <span className="pt-2 text-xs font-medium tabular-nums text-muted-foreground">
                      {tool.number}
                    </span>
                    <span className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary sm:h-11 sm:w-11">
                      <tool.icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-semibold leading-6">{tool.title}</h3>
                      <p className="mt-1 text-sm leading-6 text-muted-foreground">
                        {tool.description}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="border-t border-border pt-4 text-sm text-muted-foreground">
                Small tools for the things that make up a semester.
              </p>
            </aside>
          </div>
        </section>

        <section id="features" className="scroll-mt-20">
          <div className="container mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-primary">
                One campus, shared
              </p>
              <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
                Built around the things students actually need.
              </h2>
            </div>

            <div
              id="how-it-helps"
              className="mt-10 grid gap-x-8 gap-y-9 md:grid-cols-3"
            >
              {features.map((feature) => (
                <article
                  key={feature.label}
                  className="scroll-mt-24 border-t-2 border-primary/50 pt-5"
                >
                  <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground">
                    {feature.label}
                  </p>
                  <h3 className="mt-3 text-lg font-semibold tracking-tight">
                    {feature.title}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    {feature.description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section
          id="preview"
          aria-label="Explore CampusConnect"
          className="scroll-mt-20"
        >
          <div className="container mx-auto max-w-7xl px-4 pb-14 sm:px-6 sm:pb-16 lg:px-8">
            <PreviewEntry />
          </div>
        </section>

        <section className="bg-muted/30">
          <div className="container mx-auto flex max-w-7xl flex-col gap-6 px-4 py-12 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                Make campus a little easier.
              </h2>
              <p className="mt-2 text-muted-foreground">
                Start with one useful thing. Find the rest when you need it.
              </p>
            </div>
            <Button asChild size="lg" className="w-full md:w-auto">
              <Link href="/auth/sign-up">
                Get started
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </section>
      </main>

      <footer>
        <div className="container mx-auto flex max-w-7xl flex-col gap-3 px-4 py-6 text-sm sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
          <Link href="/" className="font-semibold tracking-tight">
            CampusConnect
          </Link>
          <p className="text-muted-foreground">
            A little more connected. A little less complicated.
          </p>
        </div>
      </footer>
    </div>
  )
}
