import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Users, FileText, MessageSquare, CheckSquare, Package } from "lucide-react";

interface AdminStatsProps {
  stats: {
    totalUsers: number;
    totalResources: number;
    totalFeedback: number;
    totalLostItems: number;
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
    },
    {
      title: "Total Resources",
      value: stats.totalResources,
      icon: FileText,
      color: "orange",
      gradient: "from-orange/10 to-orange/5",
      border: "border-orange-500/30",
    },
    {
      title: "Lost & Found Items",
      value: stats.totalLostItems,
      icon: Package,
      color: "purple",
      gradient: "from-purple/10 to-purple/5",
      border: "border-purple-500/30",
    },
    {
      title: "Pending Feedback",
      value: stats.pendingFeedback,
      icon: MessageSquare,
      color: "red",
      gradient: "from-red/10 to-red/5",
      border: "border-red-500/30",
    },
  ];

  const getIconColor = () => {
    return "text-primary";
  };

  const getColorClass = (color: string) => {
    const colors: Record<string, string> = {
      blue: "border-2 border-blue-500/30",
      orange: "border-2 border-orange-500/30",
      red: "border-2 border-red-500/30",
      green: "border-2 border-green-500/30",
      purple: "border-2 border-purple-500/30",
    };
    return colors[color] || "border-2";
  };

  const getGradient = (color: string) => {
    const gradients: Record<string, string> = {
      blue: "bg-linear-to-br from-blue-500/10 to-blue-500/5",
      orange: "bg-linear-to-br from-orange-500/10 to-orange-500/5",
      red: "bg-linear-to-br from-red-500/10 to-red-500/5",
      green: "bg-linear-to-br from-green-500/10 to-green-500/5",
      purple: "bg-linear-to-br from-purple-500/10 to-purple-500/5",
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
                className={`p-3 rounded-lg bg-primary/10 border-2 border-${card.color}-500/30`}
              >
                <card.icon className={`h-6 w-6 ${getIconColor()}`} />
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
