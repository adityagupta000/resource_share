import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import Link from "next/link";
import { FeedbackList } from "@/components/feedback/feedback-list";
import { FeedbackFilters } from "@/components/feedback/feedback-filters";
import { FeedbackSkeleton } from "@/components/skeletons/feedback-skeleton";
import { Suspense } from "react";

async function FeedbackContent({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; status?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Get user profile to check if admin
  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user?.id)
    .single();

  const isAdmin = profile?.role === "admin" || profile?.role === "moderator";

  let query;

  if (isAdmin) {
    query = supabase
      .from("feedback")
      .select("*, profiles(name, email)")
      .order("created_at", { ascending: false });
  } else {
    query = supabase
      .from("feedback")
      .select(
        `
        id,
        user_id,
        type,
        subject,
        description,
        priority,
        status,
        resource_id,
        screenshot_url,
        created_at,
        updated_at,
        resolved_at,
        profiles(name, email)
      `
      )
      .eq("user_id", user?.id)
      .order("created_at", { ascending: false });
  }

  if (params.type) {
    query = query.eq("type", params.type);
  }

  if (params.status) {
    query = query.eq("status", params.status);
  }

  const { data: feedback } = await query;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold md:text-3xl">Feedback & Reports</h1>
          <p className="text-muted-foreground">
            {isAdmin
              ? "Manage user feedback and reports."
              : "Submit feedback or report issues."}
          </p>
        </div>
        <Button asChild>
          <Link href="/feedback/create">
            <Plus className="mr-2 h-4 w-4" />
            Submit Feedback
          </Link>
        </Button>
      </div>

      <FeedbackFilters />

      <FeedbackList feedback={feedback || []} isAdmin={isAdmin} />
    </div>
  );
}

export default function FeedbackPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; status?: string }>;
}) {
  return (
    <Suspense fallback={<FeedbackSkeleton />}>
      <FeedbackContent searchParams={searchParams} />
    </Suspense>
  );
}
