import type {
  Assignment,
  Feedback,
  LostItem,
  Profile,
  Rating,
  Resource,
} from "@/lib/types";
import type { PreviewRole } from "@/lib/preview/session";

export const previewLostItemImagePaths = {
  bottle: "/demo/lost-and-found/bottle.png",
  calculator: "/demo/lost-and-found/calculator.png",
} as const;

const previewLostItemImagePathSet = new Set<string>(
  Object.values(previewLostItemImagePaths),
);

export function getPreviewLostItemImageReference(
  value: unknown,
): string | null {
  return typeof value === "string" && previewLostItemImagePathSet.has(value)
    ? value
    : null;
}

const demoCreatedAt = "2026-01-15T10:00:00.000Z";
const demoUpdatedAt = "2026-01-16T10:00:00.000Z";

export const previewProfiles: Record<PreviewRole, Profile> = {
  student: {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Riya Student",
    email: "riya.student@campusconnect.invalid",
    roll_number: "DEMO-S-1042",
    semester: 4,
    branch: "CSE",
    role: "student",
    profile_picture: null,
    reputation_score: 12,
    created_at: demoCreatedAt,
    last_login: demoUpdatedAt,
  },
  moderator: {
    id: "22222222-2222-4222-8222-222222222222",
    name: "Noah Moderator",
    email: "noah.moderator@campusconnect.invalid",
    roll_number: null,
    semester: null,
    branch: "Campus staff",
    role: "moderator",
    profile_picture: null,
    reputation_score: 0,
    created_at: demoCreatedAt,
    last_login: demoUpdatedAt,
  },
  admin: {
    id: "33333333-3333-4333-8333-333333333333",
    name: "Avery Administrator",
    email: "avery.admin@campusconnect.invalid",
    roll_number: null,
    semester: null,
    branch: "Campus staff",
    role: "admin",
    profile_picture: null,
    reputation_score: 0,
    created_at: demoCreatedAt,
    last_login: demoUpdatedAt,
  },
};

export const previewResources: (Resource & {
  profile_id: string;
  profile_name: string;
  profile_picture: string | null;
  profile_semester: number | null;
  profile_branch: string | null;
})[] = [
  {
    id: "a1000000-0000-4000-8000-000000000001",
    title: "Data Structures — Study Notes",
    description: "A fictional sample resource for exploring the document viewer.",
    category: "notes",
    subject: "Data Structures",
    semester: 4,
    branch: "CSE",
    file_url: "/sample-documents/campusconnect-preview.pdf",
    file_name: "campusconnect-preview.pdf",
    file_size: 1098,
    file_type: "application/pdf",
    uploaded_by: previewProfiles.student.id,
    downloads: 18,
    views: 42,
    average_rating: 4.5,
    tags: ["trees", "graphs"],
    verified: true,
    created_at: demoCreatedAt,
    updated_at: demoUpdatedAt,
    profile_id: previewProfiles.student.id,
    profile_name: previewProfiles.student.name,
    profile_picture: null,
    profile_semester: previewProfiles.student.semester,
    profile_branch: previewProfiles.student.branch,
  },
  {
    id: "a1000000-0000-4000-8000-000000000002",
    title: "Database Systems — Revision Guide",
    description: "A fictional guide with example filters and resource details.",
    category: "pyq",
    subject: "Database Systems",
    semester: 4,
    branch: "CSE",
    file_url: "/sample-documents/campusconnect-preview.pdf",
    file_name: "campusconnect-preview.pdf",
    file_size: 1098,
    file_type: "application/pdf",
    uploaded_by: "55555555-5555-4555-8555-555555555555",
    downloads: 9,
    views: 27,
    average_rating: 4,
    tags: ["sql", "revision"],
    verified: false,
    created_at: "2026-01-12T10:00:00.000Z",
    updated_at: demoUpdatedAt,
    profile_id: "55555555-5555-4555-8555-555555555555",
    profile_name: "Kai Example",
    profile_picture: null,
    profile_semester: 4,
    profile_branch: "CSE",
  },
];

