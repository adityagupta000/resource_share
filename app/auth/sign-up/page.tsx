import { redirect } from "next/navigation";
import { AuthPageSessionRedirect } from "@/components/auth/auth-page-session-redirect";
import { getUser } from "@/lib/auth/server";
import { SignUpForm } from "./sign-up-form";

export default async function SignUpPage() {
  const { user } = await getUser();
  if (user) redirect("/dashboard");

  return (
    <>
      <AuthPageSessionRedirect />
      <SignUpForm />
    </>
  );
}
