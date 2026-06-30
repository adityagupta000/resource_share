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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useEffect, useCallback } from "react";
import { BookOpen, Loader2, AlertCircle, CheckCircle2, X } from "lucide-react";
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

// Debounce hook
function useDebounce<T>(value: T, delay: number): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedValue(value);
    }, delay);

    return () => {
      clearTimeout(handler);
    };
  }, [value, delay]);

  return debouncedValue;
}

export default function SignUpPage() {
  const [formData, setFormData] = useState({
    email: "",
    password: "",
    repeatPassword: "",
    name: "",
    rollNumber: "",
    semester: "",
    branch: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [passwordStrength, setPasswordStrength] = useState<any>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    rollNumber?: string;
    password?: string;
    repeatPassword?: string;
  }>({});
  const [isCheckingEmail, setIsCheckingEmail] = useState(false);
  const [isCheckingUSN, setIsCheckingUSN] = useState(false);
  const router = useRouter();

  // Debounced values for validation
  const debouncedEmail = useDebounce(formData.email, 500);
  const debouncedUSN = useDebounce(formData.rollNumber, 500);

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
          const { password, ...rest } = prev;
          return rest;
        });
      }
    } else {
      setPasswordStrength(null);
      setFieldErrors((prev) => {
        const { password, ...rest } = prev;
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
          const { repeatPassword, ...rest } = prev;
          return rest;
        });
      }
    } else {
      setFieldErrors((prev) => {
        const { repeatPassword, ...rest } = prev;
        return rest;
      });
    }
  }, [formData.password, formData.repeatPassword]);

  // Email validation effect
  useEffect(() => {
    if (debouncedEmail && debouncedEmail.includes("@")) {
      checkEmailExists(debouncedEmail);
    } else {
      setFieldErrors((prev) => {
        const { email, ...rest } = prev;
        return rest;
      });
    }
  }, [debouncedEmail]);

  // USN validation effect
  useEffect(() => {
    if (debouncedUSN && debouncedUSN.trim().length >= 3) {
      checkUSNExists(debouncedUSN);
    } else {
      setFieldErrors((prev) => {
        const { rollNumber, ...rest } = prev;
        return rest;
      });
    }
  }, [debouncedUSN]);

  const checkEmailExists = useCallback(async (email: string) => {
    setIsCheckingEmail(true);

    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("profiles")
        .select("email")
        .eq("email", email.toLowerCase())
        .maybeSingle();

      if (error && error.code !== "PGRST116") {
        console.error("Error checking email:", error);
        setIsCheckingEmail(false);
        return;
      }

      if (data) {
        setFieldErrors((prev) => ({
          ...prev,
          email: "This email is already registered",
        }));
      } else {
        setFieldErrors((prev) => {
          const { email: _, ...rest } = prev;
          return rest;
        });
      }
    } catch (err) {
      console.error("Error checking email:", err);
    } finally {
      setIsCheckingEmail(false);
    }
  }, []);

  const checkUSNExists = useCallback(async (usn: string) => {
    setIsCheckingUSN(true);

    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("profiles")
        .select("roll_number")
        .eq("roll_number", usn.trim())
        .maybeSingle();

      if (error && error.code !== "PGRST116") {
        console.error("Error checking USN:", error);
        setIsCheckingUSN(false);
        return;
      }

      if (data) {
        setFieldErrors((prev) => ({
          ...prev,
          rollNumber: "This USN is already registered",
        }));
      } else {
        setFieldErrors((prev) => {
          const { rollNumber: _, ...rest } = prev;
          return rest;
        });
      }
    } catch (err) {
      console.error("Error checking USN:", err);
    } finally {
      setIsCheckingUSN(false);
    }
  }, []);

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = createClient();
    setIsLoading(true);
    setError(null);

    // Check for field errors
    if (Object.keys(fieldErrors).length > 0) {
      setError("Please fix the validation errors before submitting.");
      setIsLoading(false);
      return;
    }

    // Validate password strength
    const strength = validatePasswordStrength(formData.password);
    if (!strength.isValid) {
      setError(`Password requirements: ${strength.feedback.join(", ")}`);
      setIsLoading(false);
      return;
    }

    // Check password match
    if (formData.password !== formData.repeatPassword) {
      setError("Passwords do not match");
      setIsLoading(false);
      return;
    }

    try {
      console.log("🚀 Starting sign-up process...");

      // Proceed with registration
      // Use env var instead of window.location.origin to avoid 0.0.0.0 (Docker bind address)
      const appUrl =
        process.env.NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL ||
        window.location.origin;

      const { data, error } = await supabase.auth.signUp({
        email: formData.email.trim().toLowerCase(),
        password: formData.password,
        options: {
          emailRedirectTo: `${appUrl}/auth/callback`,
          data: {
            name: formData.name.trim(),
            roll_number: formData.rollNumber.trim() || null,
            semester: formData.semester
              ? Number.parseInt(formData.semester)
              : null,
            branch: formData.branch || null,
          },
        },
      });

      if (error) {
        console.error("❌ Sign-up error:", error);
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

      if (!data.user) {
        throw new Error("Registration failed. Please try again.");
      }

      console.log("✅ User created:", data.user.email);
      console.log("📧 Confirmation required:", !data.user.confirmed_at);

      // Check if email confirmation is required
      if (!data.user.confirmed_at) {
        console.log("📨 Confirmation email sent to:", formData.email);
        router.push("/auth/sign-up-success");
      } else {
        // Auto-login if no confirmation required
        console.log("✅ User already confirmed, redirecting...");
        router.push("/dashboard");
        router.refresh();
      }
    } catch (error: unknown) {
      console.error("❌ Sign-up error:", error);
      setError(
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
    !isCheckingEmail &&
    !isCheckingUSN &&
    passwordStrength?.isValid;

  return (
    <div className="flex min-h-svh w-full items-center justify-center bg-background p-6 md:p-10">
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
              <CardTitle className="text-2xl">Create an account</CardTitle>
              <CardDescription>
                Join your campus community today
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
                        setFormData({ ...formData, name: e.target.value })
                      }
                      className="bg-background"
                      autoComplete="name"
                    />
                  </div>

                  {/* Email */}
                  <div className="grid gap-2">
                    <Label htmlFor="email">College Email</Label>
                    <Input
                      id="email"
                      type="email"
                      placeholder="your.email@college.edu"
                      required
                      value={formData.email}
                      onChange={(e) =>
                        setFormData({ ...formData, email: e.target.value })
                      }
                      className={`bg-background ${
                        fieldErrors.email ? "border-destructive" : ""
                      }`}
                      autoComplete="email"
                    />
                    {isCheckingEmail && (
                      <p className="text-xs text-muted-foreground flex items-center gap-1">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Checking availability...
                      </p>
                    )}
                    {fieldErrors.email && !isCheckingEmail && (
                      <p className="text-xs text-destructive flex items-center gap-1">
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
                        setFormData({
                          ...formData,
                          rollNumber: e.target.value,
                        })
                      }
                      className={`bg-background ${
                        fieldErrors.rollNumber ? "border-destructive" : ""
                      }`}
                      autoComplete="off"
                    />
                    {isCheckingUSN && (
                      <p className="text-xs text-muted-foreground flex items-center gap-1">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Checking availability...
                      </p>
                    )}
                    {fieldErrors.rollNumber && !isCheckingUSN && (
                      <p className="text-xs text-destructive flex items-center gap-1">
                        <AlertCircle className="h-3 w-3" />
                        {fieldErrors.rollNumber}
                      </p>
                    )}
                  </div>

                  {/* Semester & Branch */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="grid gap-2">
                      <Label htmlFor="semester">Semester</Label>
                      <Select
                        value={formData.semester}
                        onValueChange={(value) =>
                          setFormData({ ...formData, semester: value })
                        }
                      >
                        <SelectTrigger className="bg-background">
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
                    </div>

                    <div className="grid gap-2">
                      <Label htmlFor="branch">Branch</Label>
                      <Select
                        value={formData.branch}
                        onValueChange={(value) =>
                          setFormData({ ...formData, branch: value })
                        }
                      >
                        <SelectTrigger className="bg-background">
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

                  {error && (
                    <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive flex items-start gap-2">
                      <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}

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
        </div>
      </div>
    </div>
  );
}
