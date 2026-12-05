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
import { useRouter } from "next/navigation";
import { useState, useEffect } from "react";
import {
  BookOpen,
  Loader2,
  AlertCircle,
  CheckCircle2,
  X,
} from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { toast } from "sonner";
import { getApiFieldErrors } from "@/lib/api-field-errors";
import {
  validatePasswordStrength,
  checkPasswordRequirements,
} from "@/lib/auth/password-validation";

export default function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [hasToken, setHasToken] = useState(false);
  const [isCheckingToken, setIsCheckingToken] = useState(true);
  const [passwordStrength, setPasswordStrength] = useState<any>(null);
  const router = useRouter();

  useEffect(() => {
    // Check if reset token exists in URL
    const checkToken = () => {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const token = urlParams.get('token');

        if (!token || token.length < 32) {
          console.error("Invalid or missing reset token");
          setHasToken(false);
        } else {
          setHasToken(true);
        }
      } catch {
        console.error("Password-reset token validation failed.");
        setHasToken(false);
      } finally {
        setIsCheckingToken(false);
      }
    };

    checkToken();
  }, []);

  useEffect(() => {
    if (password) {
      const strength = validatePasswordStrength(password);
      setPasswordStrength(strength);
    } else {
      setPasswordStrength(null);
    }
  }, [password]);

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setPasswordError(null);

    try {
      // Validate password match
      if (password !== confirmPassword) {
        setPasswordError("Passwords do not match.");
        return;
      }

      // Validate password strength
      const strength = validatePasswordStrength(password);
      if (!strength.isValid) {
        setPasswordError(
          `Password requirements not met: ${strength.feedback.join(", ")}`,
        );
        return;
      }

      // Call password change API (this page is for password reset via token)
      const urlParams = new URLSearchParams(window.location.search);
      const token = urlParams.get('token');

      if (!token) {
        throw new Error("No reset token found");
      }

      const response = await fetch("/api/auth/reset-password/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });

      if (!response.ok) {
        const result = await response.json();
        const apiFieldErrors = getApiFieldErrors(result);
        if (apiFieldErrors.password) {
          setPasswordError(apiFieldErrors.password);
          return;
        }
        throw new Error(result.error || "Failed to reset password");
      }

      setSuccess(true);
      toast.success("Password reset successfully.");

      // Redirect to login after 3 seconds
      setTimeout(() => {
        router.push("/auth/login");
      }, 3000);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Failed to reset password. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  // Loading state
  if (isCheckingToken) {
    return (
      <div className="flex min-h-svh w-full items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">
            Verifying reset link...
          </p>
        </div>
      </div>
    );
  }

  // Invalid token state
  if (!hasToken) {
    return (
      <div className="flex min-h-svh w-full items-center justify-center bg-background p-6 md:p-10">
        <div className="fixed right-4 top-4">
          <ThemeToggle />
        </div>

        <div className="w-full max-w-md">
          <Card className="border-destructive/50">
            <CardContent className="pt-6">
              <div className="text-center space-y-4">
                <AlertCircle className="mx-auto h-12 w-12 text-destructive" />
                <div>
                  <h3 className="text-lg font-semibold">
                    Invalid or expired link
                  </h3>
                  <p className="text-sm text-muted-foreground mt-2">
                    This password reset link is invalid or has expired. Please
                    request a new one.
                  </p>
                </div>
                <Link href="/auth/forgot-password">
                  <Button className="w-full">Request new link</Button>
                </Link>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  const passwordReqs = checkPasswordRequirements(password);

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
              <CardTitle className="text-2xl">Reset your password</CardTitle>
              <CardDescription>Enter your new password below</CardDescription>
            </CardHeader>
            <CardContent>
              {success ? (
                <div
                  role="status"
                  className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground"
                >
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <p>Redirecting you to login...</p>
                </div>
              ) : (
                <form onSubmit={handleResetPassword}>
                  <div className="flex flex-col gap-4">
                    <div className="grid gap-2">
                      <Label htmlFor="password">New Password</Label>
                      <Input
                        id="password"
                        type="password"
                        required
                        value={password}
                        onChange={(e) => {
                          const nextPassword = e.target.value;
                          setPassword(nextPassword);
                          if (validatePasswordStrength(nextPassword).isValid) {
                            setPasswordError(null);
                          }
                        }}
                        className="bg-background"
                        placeholder="Enter new password"
                        autoComplete="new-password"
                        aria-invalid={Boolean(passwordError)}
                        aria-describedby={passwordError ? "new-password-error" : undefined}
                      />
                      {passwordError && <p id="new-password-error" className="text-sm text-destructive">{passwordError}</p>}
                      {password && (
                        <div className="space-y-2">
                          {/* Strength bar */}
                          <div className="flex gap-1">
                            {[...Array(5)].map((_, i) => (
                              <div
                                key={i}
                                className={`h-1 flex-1 rounded-full transition-colors ${
                                  i < (passwordStrength?.score || 0)
                                    ? i < 2
                                      ? "bg-red-500"
                                      : i < 4
                                        ? "bg-yellow-500"
                                        : "bg-green-500"
                                    : "bg-muted"
                                }`}
                              />
                            ))}
                          </div>
                          {/* Requirements */}
                          <div className="text-xs space-y-1">
                            <div
                              className={`flex items-center gap-1 ${
                                passwordReqs.hasMinLength
                                  ? "text-green-600 dark:text-green-400"
                                  : "text-muted-foreground"
                              }`}
                            >
                              {passwordReqs.hasMinLength ? (
                                <CheckCircle2 className="h-3 w-3" />
                              ) : (
                                <X className="h-3 w-3" />
                              )}
                              <span>8+ characters</span>
                            </div>
                            <div
                              className={`flex items-center gap-1 ${
                                passwordReqs.hasUppercase
                                  ? "text-green-600 dark:text-green-400"
                                  : "text-muted-foreground"
                              }`}
                            >
                              {passwordReqs.hasUppercase ? (
                                <CheckCircle2 className="h-3 w-3" />
                              ) : (
                                <X className="h-3 w-3" />
                              )}
                              <span>Uppercase letters</span>
                            </div>
                            <div
                              className={`flex items-center gap-1 ${
                                passwordReqs.hasNumber
                                  ? "text-green-600 dark:text-green-400"
                                  : "text-muted-foreground"
                              }`}
                            >
                              {passwordReqs.hasNumber ? (
                                <CheckCircle2 className="h-3 w-3" />
                              ) : (
                                <X className="h-3 w-3" />
                              )}
                              <span>Numbers</span>
                            </div>
                            <div
                              className={`flex items-center gap-1 ${
                                passwordReqs.hasSpecialChar
                                  ? "text-green-600 dark:text-green-400"
                                  : "text-muted-foreground"
                              }`}
                            >
                              {passwordReqs.hasSpecialChar ? (
                                <CheckCircle2 className="h-3 w-3" />
                              ) : (
                                <X className="h-3 w-3" />
                              )}
                              <span>Special characters (!@#$%^&*)</span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="grid gap-2">
                      <Label htmlFor="confirmPassword">
                        Confirm New Password
                      </Label>
                      <Input
                        id="confirmPassword"
                        type="password"
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="bg-background"
                        placeholder="Confirm new password"
                        autoComplete="new-password"
                      />
                      {confirmPassword && password !== confirmPassword && (
                        <p className="text-xs text-destructive flex items-center gap-1">
                          <AlertCircle className="h-3 w-3" />
                          Passwords do not match
                        </p>
                      )}
                    </div>

                    <Button
                      type="submit"
                      className="w-full"
                      disabled={isLoading || password !== confirmPassword}
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Resetting password...
                        </>
                      ) : (
                        "Reset password"
                      )}
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
