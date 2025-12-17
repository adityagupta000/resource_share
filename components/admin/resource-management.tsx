"use client"

import { useState } from "react"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import type { Resource } from "@/lib/types"
import { Search, Trash2, CheckCircle, XCircle } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { useRouter } from "next/navigation"

interface ResourceManagementProps {
  resources: Resource[]
}

export function ResourceManagement({ resources }: ResourceManagementProps) {
  const router = useRouter()
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState<string | null>(null)

  const filteredResources = resources.filter(
    (resource) =>
      resource.title.toLowerCase().includes(search.toLowerCase()) ||
      resource.subject.toLowerCase().includes(search.toLowerCase()),
  )

  const handleDeleteResource = async (resourceId: string) => {
    if (!confirm("Are you sure you want to delete this resource?")) return

    setLoading(resourceId)
    const supabase = createClient()
    const { error } = await supabase.from("resources").delete().eq("id", resourceId)

    if (error) {
      alert("Failed to delete resource")
    } else {
      router.refresh()
    }
    setLoading(null)
  }

  const handleVerifyResource = async (resourceId: string, verified: boolean) => {
    setLoading(resourceId)
    const supabase = createClient()
    const { error } = await supabase.from("resources").update({ verified }).eq("id", resourceId)

    if (error) {
      alert("Failed to update resource")
    } else {
      router.refresh()
    }
    setLoading(null)
  }

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Search resources by title or subject..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-10"
        />
      </div>

      <div className="grid gap-4">
        {filteredResources.map((resource) => (
          <Card key={resource.id} className="border-2 p-4 sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold">{resource.title}</h3>
                  {resource.verified && (
                    <Badge className="bg-green-500/10 text-green-600 border-green-500/20">Verified</Badge>
                  )}
                </div>
                <div className="flex flex-wrap gap-4 text-sm text-muted-foreground">
                  <span>{resource.subject}</span>
                  <span>Sem {resource.semester}</span>
                  <span>{resource.category}</span>
                  <span>By: {resource.profiles?.name}</span>
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleVerifyResource(resource.id, !resource.verified)}
                  disabled={loading === resource.id}
                >
                  {resource.verified ? <XCircle className="h-4 w-4" /> : <CheckCircle className="h-4 w-4" />}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleDeleteResource(resource.id)}
                  disabled={loading === resource.id}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </Card>
        ))}
      </div>

      {filteredResources.length === 0 && (
        <Card className="border-2 p-12 text-center">
          <p className="text-muted-foreground">No resources found.</p>
        </Card>
      )}
    </div>
  )
}
