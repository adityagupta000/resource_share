export interface Profile {
  id: string
  name: string
  email: string
  roll_number: string | null
  semester: number | null
  branch: string | null
  role: "student" | "admin" | "moderator"
  profile_picture: string | null
  reputation_score: number | null
  created_at: string
  last_login: string
}

export interface Resource {
  id: string
  title: string
  description: string | null
  category: "notes" | "pyq" | "assignment" | "books"
  subject: string
  semester: number | null
  branch: string | null
  file_url: string
  file_name: string 
  file_size: number | null
  file_type: string | null
  uploaded_by: string | null
  downloads: number
  views: number
  average_rating: number
  tags: string[] | null
  verified: boolean
  created_at: string
  updated_at: string
  profiles?: Profile
}

export interface Rating {
  id: string
  resource_id: string
  user_id: string
  rating: number
  comment: string | null
  created_at: string
  profiles?: Profile
}

export interface Assignment {
  id: string
  user_id: string
  title: string
  subject: string | null
  description: string | null
  due_date: string
  priority: "low" | "medium" | "high"
  status: "pending" | "in-progress" | "completed"
  reminder_sent: boolean
  created_at: string
  completed_at: string | null
}

export interface Feedback {
  id: string
  user_id: string
  type: "bug" | "feature" | "report" | "other"
  subject: string
  description: string
  priority: "low" | "medium" | "high" | "critical"
  status: "open" | "in-progress" | "resolved" | "closed"
  resource_id: string | null
  screenshot_url: string | null
  admin_notes: string | null
  created_at: string
  updated_at: string
  resolved_at: string | null
  profiles?: Profile
}

export interface LostItem {
  id: string
  user_id: string
  title: string
  description: string
  category: string
  location: string
  item_image_url: string | null
  status: "lost" | "found" | "claimed"
  date_lost: string | null
  reward_offered: string | null
  created_at: string
  updated_at: string
  profiles?: Profile
}

export interface Claim {
  id: string
  item_id: string
  claimer_id: string
  claim_status: "pending" | "approved" | "rejected"
  claim_description: string | null
  claimed_at: string
  resolved_at: string | null
  conversation_opened_at?: string | null
  profiles?: Profile
  lost_items?: LostItem
}

export interface ItemMessage {
  id: string
  item_id: string
  sender_id: string
  receiver_id: string
  message_text: string
  is_read: boolean
  sent_at: string
  profiles?: Profile
}
