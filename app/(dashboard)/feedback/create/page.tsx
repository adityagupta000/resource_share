import { FeedbackForm } from "@/components/feedback/feedback-form"
import { getUser } from "@/lib/auth/server"
import { query } from "@/lib/database/client"
import { redirect } from "next/navigation"

export default async function CreateFeedbackPage() {
  const { user } = await getUser()
  if (!user) {
    redirect("/auth/login")
  }
  const roleResult = await query<{ role: string }>(
    "SELECT role FROM profiles WHERE id = $1",
    [user.id],
  )
  if (roleResult.rows[0]?.role === "moderator") {
    redirect("/admin")
  }
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold md:text-3xl">Submit Feedback</h1>
        <p className="text-muted-foreground">
          Help us improve CampusConnect by sharing your thoughts or reporting issues.
        </p>
      </div>

      <FeedbackForm />
    </div>
  )
}
