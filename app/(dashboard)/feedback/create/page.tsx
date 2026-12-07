import { FeedbackForm } from "@/components/feedback/feedback-form"
import { getUser } from "@/lib/auth/server"
import { getDashboardProfile } from "@/lib/auth/server"
import { query } from "@/lib/database/client"
import { redirect } from "next/navigation"
import { DashboardPageHeader } from "@/components/dashboard/page-header"

export default async function CreateFeedbackPage() {
  const { user } = await getUser()
  if (!user) {
    redirect("/auth/login")
  }
  const role = user.isPreview
    ? (await getDashboardProfile(user.id))?.role
    : (
        await query<{ role: string }>(
          "SELECT role FROM profiles WHERE id = $1",
          [user.id],
        )
      ).rows[0]?.role
  if (role === "moderator") {
    redirect("/admin")
  }
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <DashboardPageHeader
        title="Submit Feedback"
        description="Help us improve CampusConnect by sharing your thoughts or reporting issues."
      />

      <FeedbackForm />
    </div>
  )
}
