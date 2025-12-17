"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { FileText, CheckSquare, Plus } from "lucide-react"
import Link from "next/link"

export function QuickActions() {
  const actions = [
    {
      title: "Upload Resource",
      description: "Share notes, PYQs, or books",
      icon: FileText,
      href: "/resources/upload",
      color: "border-primary bg-primary/10",
    },
    {
      title: "Add Assignment",
      description: "Track your deadlines",
      icon: CheckSquare,
      href: "/assignments/create",
      color: "border-primary bg-primary/10",
    },
  ]

  return (
    <Card className="border-2 border-primary/80 bg-card">
      <CardHeader>
        <CardTitle className="text-lg font-bold uppercase tracking-wide">Quick Actions</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {actions.map((action) => (
          <Button
            key={action.title}
            asChild
            variant="outline"
            className="h-auto justify-start gap-3 border-2 border-primary/50 bg-transparent p-4 text-left hover:border-primary hover:bg-primary/5"
          >
            <Link href={action.href}>
              <div className={`flex h-10 w-10 items-center justify-center border-2 ${action.color}`}>
                <action.icon className="h-5 w-5 text-primary" />
              </div>
              <div className="flex-1">
                <p className="font-semibold uppercase tracking-wide">{action.title}</p>
                <p className="text-xs font-mono text-muted-foreground">{action.description}</p>
              </div>
              <Plus className="h-4 w-4 text-primary" />
            </Link>
          </Button>
        ))}
      </CardContent>
    </Card>
  )
}