export const previewRatings: (Omit<Rating, "profiles"> & {
  profiles?: Pick<Profile, "name" | "profile_picture">;
})[] = [
  {
    id: "a2000000-0000-4000-8000-000000000001",
    resource_id: previewResources[0].id,
    user_id: "55555555-5555-4555-8555-555555555555",
    rating: 5,
    comment: "Clear and easy to follow.",
    created_at: demoCreatedAt,
    profiles: { name: "Kai Example", profile_picture: null },
  },
];

export const previewAssignments: Assignment[] = [
  {
    id: "a3000000-0000-4000-8000-000000000001",
    user_id: previewProfiles.student.id,
    title: "Binary Search Tree Lab",
    subject: "Data Structures",
    description: "Implement insertion, lookup, and traversal operations.",
    due_date: "2026-06-30T18:00:00.000Z",
    priority: "high",
    status: "in-progress",
    reminder_sent: false,
    created_at: demoCreatedAt,
    completed_at: null,
  },
  {
    id: "a3000000-0000-4000-8000-000000000002",
    user_id: previewProfiles.student.id,
    title: "Database Normalization Review",
    subject: "Database Systems",
    description: "Summarize normal forms with a small example.",
    due_date: "2026-07-08T18:00:00.000Z",
    priority: "medium",
    status: "pending",
    reminder_sent: false,
    created_at: "2026-01-14T10:00:00.000Z",
    completed_at: null,
  },
  {
    id: "a3000000-0000-4000-8000-000000000003",
    user_id: previewProfiles.student.id,
    title: "Graph Traversal Practice",
    subject: "Algorithms",
    description: "Compare breadth-first and depth-first traversal.",
    due_date: "2026-05-01T18:00:00.000Z",
    priority: "low",
    status: "completed",
    reminder_sent: false,
    created_at: "2026-01-10T10:00:00.000Z",
    completed_at: demoUpdatedAt,
  },
];

export const previewFeedback: (Feedback & {
  profiles?: Profile;
})[] = [
  {
    id: "a4000000-0000-4000-8000-000000000001",
    user_id: previewProfiles.student.id,
    type: "feature",
    subject: "Add a semester filter",
    description: "A semester filter would make resource searches quicker.",
    priority: "medium",
    status: "open",
    resource_id: null,
    screenshot_url: null,
    admin_notes: null,
    created_at: demoCreatedAt,
    updated_at: demoUpdatedAt,
    resolved_at: null,
    profiles: previewProfiles.student,
  },
  {
    id: "a4000000-0000-4000-8000-000000000002",
    user_id: "55555555-5555-4555-8555-555555555555",
    type: "bug",
    subject: "Search filter example",
    description: "A fictional resolved report for the feedback list.",
    priority: "low",
    status: "resolved",
    resource_id: null,
    screenshot_url: null,
    admin_notes: null,
    created_at: "2026-01-11T10:00:00.000Z",
    updated_at: demoUpdatedAt,
    resolved_at: demoUpdatedAt,
    profiles: {
      ...previewProfiles.student,
      id: "55555555-5555-4555-8555-555555555555",
      name: "Kai Example",
    },
  },
];

export const previewLostItems: (LostItem & {
  name: string;
  profile_picture: string | null;
  pending_claim_count: number;
  expires_at: string | null;
})[] = [
  {
    id: "a5000000-0000-4000-8000-000000000001",
    user_id: previewProfiles.student.id,
    title: "Blue water bottle",
    description: "A blue bottle left near the library study area.",
    category: "Bottle",
    location: "Main library",
    item_image_url: previewLostItemImagePaths.bottle,
    status: "lost",
    date_lost: "2026-01-14",
    reward_offered: null,
    created_at: demoCreatedAt,
    updated_at: demoUpdatedAt,
    expires_at: null,
    name: previewProfiles.student.name,
    profile_picture: null,
    pending_claim_count: 1,
  },
  {
    id: "a5000000-0000-4000-8000-000000000002",
    user_id: "55555555-5555-4555-8555-555555555555",
    title: "Found calculator",
    description: "A scientific calculator found in the engineering block.",
    category: "Electronics",
    location: "Engineering block",
    item_image_url: previewLostItemImagePaths.calculator,
    status: "found",
    date_lost: "2026-01-13",
    reward_offered: null,
    created_at: "2026-01-13T10:00:00.000Z",
    updated_at: demoUpdatedAt,
    expires_at: null,
    name: "Kai Example",
    profile_picture: null,
    pending_claim_count: 0,
  },
];

