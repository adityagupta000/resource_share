import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FileText, CheckSquare, Clock, ArrowRight } from "lucide-react";
import type { Resource, Assignment } from "@/lib/types";
import { formatDistanceToNow } from "date-fns";

interface RecentActivityProps {
  resources: Resource[];
  assignments: Assignment[];
}

export function RecentActivity({
  resources,
  assignments,
}: RecentActivityProps) {
  const activities = [
    ...resources.slice(0, 3).map((r) => ({
      id: r.id,
      type: "resource" as const,
      title: r.title,
      subtitle: `${r.category} - ${r.subject} (Sem ${r.semester})`,
      time: r.created_at,
      icon: FileText,
      badge: r.category,
    })),
    ...assignments.slice(0, 3).map((a) => ({
      id: a.id,
      type: "assignment" as const,
      title: a.title,
      subtitle: `Due: ${new Date(a.due_date).toLocaleDateString()}`,
      time: a.created_at,
      icon: CheckSquare,
      badge: a.priority,
    })),
  ]
    .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())
    .slice(0, 6);

  const getBadgeColor = (badge: string) => {
    switch (badge) {
      case "notes":
      case "low":
        return "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20";
      case "pyq":
      case "medium":
        return "bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20";
      case "assignment":
      case "high":
        return "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20";
      case "books":
        return "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20";
      default:
        return "bg-muted text-muted-foreground border-muted";
    }
  };

  return (
    <Card
      className={`border-2 border-primary/50 bg-linear-to-br from-primary/5 to-transparent ${
        activities.length === 0 ? "lg:min-h-[18.5625rem]" : ""
      }`}
    >
      <CardHeader className="pb-4">
        <CardTitle className="text-lg font-bold uppercase tracking-wide">
          Recent Activity
        </CardTitle>
        <p className="text-xs text-muted-foreground font-mono mt-1">
          Latest uploads and assignments
        </p>
      </CardHeader>
      <CardContent>
        {activities.length === 0 ? (
          <div className="text-center py-12 space-y-2">
            <p className="text-sm text-muted-foreground font-mono">
              No recent activity yet
            </p>
            <p className="text-xs text-muted-foreground">
              Start by adding resources or assignments!
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {activities.map((activity) => (
              <div
                key={activity.id}
                className="group flex items-start gap-4 rounded-lg border border-border/50 bg-background/50 p-4 hover:bg-background/80 transition-all duration-300 hover:border-primary/50"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border-2 border-primary/30 bg-primary/10 group-hover:border-primary/60 transition-colors">
                  <activity.icon className="h-5 w-5 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="truncate font-semibold text-foreground">
                    {activity.title}
                  </p>
                  <p className="truncate text-xs font-mono text-muted-foreground mt-1">
                    {activity.subtitle}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-2 shrink-0">
                  <Badge
                    variant="outline"
                    className={`text-xs border capitalize ${getBadgeColor(activity.badge)}`}
                  >
                    {activity.badge}
                  </Badge>
                  <div className="flex items-center gap-1 text-xs text-muted-foreground font-mono">
                    <Clock className="h-3 w-3" />
                    {formatDistanceToNow(new Date(activity.time), {
                      addSuffix: true,
                    })}
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-primary transition-colors opacity-0 group-hover:opacity-100" />
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
