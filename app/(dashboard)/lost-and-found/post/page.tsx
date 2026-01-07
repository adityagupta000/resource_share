"use client"

import type React from "react"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Upload, ArrowLeft, Loader2 } from "lucide-react"
import { createClient } from "@/lib/supabase/client"

export default function PostItemPage() {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [imageUrl, setImageUrl] = useState<string>("")

  const [formData, setFormData] = useState({
    title: "",
    description: "",
    category: "other",
    location: "",
    status: "lost",
    reward_offered: "",
    date_lost: "",
  })

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setUploading(true)
    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (!user) {
        router.push("/auth/login")
        return
      }

      const fileName = `lost-items/${user.id}/${Date.now()}-${file.name}`
      const { error: uploadError, data } = await supabase.storage
        .from("resources")
        .upload(fileName, file, { cacheControl: "3600", upsert: true })

      if (uploadError) throw uploadError

      const {
        data: { publicUrl },
      } = supabase.storage.from("resources").getPublicUrl(fileName)

      setImageUrl(publicUrl)
    } catch (err) {
      console.error("Error uploading image:", err)
      alert("Failed to upload image")
    } finally {
      setUploading(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)

    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (!user) {
        router.push("/auth/login")
        return
      }

      const { error } = await supabase.from("lost_items").insert({
        user_id: user.id,
        title: formData.title,
        description: formData.description,
        category: formData.category,
        location: formData.location,
        status: formData.status,
        reward_offered: formData.reward_offered || null,
        date_lost: formData.date_lost || null,
        item_image_url: imageUrl || null,
      })

      if (error) throw error
      alert("Item posted successfully!")
      router.push("/lost-and-found")
    } catch (err) {
      console.error("Error posting item:", err)
      alert("Failed to post item")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <button onClick={() => router.back()} className="text-sidebar-primary hover:text-sidebar-primary/80">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="text-3xl font-bold">Post Lost Item</h1>
      </div>

      <Card className="rounded-xl border-2 border-sidebar-border p-6">
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Image upload */}
          <div>
            <label className="block text-sm font-medium mb-3">Item Image</label>
            <div className="relative">
              {imageUrl ? (
                <div className="relative w-full h-64 rounded-lg overflow-hidden border-2 border-sidebar-border">
                  <img src={imageUrl || "/placeholder.svg"} alt="Preview" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setImageUrl("")}
                    className="absolute top-2 right-2 bg-red-500 text-white rounded px-2 py-1 text-xs"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center w-full h-64 border-2 border-dashed border-sidebar-border rounded-lg cursor-pointer hover:bg-sidebar-accent/50 transition">
                  <div className="flex flex-col items-center justify-center pt-5 pb-6">
                    {uploading ? (
                      <>
                        <Loader2 className="h-8 w-8 animate-spin text-sidebar-primary mb-2" />
                        <p className="text-sm text-sidebar-foreground/70">Uploading...</p>
                      </>
                    ) : (
                      <>
                        <Upload className="h-8 w-8 text-sidebar-primary mb-2" />
                        <p className="text-sm font-medium">Click to upload or drag and drop</p>
                        <p className="text-xs text-sidebar-foreground/60">PNG, JPG, GIF up to 10MB</p>
                      </>
                    )}
                  </div>
                  <input
                    type="file"
                    className="hidden"
                    accept="image/*"
                    onChange={handleImageUpload}
                    disabled={uploading}
                  />
                </label>
              )}
            </div>
          </div>

          {/* Title */}
          <div>
            <label className="block text-sm font-medium mb-2">Item Title</label>
            <Input
              type="text"
              placeholder="e.g., Red Backpack, Samsung Galaxy Phone"
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              className="rounded-lg border-2 border-sidebar-border"
              required
            />
          </div>

          {/* Description */}
          <div>
            <label className="block text-sm font-medium mb-2">Description</label>
            <Textarea
              placeholder="Describe the item in detail (color, brand, distinguishing features, etc.)"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className="rounded-lg border-2 border-sidebar-border"
              rows={4}
              required
            />
          </div>

          {/* Category & Status */}
          <div className="grid gap-4 grid-cols-1 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium mb-2">Category</label>
              <select
                value={formData.category}
                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                className="w-full rounded-lg border-2 border-sidebar-border px-3 py-2 bg-background"
              >
                <option value="wallet">Wallet</option>
                <option value="keys">Keys</option>
                <option value="phone">Phone</option>
                <option value="laptop">Laptop</option>
                <option value="accessories">Accessories</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Status</label>
              <select
                value={formData.status}
                onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                className="w-full rounded-lg border-2 border-sidebar-border px-3 py-2 bg-background"
              >
                <option value="lost">Lost</option>
                <option value="found">Found</option>
              </select>
            </div>
          </div>

          {/* Location */}
          <div>
            <label className="block text-sm font-medium mb-2">Location</label>
            <Input
              type="text"
              placeholder="Where was the item lost/found?"
              value={formData.location}
              onChange={(e) => setFormData({ ...formData, location: e.target.value })}
              className="rounded-lg border-2 border-sidebar-border"
              required
            />
          </div>

          {/* Date Lost */}
          <div>
            <label className="block text-sm font-medium mb-2">Date Lost/Found</label>
            <Input
              type="date"
              value={formData.date_lost}
              onChange={(e) => setFormData({ ...formData, date_lost: e.target.value })}
              className="rounded-lg border-2 border-sidebar-border"
            />
          </div>

          {/* Reward */}
          <div>
            <label className="block text-sm font-medium mb-2">Reward (Optional)</label>
            <Input
              type="text"
              placeholder="e.g., 500 Rupees or Free Coffee"
              value={formData.reward_offered}
              onChange={(e) => setFormData({ ...formData, reward_offered: e.target.value })}
              className="rounded-lg border-2 border-sidebar-border"
            />
          </div>

          {/* Submit */}
          <div className="flex gap-3 pt-6">
            <Button
              type="button"
              variant="outline"
              onClick={() => router.back()}
              className="flex-1 rounded-lg border-2 border-sidebar-border"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={loading || !formData.title || !formData.description || !formData.location}
              className="flex-1 rounded-lg bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90 gap-2"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {loading ? "Posting..." : "Post Item"}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  )
}
