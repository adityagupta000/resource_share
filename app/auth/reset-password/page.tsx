"use client"

import type React from "react"
import { createClient } from "@/lib/supabase/client"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useEffect } from "react"
import { BookOpen, Loader2, CheckCircle, AlertCircle } from "lucide-react"
import { ThemeToggle } from "@/components/theme-toggle"
import { validatePasswordStrength, checkPasswordRequirements } from "@/lib/auth/password-validation"

export default function ResetPasswordPage() {
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [isValidSession, setIsValidSession] = useState(false)
  const [passwordStrength, setPasswordStrength] = useState<any>(null)
  const router = useRouter()

  useEffect(() => {
    // Check if user has a valid recovery session
    const checkSession = async () => {
      const supabase = createClient()
      const { data } = await supabase.auth.getSession()

      if (data.session) {
        setIsValidSession(true)
      }
    }

    checkSession()
  }, [])

  const handlePasswordChange = (value: string) => {
    setPassword(value)
    const strength = validatePasswordStrength(value)
    setPasswordStrength(strength)
  }

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    const supabase = createClient()
    setIsLoading(true)
    setError(null)

    if (password !== confirmPassword) {
      setError("Passwords do not match")
      setIsLoading(false)
      return
    }

    const strength = validatePasswordStrength(password)
    if (!strength.isValid) {
      setError(`Password requirements: ${strength.feedback.join(", ")}`)
      setIsLoading(false)
      return
    }

    try {
      const { error } = await supabase.auth.updateUser({
        password: password,
      })

      if (error) throw error

      setSuccess(true)

      // Redirect to login after 2 seconds
      setTimeout(() => {
        router.push("/auth/login")
      }, 2000)
    } catch (error: unknown) {
      setError(error instanceof Error ? error.message : "An error occurred")
    } finally {
      setIsLoading(false)
    }
  }

  if (!isValidSession) {
    return (
      <div className="flex min-h-svh w-full items-center justify-center bg-background p-6 md:p-10">
        <div className="fixed right-4 top-4">
          <ThemeToggle />
        </div>

        <div className="w-full max-w-md">
          <Card className="border-border/50">
            <CardContent className="pt-6">
              <div className="text-center space-y-4">
                <AlertCircle className="mx-auto h-12 w-12 text-destructive" />
                <div>
                  <h3 className="text-lg font-semibold">Invalid or expired link</h3>
                  <p className="text-sm text-muted-foreground mt-2">
                    This password reset link is invalid or has expired. Please request a new one.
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
    )
  }

  const passwordReqs = checkPasswordRequirements(password)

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
            <p className="text-sm text-muted-foreground">Your Campus, Connected</p>
          </div>

          <Card className="border-border/50">
            <CardHeader className="text-center">
              <CardTitle className="text-2xl">Reset your password</CardTitle>
              <CardDescription>Enter your new password below</CardDescription>
            </CardHeader>
            <CardContent>
              {success ? (
                <div className="space-y-4">
                  <div className="rounded-lg bg-green-500/10 p-4 text-center">
                    <CheckCircle className="mx-auto h-12 w-12 text-green-500 mb-2" />
                    <p className="text-sm font-medium text-green-600 dark:text-green-400">Password reset successful!</p>
                    <p className="mt-2 text-xs text-muted-foreground">Redirecting you to login...</p>
                  </div>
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
                        onChange={(e) => handlePasswordChange(e.target.value)}
                        className="bg-background"
                        placeholder="Enter new password"
                      />
                      {password && (
                        <div className="space-y-2">
                          <div className="flex gap-1">
                            {[...Array(5)].map((_, i) => (
                              <div
                                key={i}
                                className={`h-1 flex-1 rounded-full ${
                                  i < passwordStrength?.score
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
                          <div className="text-xs space-y-1">
                            <p
                              className={
                                passwordReqs.hasMinLength
                                  ? "text-green-600 dark:text-green-400"
                                  : "text-muted-foreground"
                              }
                            >
                              ✓ 8+ characters
                            </p>
                            <p
                              className={
                                passwordReqs.hasUppercase
                                  ? "text-green-600 dark:text-green-400"
                                  : "text-muted-foreground"
                              }
                            >
                              ✓ Uppercase letters
                            </p>
                            <p
                              className={
                                passwordReqs.hasNumber ? "text-green-600 dark:text-green-400" : "text-muted-foreground"
                              }
                            >
                              ✓ Numbers
                            </p>
                            <p
                              className={
                                passwordReqs.hasSpecialChar
                                  ? "text-green-600 dark:text-green-400"
                                  : "text-muted-foreground"
                              }
                            >
                              ✓ Special characters (!@#$%^&*)
                            </p>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="grid gap-2">
                      <Label htmlFor="confirmPassword">Confirm New Password</Label>
                      <Input
                        id="confirmPassword"
                        type="password"
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="bg-background"
                        placeholder="Confirm new password"
                      />
                    </div>

                    {error && <div className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}

                    <Button type="submit" className="w-full" disabled={isLoading}>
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
  )
}
