"use client";

import type React from "react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useEffect } from "react";
import { BookOpen, Loader2, AlertCircle, Shield } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [retryAfter, setRetryAfter] = useState<number>(0);
  const [countdown, setCountdown] = useState<number>(0);
  const router = useRouter();
  const searchParams = useSearchParams();

  // Countdown timer for blocked state
  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(timer);
    } else if (isBlocked && countdown === 0) {
      setIsBlocked(false);
      setRetryAfter(0);
    }
  }, [countdown, isBlocked]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    try {
      // Check rate limit BEFORE attempting login
      const rateLimitResponse = await fetch(
        "/api/auth/rate-limit?action=LOGIN",
      );
      const rateLimitData = await rateLimitResponse.json();

      if (!rateLimitData.allowed) {
        setIsBlocked(true);
        setRetryAfter(rateLimitData.retryAfter || 1800);
        setCountdown(rateLimitData.retryAfter || 1800);
        setError(
          `Too many failed login attempts. Please try again in ${Math.ceil(
            rateLimitData.retryAfter / 60,
          )} minutes.`,
        );
        setIsLoading(false);
        return;
      }

      const supabase = createClient();

      // Sign in with credentials
      const { data, error: authError } = await supabase.auth.signInWithPassword(
        {
          email: email.trim().toLowerCase(),
          password,
        },
      );

      if (authError) {
        setError(authError.message || "Invalid email or password");
        setIsLoading(false);
        return;
      }

      if (!data.user || !data.session) {
        setError("Authentication failed. Please try again.");
        setIsLoading(false);
        return;
      }

      // Update last login timestamp (fire and forget)
      supabase
        .from("profiles")
        .update({ last_login: new Date().toISOString() })
        .eq("id", data.user.id)
        .then(
          () => console.log("Last login updated"),
          (err) => console.warn("Failed to update last login:", err),
        );

      // Get redirect destination
      const redirectTo = searchParams.get("redirectTo");
      const destination =
        redirectTo && redirectTo.startsWith("/") && !redirectTo.startsWith("//")
          ? redirectTo
          : "/dashboard";

      console.log("Login successful, redirecting to:", destination);

      // Force a hard navigation with window.location
      // This ensures cookies are properly set before navigation
      window.location.href = destination;
    } catch (error: unknown) {
      console.error("Login error:", error);
      setError(
        error instanceof Error
          ? error.message
          : "An unexpected error occurred. Please try again.",
      );
      setIsLoading(false);
    }
  };

  const formatCountdown = (seconds: number): string => {
    const minutes = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${minutes}:${secs.toString().padStart(2, "0")}`;
  };

  return (
    <div className="flex min-h-svh w-full items-center justify-center bg-background p-6 md:p-10">
      <div className="fixed right-4 top-4">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-md">
        <div className="flex flex-col gap-6">
          <div className="flex flex-col items-center gap-2 text-center">
            <Link href="/" className="flex items-center gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary">
                <BookOpen className="h-5 w-5 text-primary-foreground" />
              </div>
              <span className="text-xl font-bold">CampusConnect</span>
            </Link>
            <p className="text-sm text-muted-foreground">
              Your Campus, Connected
            </p>
          </div>

          <Card className="border-border/50">
            <CardHeader className="text-center">
              <CardTitle className="text-2xl">Welcome back</CardTitle>
              <CardDescription>
                Enter your credentials to access your account
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isBlocked && (
                <div className="mb-4 rounded-lg border border-destructive/50 bg-destructive/10 p-4">
                  <div className="flex gap-3">
                    <Shield className="h-5 w-5 text-destructive mt-0.5 shrink-0" />
                    <div className="flex-1">
                      <h4 className="font-semibold text-destructive">
                        Account Temporarily Locked
                      </h4>
                      <p className="text-sm text-destructive/90 mt-1">
                        Too many failed login attempts. Please try again in{" "}
                        <span className="font-mono font-semibold">
                          {formatCountdown(countdown)}
                        </span>{" "}
                        or{" "}
                        <Link
                          href="/auth/forgot-password"
                          className="underline font-medium hover:text-destructive"
                        >
                          reset your password
                        </Link>
                        .
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <form onSubmit={handleLogin}>
                <div className="flex flex-col gap-4">
                  <div className="grid gap-2">
                    <Label htmlFor="email">Email</Label>
                    <Input
                      id="email"
                      type="email"
                      placeholder="your.email@college.edu"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="bg-background"
                      disabled={isBlocked || isLoading}
                      autoComplete="email"
                    />
                  </div>
                  <div className="grid gap-2">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="password">Password</Label>
                      <Link
                        href="/auth/forgot-password"
                        className="text-xs text-primary hover:underline underline-offset-4"
                        tabIndex={-1}
                      >
                        Forgot password?
                      </Link>
                    </div>
                    <Input
                      id="password"
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="bg-background"
                      disabled={isBlocked || isLoading}
                      autoComplete="current-password"
                    />
                  </div>

                  {error && !isBlocked && (
                    <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive flex items-start gap-2">
                      <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}

                  <Button
                    type="submit"
                    className="w-full"
                    disabled={isLoading || isBlocked}
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Signing in...
                      </>
                    ) : (
                      "Sign in"
                    )}
                  </Button>
                </div>
                <div className="mt-4 text-center text-sm">
                  Don&apos;t have an account?{" "}
                  <Link
                    href="/auth/sign-up"
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    Sign up
                  </Link>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
