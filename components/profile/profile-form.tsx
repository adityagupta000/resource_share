"use client"

import type React from "react"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import Image from "next/image"
import { fetchWithCSRF } from "@/lib/csrf"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Loader2, Save } from "lucide-react"
import type { Profile } from "@/lib/types"

const BRANCHES = ["CSE", "ECE", "EEE", "ME", "CE", "IT", "AI/ML", "Data Science"]
const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8]

interface ProfileFormProps {
  profile: Profile | null
  email: string
}

export function ProfileForm({ profile, email }: ProfileFormProps) {
  const router = useRouter()
  const [isLoading, setIsLoading] = useState(false)
  const [success, setSuccess] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [picturePreview, setPicturePreview] = useState(profile?.profile_picture || null)
  const [selectedPicture, setSelectedPicture] = useState<File | null>(null)
  const [profilePictureAssetId, setProfilePictureAssetId] = useState<string | null>(null)
  const [isUploadingPicture, setIsUploadingPicture] = useState(false)
  const [pictureError, setPictureError] = useState<string | null>(null)
  const [pictureNotice, setPictureNotice] = useState<string | null>(null)
  const pictureObjectUrl = useRef<string | null>(null)
  const [formData, setFormData] = useState({
    name: profile?.name || "",
    rollNumber: profile?.roll_number || "",
    semester: profile?.semester?.toString() || "",
    branch: profile?.branch || "",
  })

  useEffect(() => {
    return () => {
      if (pictureObjectUrl.current) {
        URL.revokeObjectURL(pictureObjectUrl.current)
      }
    }
  }, [])

  const handlePictureSelection = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] || null
    if (pictureObjectUrl.current) {
      URL.revokeObjectURL(pictureObjectUrl.current)
      pictureObjectUrl.current = null
    }
    setSelectedPicture(file)
    setProfilePictureAssetId(null)
    setPictureError(null)
    setPictureNotice(null)
    if (file) {
      pictureObjectUrl.current = URL.createObjectURL(file)
      setPicturePreview(pictureObjectUrl.current)
    } else {
      setPicturePreview(profile?.profile_picture || null)
    }
  }

  const handlePictureUpload = async () => {
    if (!selectedPicture) {
      setPictureError("Choose a picture before uploading")
      return
    }

    setIsUploadingPicture(true)
    setPictureError(null)
    setPictureNotice(null)
    try {
      const uploadData = new FormData()
      uploadData.set("file", selectedPicture)
      uploadData.set("type", "profile")
      const response = await fetchWithCSRF("/api/upload", {
        method: "POST",
        body: uploadData,
      })
      const result = await response.json()
      if (!response.ok) {
        throw new Error(result.error || "Failed to upload profile picture")
      }
      setProfilePictureAssetId(result.data.assetId)
      setPictureNotice("Picture uploaded. Save changes to attach it to your profile.")
    } catch (err) {
      setPictureError(err instanceof Error ? err.message : "Failed to upload profile picture")
    } finally {
      setIsUploadingPicture(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setError(null)
    setSuccess(false)

    try {
      const response = await fetchWithCSRF("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.name,
          roll_number: formData.rollNumber || null,
          semester: formData.semester ? Number.parseInt(formData.semester) : null,
          branch: formData.branch || null,
          ...(profilePictureAssetId
            ? { profile_picture_asset_id: profilePictureAssetId }
            : {}),
        }),
      })

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error || "Failed to update profile")
      }

      setSuccess(true)
      if (profilePictureAssetId) {
        setPicturePreview(`/api/files/${profilePictureAssetId}`)
        setSelectedPicture(null)
        setProfilePictureAssetId(null)
        setPictureNotice(null)
      }
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update profile")
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <Card className="border-border/50 bg-card/50">
      <CardHeader>
        <div className="flex items-center gap-3">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/20 text-xl font-semibold text-primary">
            {picturePreview ? (
              <Image
                src={picturePreview}
                alt={`${formData.name || "User"} profile picture`}
                width={56}
                height={56}
                unoptimized
                className="h-14 w-14 rounded-full object-cover"
              />
            ) : (
              formData.name?.charAt(0).toUpperCase() || "U"
            )}
          </div>
          <div>
            <CardTitle>{formData.name || "Your Name"}</CardTitle>
            <CardDescription>{email}</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Name */}
          <div className="space-y-2">
            <Label htmlFor="name">Full Name</Label>
            <Input
              id="name"
              placeholder="Your full name"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              required
              className="bg-background"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="profile-picture">Profile picture</Label>
            <Input
              id="profile-picture"
              type="file"
              accept="image/jpeg,image/png,image/gif,image/webp"
              onChange={handlePictureSelection}
              className="bg-background"
            />
            <Button
              type="button"
              variant="outline"
              onClick={handlePictureUpload}
              disabled={!selectedPicture || isUploadingPicture}
            >
              {isUploadingPicture ? "Uploading..." : "Upload picture"}
            </Button>
            <p className="text-xs text-muted-foreground">
              Choose a JPEG, PNG, GIF, or WebP image up to 10 MiB. Upload it, then save your changes.
            </p>
            {pictureError && (
              <p role="alert" className="text-sm text-destructive">{pictureError}</p>
            )}
            {pictureNotice && (
              <p role="status" className="text-sm text-muted-foreground">{pictureNotice}</p>
            )}
          </div>

          {/* Email (read-only) */}
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" value={email} disabled className="bg-muted" />
            <p className="text-xs text-muted-foreground">Email cannot be changed</p>
          </div>

          {/* Roll Number */}
          <div className="space-y-2">
            <Label htmlFor="rollNumber">Roll Number</Label>
            <Input
              id="rollNumber"
              placeholder="e.g., 21CSE001"
              value={formData.rollNumber}
              onChange={(e) => setFormData({ ...formData, rollNumber: e.target.value })}
              className="bg-background"
            />
          </div>

          {/* Semester & Branch */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Semester</Label>
              <Select
                value={formData.semester}
                onValueChange={(value) => setFormData({ ...formData, semester: value })}
              >
                <SelectTrigger className="bg-background">
                  <SelectValue placeholder="Select semester" />
                </SelectTrigger>
                <SelectContent>
                  {SEMESTERS.map((sem) => (
                    <SelectItem key={sem} value={sem.toString()}>
                      Semester {sem}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Branch</Label>
              <Select value={formData.branch} onValueChange={(value) => setFormData({ ...formData, branch: value })}>
                <SelectTrigger className="bg-background">
                  <SelectValue placeholder="Select branch" />
                </SelectTrigger>
                <SelectContent>
                  {BRANCHES.map((branch) => (
                    <SelectItem key={branch} value={branch}>
                      {branch}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {error && <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}

          {success && (
            <div className="rounded-md bg-chart-1/10 p-3 text-sm text-chart-1">Profile updated successfully!</div>
          )}

          <Button type="submit" className="w-full" disabled={isLoading}>
            {isLoading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Save className="mr-2 h-4 w-4" />
                Save Changes
              </>
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
