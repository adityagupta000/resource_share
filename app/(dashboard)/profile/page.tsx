import { redirect } from "next/navigation"
import { getUser } from "@/lib/auth/server"
import { query } from "@/lib/database/client"
import { ProfileForm } from "@/components/profile/profile-form"
import { ChangePasswordForm } from "@/components/profile/change-password-form"
import { DashboardPageHeader } from "@/components/dashboard/page-header"
import { previewProfiles } from "@/lib/preview/fixtures"

export default async function ProfilePage() {
  const { user, error } = await getUser()

  if (error || !user) {
    redirect("/auth/login")
  }

  // Fetch user profile
  const profile = user.isPreview
    ? previewProfiles[user.previewRole ?? "student"]
    : (
        await query(
          `SELECT name, roll_number, semester, branch, profile_picture
           FROM profiles WHERE id = $1`,
          [user.id],
        )
      ).rows[0]

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <DashboardPageHeader
        title="Profile"
        description="Manage your account settings and profile information."
      />

      <ProfileForm profile={profile} email={user.email || ""} userId={user.id} />
      <ChangePasswordForm />
    </div>
  )
}
