"use client"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { BookOpen, CheckSquare, Users, ArrowRight, Zap, Menu, X } from "lucide-react"
import Link from "next/link"
import { ThemeToggle } from "@/components/theme-toggle"
import { useState, useEffect } from "react"

export default function HomePage() {
  const [isScrolled, setIsScrolled] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 0)
    }
    window.addEventListener("scroll", handleScroll)
    return () => window.removeEventListener("scroll", handleScroll)
  }, [])

  return (
    <div className="min-h-svh bg-background">
      {/* Navigation */}
      <header
        className={`sticky top-0 z-50 w-full border-b-2 border-border bg-background transition-all duration-300 ${
          isScrolled ? "shadow-lg" : ""
        }`}
      >
        <div className="container mx-auto flex h-16 items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border-2 border-primary bg-black">
              <BookOpen className="h-5 w-5 text-primary" />
            </div>
            <span className="text-lg font-bold uppercase tracking-wider">CampusConnect</span>
          </Link>
          <div className="hidden items-center gap-3 md:flex">
            <ThemeToggle />
            <Button asChild variant="ghost" size="sm" className="font-semibold uppercase">
              <Link href="/auth/login">Sign in</Link>
            </Button>
            <Button asChild size="sm" className="border-2 border-primary font-semibold uppercase rounded-lg">
              <Link href="/auth/sign-up">Get Started</Link>
            </Button>
          </div>
          {/* Mobile Menu Button */}
          <button className="md:hidden p-2" onClick={() => setMobileMenuOpen(!mobileMenuOpen)}>
            {mobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
        {/* Mobile Menu */}
        {mobileMenuOpen && (
          <div className="border-t-2 border-border bg-background md:hidden">
            <div className="flex flex-col gap-3 px-4 py-4">
              <ThemeToggle />
              <Button asChild variant="ghost" size="sm" className="font-semibold uppercase justify-start">
                <Link href="/auth/login">Sign in</Link>
              </Button>
              <Button
                asChild
                size="sm"
                className="border-2 border-primary font-semibold uppercase rounded-lg justify-start"
              >
                <Link href="/auth/sign-up">Get Started</Link>
              </Button>
            </div>
          </div>
        )}
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:24px_24px]" />
        <div className="container mx-auto px-4 py-20 md:py-32">
          <div className="mx-auto max-w-3xl text-center space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
            <div className="inline-flex items-center gap-2 border-2 border-primary/30 bg-primary/5 px-4 py-1.5 text-sm font-bold uppercase tracking-wide rounded-lg hover:border-primary hover:bg-primary/10 transition-all duration-300">
              <Zap className="h-4 w-4 text-primary animate-pulse" />
              <span>Your Campus, Connected</span>
            </div>
            <h1 className="text-balance text-4xl font-bold uppercase tracking-tight md:text-6xl">
              Everything your campus needs, <span className="text-primary">in one place</span>
            </h1>
            <p className="text-pretty text-lg font-mono text-muted-foreground md:text-xl">
              Share resources by semester, track assignments, and connect with your campus community. Built tough for
              students.
            </p>
            <div className="flex flex-col items-center justify-center gap-4 pt-4 sm:flex-row">
              <Button
                asChild
                size="lg"
                className="w-full border-2 border-primary font-bold uppercase rounded-lg sm:w-auto hover:scale-105 transition-transform duration-200"
              >
                <Link href="/auth/sign-up">
                  Get Started Free
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
              <Button
                asChild
                variant="outline"
                size="lg"
                className="w-full border-2 border-primary bg-transparent font-bold uppercase rounded-lg sm:w-auto hover:bg-primary/10 transition-all duration-200"
              >
                <Link href="#features">Learn More</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section id="features" className="border-t-2 border-border bg-muted/10 py-20 md:py-24">
        <div className="container mx-auto px-4">
          <div className="mx-auto mb-16 max-w-2xl text-center space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-700 delay-200">
            <h2 className="text-3xl font-bold uppercase tracking-tight md:text-4xl">Everything you need to succeed</h2>
            <p className="font-mono text-muted-foreground">
              From study materials to assignment tracking, we&apos;ve got your campus life covered.
            </p>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            {/* Feature 1 */}
            <div className="group cursor-pointer">
              <Card className="border-2 border-primary/40 bg-card transition-all duration-300 hover:border-primary hover:shadow-xl hover:-translate-y-2 rounded-xl h-full">
                <CardContent className="p-6">
                  <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg border-2 border-primary bg-black group-hover:scale-110 transition-transform duration-300">
                    <BookOpen className="h-6 w-6 text-primary" />
                  </div>
                  <h3 className="mb-2 text-lg font-bold uppercase tracking-wide">Resource Sharing</h3>
                  <p className="text-sm font-mono text-muted-foreground">
                    Upload and download notes, previous year papers, and study materials. Everything organized by
                    semester and branch.
                  </p>
                </CardContent>
              </Card>
            </div>

            {/* Feature 2 */}
            <div className="group cursor-pointer">
              <Card className="border-2 border-primary/40 bg-card transition-all duration-300 hover:border-primary hover:shadow-xl hover:-translate-y-2 rounded-xl h-full animate-in fade-in slide-in-from-bottom-4 duration-700 delay-200">
                <CardContent className="p-6">
                  <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg border-2 border-primary bg-black group-hover:scale-110 transition-transform duration-300">
                    <CheckSquare className="h-6 w-6 text-primary" />
                  </div>
                  <h3 className="mb-2 text-lg font-bold uppercase tracking-wide">Assignment Tracker</h3>
                  <p className="text-sm font-mono text-muted-foreground">
                    Never miss a deadline again. Track all your assignments, set priorities, and get reminders.
                  </p>
                </CardContent>
              </Card>
            </div>

            {/* Feature 3 */}
            <div className="group cursor-pointer">
              <Card className="border-2 border-primary/40 bg-card transition-all duration-300 hover:border-primary hover:shadow-xl hover:-translate-y-2 rounded-xl h-full animate-in fade-in slide-in-from-bottom-4 duration-700 delay-300">
                <CardContent className="p-6">
                  <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg border-2 border-primary bg-black group-hover:scale-110 transition-transform duration-300">
                    <Users className="h-6 w-6 text-primary" />
                  </div>
                  <h3 className="mb-2 text-lg font-bold uppercase tracking-wide">Campus Community</h3>
                  <p className="text-sm font-mono text-muted-foreground">
                    Connect with peers, rate resources, and build your reputation by contributing to the community.
                  </p>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="border-t-2 border-border bg-muted/10 py-20 md:py-24">
        <div className="container mx-auto px-4">
          <Card className="mx-auto max-w-2xl border-2 border-primary bg-primary/5 rounded-xl animate-in fade-in zoom-in duration-700 delay-300">
            <CardContent className="p-8 text-center md:p-12 space-y-6">
              <h2 className="text-2xl font-bold uppercase tracking-tight md:text-3xl">
                Ready to connect with your campus?
              </h2>
              <p className="font-mono text-muted-foreground">
                Join your college community to share resources, track assignments, and stay connected.
              </p>
              <Button
                asChild
                size="lg"
                className="border-2 border-primary font-bold uppercase rounded-lg hover:scale-105 transition-transform duration-200"
              >
                <Link href="/auth/sign-up">
                  Create Free Account
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t-2 border-border py-8">
        <div className="container mx-auto px-4">
          <div className="flex flex-col items-center justify-between gap-4 md:flex-row">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border-2 border-primary bg-black">
                <BookOpen className="h-4 w-4 text-primary" />
              </div>
              <span className="font-bold uppercase tracking-wider">CampusConnect</span>
            </div>
            <p className="text-sm font-mono text-muted-foreground text-center">
              Making campus life easier. Built for students, by students.
            </p>
          </div>
        </div>
      </footer>
    </div>
  )
}
