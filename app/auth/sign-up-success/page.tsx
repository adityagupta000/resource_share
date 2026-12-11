import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import Image from "next/image"
import { Mail } from "lucide-react"
import Link from "next/link"
import { ResendConfirmationForm } from "@/components/auth/resend-confirmation-form"

type SignUpSuccessPageProps = {
  searchParams: Promise<{
    token?: string | string[];
    retry?: string | string[];
    resent?: string | string[];
    error?: string | string[];
    confirmed?: string | string[];
  }>;
};

export default async function SignUpSuccessPage({
  searchParams,
}: SignUpSuccessPageProps) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : null;
  const retryEmail = typeof params.retry === "string" ? params.retry : null;
  const error = typeof params.error === "string" ? params.error : null;
  const confirmed = params.confirmed === "1";

  return (
    <div className="flex min-h-svh w-full items-center justify-center bg-background p-6 md:p-10">
      <div className="w-full max-w-md">
        <div className="flex flex-col gap-6">
          <div className="flex flex-col items-center gap-2 text-center">
            <Link href="/" className="flex items-center gap-2">
              <Image src="/icon.svg" alt="" width={40} height={40} />
              <span className="text-xl font-bold">CampusConnect</span>
            </Link>
          </div>

          <Card className="border-border/50">
            <CardHeader className="text-center">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
                <Mail className="h-8 w-8 text-primary" />
              </div>
              <CardTitle className="text-2xl">
                {token
                  ? "Confirm your email"
                  : confirmed
                    ? "Email confirmed"
                    : "Check your email"}
              </CardTitle>
              <CardDescription>
                {token
                  ? "Confirm the email address you signed up with to finish creating your account."
                  : confirmed
                    ? "Your email address is confirmed. This verifies mailbox access, not campus affiliation. Please sign in to continue."
                  : "We&apos;ve sent you a confirmation link"}
              </CardDescription>
            </CardHeader>
            <CardContent className="text-center">
              {token ? (
                <>
                  <p className="mb-6 text-sm text-muted-foreground">
                    This confirmation link expires in 24 hours. Opening this
                    page has not changed your account. Confirmation verifies
                    mailbox access, not campus affiliation.
                  </p>
                  {error === "invalid_token" && (
                    <p
                      role="alert"
                      className="mb-4 text-sm text-destructive"
                    >
                      The password or confirmation link is invalid or expired.
                      Try again or reset your password.
                    </p>
                  )}
                  <form
                    method="post"
                    action={`/api/auth/confirm?token=${encodeURIComponent(token)}`}
                    className="space-y-4 text-left"
                  >
                    <div className="grid gap-2">
                      <Label htmlFor="confirmation-password">
                        Current password
                      </Label>
                      <Input
                        id="confirmation-password"
                        name="password"
                        type="password"
                        autoComplete="current-password"
                        required
                      />
                    </div>
                    <Button type="submit" className="w-full">
                      Confirm email and continue
                    </Button>
                  </form>
                  <p className="mt-4 text-sm text-muted-foreground">
                    Forgot your password?{" "}
                    <Link
                      href="/auth/forgot-password"
                      className="text-primary underline-offset-4 hover:underline"
                    >
                      Reset it
                    </Link>
                  </p>
                </>
              ) : confirmed ? (
                <p className="mb-6 text-sm text-muted-foreground">
                  We couldn&apos;t sign you in automatically, but your email is
                  confirmed. Please sign in to continue.
                </p>
              ) : (
                <>
                  <p className="mb-6 text-sm text-muted-foreground">
                    {error === "invalid_token"
                      ? "This confirmation link is invalid, expired, or already used. Request a new link to continue."
                      : "Please check your email and click the confirmation link to verify you can access that mailbox. This does not verify campus affiliation. The link will expire in 24 hours."}
                  </p>
                  {retryEmail && (
                    <ResendConfirmationForm initialEmail={retryEmail} />
                  )}
                  {params.resent === "1" && (
                    <p role="status" className="mb-4 text-sm text-muted-foreground">
                      If an unconfirmed account exists for that address, a
                      confirmation email has been sent.
                    </p>
                  )}
                </>
              )}
              <Button asChild variant="outline" className="w-full bg-transparent">
                <Link href="/auth/login">Back to login</Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