export const previewClaims = [
  {
    id: "a6000000-0000-4000-8000-000000000001",
    item_id: previewLostItems[0].id,
    claimer_id: "44444444-4444-4444-8444-444444444444",
    claim_status: "pending" as const,
    claim_description: "I left a blue bottle with a campus sticker there.",
    claimed_at: demoUpdatedAt,
    resolved_at: null,
    conversation_opened_at: null,
    profiles: { name: "Sam Sample", profile_picture: null },
  },
];

export const previewMessages = [
  {
    id: "a7000000-0000-4000-8000-000000000001",
    item_id: previewLostItems[0].id,
    sender_id: "44444444-4444-4444-8444-444444444444",
    receiver_id: previewProfiles.student.id,
    message_text: "Could you describe the sticker on the bottle?",
    is_read: true,
    sent_at: demoUpdatedAt,
    profiles: { name: "Sam Sample", profile_picture: null },
  },
];

export const previewAdminUsers = [
  {
    id: "44444444-4444-4444-8444-444444444444",
    name: "Sam Sample",
    email: "sam.sample@campusconnect.invalid",
    roll_number: "DEMO-S-2031",
    semester: 3,
    branch: "ECE",
    role: "student" as const,
    is_suspended: false,
  },
  {
    id: "55555555-5555-4555-8555-555555555555",
    name: "Kai Example",
    email: "kai.example@campusconnect.invalid",
    roll_number: "DEMO-S-2084",
    semester: 4,
    branch: "CSE",
    role: "student" as const,
    is_suspended: false,
  },
  {
    id: previewProfiles.moderator.id,
    name: previewProfiles.moderator.name,
    email: previewProfiles.moderator.email,
    roll_number: null,
    semester: null,
    branch: "Campus staff",
    role: "moderator" as const,
    is_suspended: false,
  },
  {
    id: previewProfiles.admin.id,
    name: previewProfiles.admin.name,
    email: previewProfiles.admin.email,
    roll_number: null,
    semester: null,
    branch: "Campus staff",
    role: "admin" as const,
    is_suspended: false,
  },
];

export const previewAuditLogs = [
  {
    id: "a9000000-0000-4000-8000-000000000001",
    event_type: "admin_action",
    severity: "low",
    user_id: previewProfiles.admin.id,
    ip_address: "192.0.2.10",
    message: "Sample access review completed",
    created_at: demoUpdatedAt,
    user_name: previewProfiles.admin.name,
    user_email: previewProfiles.admin.email,
  },
  {
    id: "a9000000-0000-4000-8000-000000000002",
    event_type: "staff_review",
    severity: "medium",
    user_id: previewProfiles.moderator.id,
    ip_address: "192.0.2.20",
    message: "Sample resource queue reviewed",
    created_at: demoCreatedAt,
    user_name: previewProfiles.moderator.name,
    user_email: previewProfiles.moderator.email,
  },
];

export const previewArchive = [
  {
    id: "a8000000-0000-4000-8000-000000000001",
    user_id: "44444444-4444-4444-8444-444444444444",
    title: "Library access card",
    description: "A fictional resolved item shown in the archive.",
    category: "Cards",
    location: "Student center",
    status: "claimed",
    created_at: "2026-01-04T10:00:00.000Z",
    claimed_at: "2026-01-05T10:00:00.000Z",
    archived_at: demoUpdatedAt,
    archive_reason: "Resolved",
    user_name: "Sam Sample",
    user_email: "sam.sample@campusconnect.invalid",
  },
];

export const previewTotals = {
  totalUsers: previewAdminUsers.length,
  totalResources: previewResources.length,
  totalLostItems: previewLostItems.length,
  totalFeedback: previewFeedback.length,
  pendingFeedback: previewFeedback.filter((item) => item.status === "open")
    .length,
  totalAssignments: previewAssignments.length,
};
