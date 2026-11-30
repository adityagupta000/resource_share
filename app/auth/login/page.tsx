import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Loader2 } from "lucide-react";
import { AuthPageSessionRedirect } from "@/components/auth/auth-page-session-redirect";
import { ThemeToggle } from "@/components/theme-toggle";
import { getUser } from "@/lib/auth/server";
import { LoginForm } from "./login-form";

function LoginPageFallback() {
  return (
    <div className="flex min-h-svh w-full items-center justify-center bg-background p-6 md:p-10">
      <div className="fixed right-4 top-4">
        <ThemeToggle />
      </div>
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
    </div>
  );
}

export default async function LoginPage() {
  const { user } = await getUser();
  if (user) redirect("/dashboard");

  return (
    <>
      <AuthPageSessionRedirect />
      <Suspense fallback={<LoginPageFallback />}>
        <LoginForm />
      </Suspense>
    </>
  );
}
