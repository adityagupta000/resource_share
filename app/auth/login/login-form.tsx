"use client";

import type React from "react";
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
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useState, useEffect } from "react";
import { Loader2, Shield } from "lucide-react";
import { toast } from "sonner";
import { useFormDraft } from "@/hooks/use-form-draft";
import { getApiFieldErrors } from "@/lib/api-field-errors";
import { getPostLoginDestination } from "@/lib/auth/redirect-destination";
import { ThemeToggle } from "@/components/theme-toggle";
import { fetchWithCSRF } from "@/lib/csrf";
import type { PreviewRole } from "@/lib/preview/session";

export function LoginForm() {
  const {
    formData: loginDraft,
    setFormData: setLoginDraft,
    clearDraft,
  } = useFormDraft("login", { email: "" }, {
    authenticated: false,
    persistFields: ["email"],
  });
  const email = loginDraft.email;
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [countdown, setCountdown] = useState<number>(0);
  const [previewLoading, setPreviewLoading] = useState<PreviewRole | null>(null);
  const searchParams = useSearchParams();

  // Countdown timer for blocked state
  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(timer);
    } else if (isBlocked && countdown === 0) {
      setIsBlocked(false);
    }
  }, [countdown, isBlocked]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      // Sign in with self-hosted auth API
      const response = await fetch("/api/auth/signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        const apiFieldErrors = getApiFieldErrors(result);
        if (apiFieldErrors.email) {
          setEmailError(apiFieldErrors.email);
          setIsLoading(false);
          return;
        }
        toast.error(result.error || "Login failed. Please try again.");
        setIsLoading(false);
        return;
      }

      clearDraft();

      const destination = getPostLoginDestination(
        searchParams.get("redirectTo"),
        window.location.origin,
        window.location.hash,
      );
      // Use full page navigation so the server layout re-reads fresh cookies
      window.location.href = destination;
    } catch (error: unknown) {
      toast.error(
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

  const enterPreview = async (role: PreviewRole) => {
    setPreviewLoading(role);
    try {
      const response = await fetchWithCSRF("/api/preview/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      if (!response.ok) {
        throw new Error("Could not start the preview. Please try again.");
      }
      window.location.assign(
        role === "student" ? "/dashboard" : "/admin",
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start preview.");
      setPreviewLoading(null);
    }
  };

  return (
    <div className="min-h-svh w-full bg-background">
      <header className="flex h-14 items-center justify-end px-4">
        <ThemeToggle />
      </header>
      <main className="flex min-h-[calc(100svh-3.5rem)] w-full items-center justify-center p-6 md:p-10">
        <div className="w-full max-w-md flex flex-col gap-6">
          <div className="flex flex-col items-center gap-2 text-center">
            <Link href="/" className="flex items-center gap-2">
              <Image src="/icon.svg" alt="" width={40} height={40} />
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
                      placeholder="you@example.com"
                      required
                      value={email}
                      onChange={(e) => {
                        const nextEmail = e.target.value;
                        setLoginDraft({ email: nextEmail });
                        if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
                          setEmailError(null);
                        }
                      }}
                      aria-invalid={Boolean(emailError)}
                      aria-describedby={emailError ? "login-email-error" : undefined}
                      className={`bg-background ${emailError ? "border-destructive" : ""}`}
                      disabled={isBlocked || isLoading}
                      autoComplete="email"
                    />
                    {emailError && <p id="login-email-error" className="text-sm text-destructive">{emailError}</p>}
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

          <Card className="border-border/50">
            <CardHeader className="pb-3">
              <CardTitle className="text-lg">Explore CampusConnect</CardTitle>
              <CardDescription>
                Browse sample campus activity as a student, moderator, or admin.
                <br />
                No account needed.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-2 sm:grid-cols-3">
                {([
                  ["student", "Student preview"],
                  ["moderator", "Moderator preview"],
                  ["admin", "Admin preview"],
                ] as const).map(([role, label]) => (
                  <Button
                    key={role}
                    type="button"
                    variant="outline"
                    className="w-full"
                    disabled={previewLoading !== null}
                    onClick={() => void enterPreview(role)}
                  >
                    {previewLoading === role ? "Opening..." : label}
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
