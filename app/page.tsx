import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  BookOpen,
  CheckSquare,
  FileText,
  Star,
  Users,
  ArrowRight,
  Zap,
} from "lucide-react";
import Link from "next/link";

export default function HomePage() {
  return (
    <div className="min-h-svh bg-background">
      {/* Navigation */}
      <header className="sticky top-0 z-50 w-full border-b-2 border-border bg-background">
        <div className="container mx-auto flex h-16 items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2">
            <span className="text-lg font-bold uppercase tracking-wider">
              CampusConnect
            </span>
          </Link>
          <div className="flex items-center gap-3">
            <Button
              asChild
              size="sm"
              className="border-2 border-primary font-semibold uppercase"
            >
              <Link href="/auth/sign-up">Get Started</Link>
            </Button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section
        className="relative overflow-hidden flex items-center justify-center"
        style={{ minHeight: "calc(100vh - 4rem - 1.5cm)" }}
      >
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)]" />
        <div className="container mx-auto px-4 py-24 md:py-32">
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="mb-6 text-balance text-4xl font-bold uppercase tracking-tight md:text-6xl">
              Everything your campus needs{" "}
              <span className="text-primary">in one place</span>
            </h1>
            <p className="mb-8 text-pretty text-lg font-mono text-muted-foreground md:text-xl">
              Share resources by semester, track assignments, and connect with
              your campus community. Built tough for students.
            </p>
            <div className="flex flex-col items-center justify-center gap-4 sm:flex-row">
              <Button
                asChild
                size="lg"
                className="w-full border-2 border-primary font-bold uppercase sm:w-auto"
              >
                <Link href="/auth/sign-up">
                  Get Started Free
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer
        className="fixed bottom-0 left-0 right-0 border-t-2 border-border bg-background"
        style={{ height: "1.5cm" }}
      >
        <div className="container mx-auto px-4 h-full">
          <div className="flex h-full items-center justify-center">
            <p className="text-sm font-mono text-center text-muted-foreground">
              Built for students, by students. Making campus life easier.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
