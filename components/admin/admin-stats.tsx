import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Users, FileText, MessageSquare, CheckSquare } from "lucide-react";

interface AdminStatsProps {
  stats: {
    totalUsers: number;
    totalResources: number;
    totalFeedback: number;
    pendingFeedback: number;
    totalAssignments: number;
  };
}

export function AdminStats({ stats }: AdminStatsProps) {
  const cards = [
    {
      title: "Total Users",
      value: stats.totalUsers,
      icon: Users,
      color: "blue",
      gradient: "from-blue/10 to-blue/5",
      border: "border-blue-500/30",
      bgIcon: "bg-black",
    },
    {
      title: "Total Resources",
      value: stats.totalResources,
      icon: FileText,
      color: "orange",
      gradient: "from-orange/10 to-orange/5",
      border: "border-orange-500/30",
      bgIcon: "bg-black",
    },
    {
      title: "Pending Feedback",
      value: stats.pendingFeedback,
      icon: MessageSquare,
      color: "red",
      gradient: "from-red/10 to-red/5",
      border: "border-red-500/30",
      bgIcon: "bg-black",
    },
    {
      title: "Total Assignments",
      value: stats.totalAssignments,
      icon: CheckSquare,
      color: "green",
      gradient: "from-green/10 to-green/5",
      border: "border-green-500/30",
      bgIcon: "bg-black",
    },
  ];

  const getIconColor = (color: string) => {
    const colors: Record<string, string> = {
      blue: "text-blue-600",
      orange: "text-orange-600",
      red: "text-red-600",
      green: "text-green-600",
    };
    return colors[color] || "text-primary";
  };

  const getColorClass = (color: string) => {
    const colors: Record<string, string> = {
      blue: "border-2 border-blue-500/30",
      orange: "border-2 border-orange-500/30",
      red: "border-2 border-red-500/30",
      green: "border-2 border-green-500/30",
    };
    return colors[color] || "border-2";
  };

  const getGradient = (color: string) => {
    const gradients: Record<string, string> = {
      blue: "bg-gradient-to-br from-blue-500/10 to-blue-500/5",
      orange: "bg-gradient-to-br from-orange-500/10 to-orange-500/5",
      red: "bg-gradient-to-br from-red-500/10 to-red-500/5",
      green: "bg-gradient-to-br from-green-500/10 to-green-500/5",
    };
    return gradients[color] || "bg-background";
  };

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-lg font-bold uppercase tracking-wide mb-3">
          Your Stats
        </h3>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <Card
            key={card.title}
            className={`p-6 transition-all hover:-translate-y-1 hover:shadow-lg ${getColorClass(card.color)} ${getGradient(card.color)}`}
          >
            <div className="flex items-center justify-between">
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  {card.title}
                </p>
                <p className="text-3xl font-bold">{card.value}</p>
              </div>
              <div
                className={`p-3 rounded-lg ${card.bgIcon} border-2 border-${card.color}-500/30`}
              >
                <card.icon className={`h-6 w-6 ${getIconColor(card.color)}`} />
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
