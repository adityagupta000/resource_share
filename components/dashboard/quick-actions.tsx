"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FileText, CheckSquare, ArrowRight } from "lucide-react";
import Link from "next/link";

export function QuickActions() {
  const actions = [
    {
      title: "Upload Resource",
      description: "Share notes, PYQs, or books",
      icon: FileText,
      href: "/resources/upload",
      bgGradient: "from-blue-500/10 to-blue-400/5",
      borderColor: "border-blue-500/30",
      textColor: "text-blue-600 dark:text-blue-400",
    },
    {
      title: "Add Assignment",
      description: "Track your deadlines",
      icon: CheckSquare,
      href: "/assignments/create",
      bgGradient: "from-purple-500/10 to-purple-400/5",
      borderColor: "border-purple-500/30",
      textColor: "text-purple-600 dark:text-purple-400",
    },
  ];

  return (
    <Card className="border-2 border-primary/50 bg-linear-to-br from-primary/5 to-transparent">
      <CardHeader className="pb-4">
        <CardTitle className="text-lg font-bold uppercase tracking-wide">
          Quick Actions
        </CardTitle>
        <p className="text-xs text-muted-foreground font-mono mt-1">
          Get started quickly
        </p>
      </CardHeader>
      <CardContent className="grid min-w-0 grid-cols-1 gap-3">
        {actions.map((action) => {
          const Icon = action.icon;
          return (
            <Button
              key={action.title}
              asChild
              variant="outline"
              className={`group h-auto w-full min-w-0 justify-between gap-3 whitespace-normal border-2 ${action.borderColor} bg-linear-to-br ${action.bgGradient} p-4 text-left hover:border-primary/60 transition-all duration-300`}
            >
              <Link
                href={action.href}
                className="flex w-full min-w-0 items-center justify-between"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border-2 ${action.borderColor} bg-primary/10 transition-colors group-hover:border-primary/60`}
                  >
                    <Icon className={`h-5 w-5 ${action.textColor}`} />
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold uppercase tracking-wide text-sm">
                      {action.title}
                    </p>
                    <p className="text-xs font-mono text-muted-foreground">
                      {action.description}
                    </p>
                  </div>
                </div>
                <ArrowRight className="h-5 w-5 shrink-0 text-muted-foreground group-hover:text-primary transition-colors" />
              </Link>
            </Button>
          );
        })}
      </CardContent>
    </Card>
  );
}
