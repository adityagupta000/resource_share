import { FeedbackForm } from "@/components/feedback/feedback-form"

export default function CreateFeedbackPage() {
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
