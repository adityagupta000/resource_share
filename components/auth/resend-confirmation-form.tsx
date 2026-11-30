"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { useFormDraft } from "@/hooks/use-form-draft";
import { getApiFieldErrors } from "@/lib/api-field-errors";

export function ResendConfirmationForm({
  initialEmail,
}: {
  initialEmail: string;
}) {
  const { formData, setFormData, clearDraft } = useFormDraft(
    "resend-confirmation",
    { email: initialEmail },
    { authenticated: false, persistFields: ["email"] },
  );
  const email = formData.email;
  const [emailError, setEmailError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSending(true);
    setEmailError(null);

    try {
      const response = await fetch("/api/auth/resend-confirmation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = await response.json();
      if (!response.ok) {
        const fieldErrors = getApiFieldErrors(result);
        if (fieldErrors.email) {
          setEmailError(fieldErrors.email);
          return;
        }
        throw new Error(result.error || "Could not resend confirmation email.");
      }
      clearDraft();
      toast.success(result.message || "Confirmation email sent.");
    } catch (sendError) {
      toast.error(
        sendError instanceof Error
          ? sendError.message
          : "Could not resend confirmation email.",
      );
    } finally {
      setIsSending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 space-y-3 text-left">
      <div className="grid gap-2">
        <Label htmlFor="resend-confirmation-email">Email address</Label>
        <Input
          id="resend-confirmation-email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => {
            setFormData({ email: event.target.value });
            setEmailError(null);
          }}
          aria-invalid={Boolean(emailError)}
          aria-describedby={
            emailError ? "resend-confirmation-email-error" : undefined
          }
          disabled={isSending}
        />
        {emailError && (
          <p
            id="resend-confirmation-email-error"
            className="text-sm text-destructive"
          >
            {emailError}
          </p>
        )}
      </div>
      <Button type="submit" className="w-full" disabled={isSending}>
        {isSending ? "Sending..." : "Resend confirmation email"}
      </Button>
    </form>
  );
}
