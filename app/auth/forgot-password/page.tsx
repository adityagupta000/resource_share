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
import { useState } from "react";
import { toast } from "sonner";
import { useFormDraft } from "@/hooks/use-form-draft";
import { getApiFieldErrors } from "@/lib/api-field-errors";
import {
  BookOpen,
  Loader2,
  ArrowLeft,
} from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";

export default function ForgotPasswordPage() {
  const { formData, setFormData, clearDraft, resetDraft } = useFormDraft(
    "forgot-password",
    { email: "" },
    { authenticated: false, persistFields: ["email"] },
  );
  const email = formData.email;
  const [emailError, setEmailError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setEmailError(null);

    try {
      // Validate email format
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email)) {
        setEmailError("Please enter a valid email address.");
        return;
      }

      // Call self-hosted password reset API
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });

      if (!response.ok) {
        const result = await response.json();
        const apiFieldErrors = getApiFieldErrors(result);
        if (apiFieldErrors.email) {
          setEmailError(apiFieldErrors.email);
          return;
        }
        throw new Error(result.error || "Failed to send reset email");
      }

      clearDraft();
      toast.success("If an account exists for that email, a reset link has been sent.");
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "An error occurred. Please try again.");
    } finally {
      setIsLoading(false);
    }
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
              <CardTitle className="text-2xl">Forgot password?</CardTitle>
              <CardDescription>
                Enter your email address and we&apos;ll send you a link to reset
                your password
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleResetRequest}>
                  <div className="flex flex-col gap-4">
                    <div className="grid gap-2">
                      <Label htmlFor="email">Email</Label>
                      <Input
                        id="email"
                        type="email"
                        placeholder="your.email@college.edu"
                        required
                        value={email}
                        onChange={(e) => {
                          const nextEmail = e.target.value;
                          setFormData({ email: nextEmail });
                          if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
                            setEmailError(null);
                          }
                        }}
                        aria-invalid={Boolean(emailError)}
                        aria-describedby={emailError ? "email-error" : undefined}
                        className="bg-background"
                        disabled={isLoading}
                        autoComplete="email"
                      />
                      {emailError && <p id="email-error" className="text-sm text-destructive">{emailError}</p>}
                    </div>

                    <Button
                      type="submit"
                      className="w-full"
                      disabled={isLoading}
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Sending reset link...
                        </>
                      ) : (
                        "Send reset link"
                      )}
                    </Button>
                    <Button type="button" variant="outline" onClick={resetDraft}>
                      Clear draft
                    </Button>

                    <Link href="/auth/login">
                      <Button variant="ghost" className="w-full">
                        <ArrowLeft className="mr-2 h-4 w-4" />
                        Back to login
                      </Button>
                    </Link>
                  </div>
              </form>
            </CardContent>
          </Card>

          {/* Additional help */}
          <div className="text-center text-xs text-muted-foreground">
            <p>
              Remember your password?{" "}
              <Link
                href="/auth/login"
                className="text-primary hover:underline font-medium"
              >
                Sign in instead
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
