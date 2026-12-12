"use client";

import type React from "react";
// Supabase client no longer needed - using self-hosted auth APIs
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, useEffect } from "react";
import { ArrowLeft, Loader2, AlertCircle, CheckCircle2, X } from "lucide-react";
import { toast } from "sonner";
import { useFormDraft } from "@/hooks/use-form-draft";
import { getApiFieldErrors } from "@/lib/api-field-errors";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  validatePasswordStrength,
  checkPasswordRequirements,
} from "@/lib/auth/password-validation";

const BRANCHES = [
  "CSE",
  "ECE",
  "EEE",
  "ME",
  "CE",
  "IT",
  "AI/ML",
  "Data Science",
];
const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];

export function SignUpForm() {
  const {
    formData,
    setFormData,
    clearDraft,
  } = useFormDraft("signup", {
    email: "",
    password: "",
    repeatPassword: "",
    name: "",
    rollNumber: "",
    semester: "",
    branch: "",
  }, {
    authenticated: false,
    persistFields: ["email", "name", "rollNumber", "semester", "branch"],
  });
  const [isLoading, setIsLoading] = useState(false);
  const [passwordStrength, setPasswordStrength] = useState<any>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    name?: string;
    rollNumber?: string;
    semester?: string;
    branch?: string;
    password?: string;
    repeatPassword?: string;
  }>({});
  const router = useRouter();
  const clearFieldError = (field: keyof typeof fieldErrors) => {
    setFieldErrors((previous) => {
      const { [field]: _removed, ...remaining } = previous;
      return remaining;
    });
  };

  // Password validation effect
  useEffect(() => {
    if (formData.password) {
      const strength = validatePasswordStrength(formData.password);
      setPasswordStrength(strength);

      if (!strength.isValid) {
        setFieldErrors((prev) => ({
          ...prev,
          password: "Password does not meet requirements",
        }));
      } else {
        setFieldErrors((prev) => {
          const { password: _password, ...rest } = prev;
          return rest;
        });
      }
    } else {
      setPasswordStrength(null);
      setFieldErrors((prev) => {
        const { password: _password, ...rest } = prev;
        return rest;
      });
    }
  }, [formData.password]);

  // Password match validation
  useEffect(() => {
    if (formData.repeatPassword) {
      if (formData.password !== formData.repeatPassword) {
        setFieldErrors((prev) => ({
          ...prev,
          repeatPassword: "Passwords do not match",
        }));
      } else {
        setFieldErrors((prev) => {
          const { repeatPassword: _repeatPassword, ...rest } = prev;
          return rest;
        });
      }
    } else {
      setFieldErrors((prev) => {
        const { repeatPassword: _repeatPassword, ...rest } = prev;
        return rest;
      });
    }
  }, [formData.password, formData.repeatPassword]);

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    // Check for field errors
    if (Object.keys(fieldErrors).length > 0) {
      toast.error("Please fix the validation errors before submitting.");
      setIsLoading(false);
      return;
    }

    // Validate password strength
    const strength = validatePasswordStrength(formData.password);
    if (!strength.isValid) {
      setFieldErrors((prev) => ({
        ...prev,
        password: `Password requirements: ${strength.feedback.join(", ")}`,
      }));
      setIsLoading(false);
      return;
    }

    // Check password match
    if (formData.password !== formData.repeatPassword) {
      setFieldErrors((prev) => ({
        ...prev,
        repeatPassword: "Passwords do not match",
      }));
      setIsLoading(false);
      return;
    }

    try {
      console.log("🚀 Starting sign-up process...");

      // Proceed with registration
      // Call self-hosted sign up API
      const response = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: formData.email.trim().toLowerCase(),
          password: formData.password,
          name: formData.name.trim(),
          roll_number: formData.rollNumber.trim() || undefined,
          semester: formData.semester
            ? Number.parseInt(formData.semester, 10)
            : undefined,
          branch: formData.branch || undefined,
        }),
      });

      const result = await response.json();

      if (response.status === 503 && result.retry_available === true) {
        clearDraft();
        router.push(
          `/auth/sign-up-success?retry=${encodeURIComponent(formData.email.trim())}`,
        );
        return;
      }

      if (!response.ok) {
        const apiFieldErrors = getApiFieldErrors(result);
        const mappedFieldErrors = {
          ...apiFieldErrors,
          ...(apiFieldErrors.roll_number
            ? { rollNumber: apiFieldErrors.roll_number }
            : {}),
        };
        if (Object.keys(mappedFieldErrors).length > 0) {
          setFieldErrors((previous) => ({ ...previous, ...mappedFieldErrors }));
          return;
        }
        const error = new Error(result.error || "Sign up failed");
        if (
          error.message.includes("already registered") ||
          error.message.includes("already exists")
        ) {
          throw new Error(
            "This email is already registered. Please login instead.",
          );
        }
        throw error;
      }

      if (!result.success) {
        throw new Error("Registration failed. Please try again.");
      }

      // Check if email confirmation is required
      if (result.requires_confirmation) {
        clearDraft();
        router.push("/auth/sign-up-success");
      } else {
        clearDraft();
        router.push("/auth/login?registered=1");
      }
    } catch (error: unknown) {
      toast.error(
        error instanceof Error
          ? error.message
          : "An error occurred during sign-up. Please try again.",
      );
    } finally {
      setIsLoading(false);
    }
  };

  const passwordReqs = checkPasswordRequirements(formData.password);

  // Calculate if form is valid
  const isFormValid =
    formData.name.trim().length >= 2 &&
    formData.email.trim().length > 0 &&
    formData.email.includes("@") &&
    formData.password.length >= 8 &&
    formData.password === formData.repeatPassword &&
    Object.keys(fieldErrors).length === 0 &&
    passwordStrength?.isValid;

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
              <CardTitle className="text-2xl">Create an account</CardTitle>
              <CardDescription>
                Use any valid email address to create an account.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSignUp}>
                <div className="flex flex-col gap-4">
                  {/* Name */}
                  <div className="grid gap-2">
                    <Label htmlFor="name">Full Name</Label>
                    <Input
                      id="name"
                      type="text"
                      placeholder="John Doe"
                      required
                      value={formData.name}
                      onChange={(e) =>
                        {
                          const name = e.target.value;
                          setFormData({ ...formData, name });
                          if (name.trim().length >= 2 && name.length <= 100) {
                            clearFieldError("name");
                          }
                        }
                      }
                      maxLength={100}
                      aria-invalid={Boolean(fieldErrors.name)}
                      aria-describedby={fieldErrors.name ? "signup-name-error" : "signup-name-limit"}
                      className={`bg-background ${fieldErrors.name ? "border-destructive" : ""}`}
                      autoComplete="name"
                    />
                    <p id={fieldErrors.name ? "signup-name-error" : "signup-name-limit"} className={fieldErrors.name ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{fieldErrors.name || "2–100 characters."}</p>
                  </div>

                  {/* Email */}
                  <div className="grid gap-2">
                    <Label htmlFor="email">Email address</Label>
                    <Input
                      id="email"
                      type="email"
                      placeholder="you@example.com"
                      required
                      value={formData.email}
                      onChange={(e) =>
                        {
                          const email = e.target.value;
                          setFormData({ ...formData, email });
                          if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                            clearFieldError("email");
                          }
                        }
                      }
                      className={`bg-background ${
                        fieldErrors.email ? "border-destructive" : ""
                      }`}
                      aria-invalid={Boolean(fieldErrors.email)}
                      aria-describedby={fieldErrors.email ? "signup-email-error" : "signup-email-limit"}
                      autoComplete="email"
                    />
                    {!fieldErrors.email && <p id="signup-email-limit" className="text-xs text-muted-foreground">We&apos;ll email a link to confirm you can access this address. This does not verify campus affiliation.</p>}
                    {fieldErrors.email && (
                      <p id="signup-email-error" className="text-xs text-destructive flex items-center gap-1">
                        <AlertCircle className="h-3 w-3" />
                        {fieldErrors.email}
                      </p>
                    )}
                  </div>

                  {/* USN */}
                  <div className="grid gap-2">
                    <Label htmlFor="rollNumber">
                      USN / Roll Number (Optional)
                    </Label>
                    <Input
                      id="rollNumber"
                      type="text"
                      placeholder="21CSE001"
                      value={formData.rollNumber}
                      onChange={(e) =>
                        {
                          const rollNumber = e.target.value;
                          setFormData({ ...formData, rollNumber });
                          if (rollNumber.length <= 50) {
                            clearFieldError("rollNumber");
                          }
                        }
                      }
                      className={`bg-background ${
                        fieldErrors.rollNumber ? "border-destructive" : ""
                      }`}
                      maxLength={50}
                      aria-invalid={Boolean(fieldErrors.rollNumber)}
                      aria-describedby={fieldErrors.rollNumber ? "signup-roll-error" : "signup-roll-limit"}
                      autoComplete="off"
                    />
                    <p id={fieldErrors.rollNumber ? "signup-roll-error" : "signup-roll-limit"} className={fieldErrors.rollNumber ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{fieldErrors.rollNumber || "Up to 50 characters."}</p>
                    {fieldErrors.rollNumber && (
                      <p className="text-xs text-destructive flex items-center gap-1">
                        <AlertCircle className="h-3 w-3" />
                        {fieldErrors.rollNumber}
                      </p>
                    )}
                  </div>

                  {/* Semester & Branch */}
                  <div className="grid grid-cols-2 gap-3 sm:gap-4">
                    <div className="grid min-w-0 gap-2">
                      <Label htmlFor="semester">Semester</Label>
                      <Select
                        value={formData.semester}
                        onValueChange={(value) =>
                          {
                            setFormData({ ...formData, semester: value });
                            clearFieldError("semester");
                          }
                        }
                      >
                        <SelectTrigger className="w-full bg-background" aria-invalid={Boolean(fieldErrors.semester)} aria-describedby={fieldErrors.semester ? "signup-semester-error" : undefined}>
                          <SelectValue placeholder="Select" />
                        </SelectTrigger>
                        <SelectContent>
                          {SEMESTERS.map((sem) => (
                            <SelectItem key={sem} value={sem.toString()}>
                              Semester {sem}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {fieldErrors.semester && <p id="signup-semester-error" className="text-xs text-destructive">{fieldErrors.semester}</p>}
                    </div>

                    <div className="grid min-w-0 gap-2">
                      <Label htmlFor="branch">Branch</Label>
                      <Select
                        value={formData.branch}
                        onValueChange={(value) =>
                          {
                            setFormData({ ...formData, branch: value });
                            clearFieldError("branch");
                          }
                        }
                      >
                        <SelectTrigger className="w-full bg-background" aria-invalid={Boolean(fieldErrors.branch)} aria-describedby={fieldErrors.branch ? "signup-branch-error" : undefined}>
                          <SelectValue placeholder="Select" />
                        </SelectTrigger>
                        <SelectContent>
                          {BRANCHES.map((branch) => (
                            <SelectItem key={branch} value={branch}>
                              {branch}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {fieldErrors.branch && <p id="signup-branch-error" className="text-xs text-destructive">{fieldErrors.branch}</p>}
                    </div>
                  </div>

                  {/* Password */}
                  <div className="grid gap-2">
                    <Label htmlFor="password">Password</Label>
                    <Input
                      id="password"
                      type="password"
                      required
                      value={formData.password}
                      onChange={(e) =>
                        setFormData({ ...formData, password: e.target.value })
                      }
                      className="bg-background"
                      autoComplete="new-password"
                    />
                    {formData.password && (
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
                        {/* Requirements checklist */}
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

                  {/* Confirm Password */}
                  <div className="grid gap-2">
                    <Label htmlFor="repeat-password">Confirm Password</Label>
                    <Input
                      id="repeat-password"
                      type="password"
                      required
                      value={formData.repeatPassword}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          repeatPassword: e.target.value,
                        })
                      }
                      className={`bg-background ${
                        fieldErrors.repeatPassword ? "border-destructive" : ""
                      }`}
                      autoComplete="new-password"
                    />
                    {fieldErrors.repeatPassword && (
                      <p className="text-xs text-destructive flex items-center gap-1">
                        <AlertCircle className="h-3 w-3" />
                        {fieldErrors.repeatPassword}
                      </p>
                    )}
                  </div>

                  <Button
                    type="submit"
                    className="w-full"
                    disabled={!isFormValid || isLoading}
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Creating account...
                      </>
                    ) : (
                      "Create account"
                    )}
                  </Button>
                </div>
                <div className="mt-4 text-center text-sm">
                  Already have an account?{" "}
                  <Link
                    href="/auth/login"
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    Sign in
                  </Link>
                </div>
              </form>
            </CardContent>
          </Card>
          <Button
            asChild
            variant="ghost"
            className="min-h-11 self-center px-4 text-muted-foreground"
          >
            <Link href="/">
              <ArrowLeft aria-hidden="true" className="h-4 w-4" />
              Return to home
            </Link>
          </Button>
        </div>
      </main>
    </div>
  );
}
