import { Card, CardContent } from "@/components/ui/card";
import { FileText, CheckSquare, TrendingUp, Award } from "lucide-react";
import { Badge } from "@/components/ui/badge";

interface StatsCardsProps {
  stats: {
    totalResources: number;
    pendingAssignments: number;
    completedAssignments: number;
  };
}

export function StatsCards({ stats }: StatsCardsProps) {
  const cards = [
    {
      title: "Resources Shared",
      value: stats.totalResources,
      description: "Study materials uploaded",
      icon: FileText,
      trend: "+12%",
      bgGradient: "from-blue-500/10 to-blue-400/5",
      borderColor: "border-blue-500/30",
      textColor: "text-blue-600 dark:text-blue-400",
    },
    {
      title: "Pending Tasks",
      value: stats.pendingAssignments,
      description: "Assignments due",
      icon: CheckSquare,
      trend: `${stats.completedAssignments} done`,
      bgGradient: "from-orange-500/10 to-orange-400/5",
      borderColor: "border-orange-500/30",
      textColor: "text-orange-600 dark:text-orange-400",
    },
    {
      title: "Completion Rate",
      value:
        stats.completedAssignments + stats.pendingAssignments > 0
          ? Math.round(
              (stats.completedAssignments /
                (stats.completedAssignments + stats.pendingAssignments)) *
                100,
            )
          : 0,
      suffix: "%",
      description: "This semester",
      icon: TrendingUp,
      trend: "On track",
      bgGradient: "from-green-500/10 to-green-400/5",
      borderColor: "border-green-500/30",
      textColor: "text-green-600 dark:text-green-400",
    },
    {
      title: "Total Completed",
      value: stats.completedAssignments,
      description: "Tasks finished",
      icon: Award,
      trend: "Keep it up",
      bgGradient: "from-purple-500/10 to-purple-400/5",
      borderColor: "border-purple-500/30",
      textColor: "text-purple-600 dark:text-purple-400",
    },
  ];

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <Card
            key={card.title}
            className={`border-2 ${card.borderColor} bg-gradient-to-br ${card.bgGradient} backdrop-blur-sm hover:shadow-lg transition-all duration-300 hover:-translate-y-1`}
          >
            <CardContent className="p-6 space-y-4">
              <div className="flex items-start justify-between">
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-lg border-2 ${card.borderColor} bg-black`}
                >
                  <Icon className={`h-5 w-5 ${card.textColor}`} />
                </div>
                <Badge variant="outline" className="text-xs font-mono">
                  {card.trend}
                </Badge>
              </div>

              <div className="space-y-1">
                <p className="text-xs text-muted-foreground font-mono uppercase tracking-wide">
                  {card.description}
                </p>
                <p className="text-3xl font-bold">
                  {card.value}
                  {card.suffix && (
                    <span className="text-lg text-muted-foreground ml-1">
                      {card.suffix}
                    </span>
                  )}
                </p>
              </div>

              <p className="text-sm font-semibold text-foreground">
                {card.title}
              </p>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
