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
import { toast } from "sonner"
import { useFormDraft } from "@/hooks/use-form-draft"
import {
  IMAGE_MAX_BYTES,
  IMAGE_UPLOAD_ACCEPT,
} from "@/lib/file-validation"
import { getApiFieldErrors } from "@/lib/api-field-errors"
import { getPrivateFileReference } from "@/lib/private-file-reference"

const BRANCHES = ["CSE", "ECE", "EEE", "ME", "CE", "IT", "AI/ML", "Data Science"]
const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8]

interface ProfileFormProps {
  profile: Pick<
    Profile,
    "name" | "roll_number" | "semester" | "branch" | "profile_picture"
  > | null
  email: string
  userId: string
}

export function ProfileForm({ profile, email, userId }: ProfileFormProps) {
  const router = useRouter()
  const [isLoading, setIsLoading] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [picturePreview, setPicturePreview] = useState(
    getPrivateFileReference(profile?.profile_picture),
  )
  const [selectedPicture, setSelectedPicture] = useState<File | null>(null)
  const [profilePictureAssetId, setProfilePictureAssetId] = useState<string | null>(null)
  const [isUploadingPicture, setIsUploadingPicture] = useState(false)
  const [pictureError, setPictureError] = useState<string | null>(null)
  const pictureObjectUrl = useRef<string | null>(null)
  const { formData, setFormData, clearDraft, resetDraft } = useFormDraft("profile", {
    name: profile?.name || "",
    rollNumber: profile?.roll_number || "",
    semester: profile?.semester?.toString() || "",
    branch: profile?.branch || "",
  }, {
    userId,
    persistFields: ["name", "rollNumber", "semester", "branch"],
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
    if (file && file.size > IMAGE_MAX_BYTES) {
      setPictureError(
        `Image must not exceed ${IMAGE_MAX_BYTES / (1024 * 1024)} MiB. Choose a smaller image.`,
      )
      event.target.value = ""
      return
    }
    if (pictureObjectUrl.current) {
      URL.revokeObjectURL(pictureObjectUrl.current)
      pictureObjectUrl.current = null
    }
    setSelectedPicture(file)
    setProfilePictureAssetId(null)
    setPictureError(null)
    if (file) {
      pictureObjectUrl.current = URL.createObjectURL(file)
      setPicturePreview(pictureObjectUrl.current)
    } else {
      setPicturePreview(getPrivateFileReference(profile?.profile_picture))
    }
  }

  const handlePictureUpload = async () => {
    if (!selectedPicture) {
      setPictureError("Choose a picture before uploading")
      return
    }

    setIsUploadingPicture(true)
    setPictureError(null)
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
        const apiFieldErrors = getApiFieldErrors(result)
        if (apiFieldErrors.file) {
          setPictureError(apiFieldErrors.file)
          return
        }
        throw new Error(result.error || "Failed to upload profile picture")
      }
      const assetId = result?.data?.assetId
      if (
        typeof assetId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          assetId,
        )
      ) {
        throw new Error("The upload did not return a valid picture reference.")
      }
      setPictureError(null)
      setProfilePictureAssetId(assetId)
      toast.info("Picture uploaded. Save changes to add it to your profile.")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to upload profile picture")
    } finally {
      setIsUploadingPicture(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isUploadingPicture) {
      const message = "Wait for the picture upload to finish before saving."
      setPictureError(message)
      toast.error(message)
      return
    }
    if (selectedPicture && !profilePictureAssetId) {
      const message = 'Upload the selected picture before saving profile changes.'
      setPictureError(message)
      toast.error(message)
      return
    }

    setIsLoading(true)
    setFieldErrors({})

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
        const apiFieldErrors = getApiFieldErrors(data)
        setFieldErrors(apiFieldErrors)
        if (Object.keys(apiFieldErrors).length > 0) return
        throw new Error(data.error || "Failed to update profile")
      }

      const result = await response.json()
      if (profilePictureAssetId) {
        const expectedReference = `/api/files/${profilePictureAssetId}`
        if (result.data?.profile_picture !== expectedReference) {
          throw new Error("The profile picture was not saved. Please try again.")
        }
        setPicturePreview(`/api/files/${profilePictureAssetId}`)
        setSelectedPicture(null)
        setProfilePictureAssetId(null)
      }
      clearDraft()
      toast.success("Profile updated successfully.")
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update profile")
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
              maxLength={100}
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={fieldErrors.name ? "name-error" : "name-limit"}
              className="bg-background"
            />
            <p id={fieldErrors.name ? "name-error" : "name-limit"} className={fieldErrors.name ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>{fieldErrors.name || "2–100 characters."}</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="profile-picture">Profile picture</Label>
            <Input
              id="profile-picture"
              type="file"
              accept={IMAGE_UPLOAD_ACCEPT}
              disabled={isUploadingPicture || isLoading}
              onChange={handlePictureSelection}
              aria-invalid={Boolean(pictureError)}
              aria-describedby={
                pictureError ? "profile-picture-error" : "profile-picture-limit"
              }
              className="bg-background"
            />
            <p id="profile-picture-limit" className="text-xs text-muted-foreground">
              JPEG, PNG, GIF, or WebP up to {IMAGE_MAX_BYTES / 1024 / 1024} MiB. A selected file must be chosen again after refresh.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={handlePictureUpload}
              disabled={!selectedPicture || isUploadingPicture || isLoading}
            >
              {isUploadingPicture ? "Uploading..." : "Upload picture"}
            </Button>
            {pictureError && (
              <p
                id="profile-picture-error"
                role="alert"
                className="text-sm text-destructive"
              >
                {pictureError}
              </p>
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
              maxLength={50}
              aria-invalid={Boolean(fieldErrors.roll_number)}
              aria-describedby={fieldErrors.roll_number ? "roll-number-error" : "roll-number-limit"}
              className="bg-background"
            />
            <p id={fieldErrors.roll_number ? "roll-number-error" : "roll-number-limit"} className={fieldErrors.roll_number ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>{fieldErrors.roll_number || "Up to 50 characters."}</p>
          </div>

          {/* Semester & Branch */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <div className="min-w-0 space-y-2">
              <Label>Semester</Label>
              <Select
                value={formData.semester}
                onValueChange={(value) => setFormData({ ...formData, semester: value })}
              >
                <SelectTrigger className="w-full bg-background">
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

            <div className="min-w-0 space-y-2">
              <Label>Branch</Label>
              <Select value={formData.branch} onValueChange={(value) => setFormData({ ...formData, branch: value })}>
                <SelectTrigger className="w-full bg-background">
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

          <div className="flex gap-3">
          <Button type="button" variant="outline" className="flex-1" onClick={() => { resetDraft(); setFieldErrors({}); setPictureError(null); }}>
            Reset
          </Button>
          <Button
            type="submit"
            className="flex-1"
            disabled={isLoading || isUploadingPicture}
          >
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
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
