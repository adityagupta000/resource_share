// lib/validation.ts
/**
 * Centralized validation schemas using Zod
 * Ensures consistent validation across client and server
 */

import { z } from "zod";

// ============================================
// REUSABLE SCHEMAS
// ============================================

const uuidSchema = z.string().uuid("Invalid ID format");

const emailSchema = z
  .string()
  .email("Invalid email address")
  .toLowerCase()
  .trim();

const semesterSchema = z
  .number()
  .int()
  .min(1, "Semester must be at least 1")
  .max(8, "Semester cannot exceed 8");

const branchSchema = z.enum([
  "CSE",
  "ECE",
  "EEE",
  "ME",
  "CE",
  "IT",
  "AI/ML",
  "Data Science",
]);

const privateFileReferenceSchema = z
  .string()
  .regex(
    /^\/api\/files\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    "Invalid private file reference",
  );

// ============================================
// RESOURCE SCHEMAS
// ============================================

export const createResourceSchema = z.object({
  title: z
    .string()
    .min(3, "Title must be at least 3 characters")
    .max(200, "Title too long"),
  description: z.string().max(1000, "Description too long").optional(),
  category: z.enum(["notes", "pyq", "assignment", "books"]),
  subject: z
    .string()
    .min(2, "Subject must be at least 2 characters")
    .max(100, "Subject name too long"),
  semester: semesterSchema.nullable().optional(),
  branch: branchSchema.nullable().optional(),
  file_url: privateFileReferenceSchema,
  tags: z.array(z.string().max(50)).max(10, "Too many tags").optional(),
});

export const updateResourceSchema = createResourceSchema
  .partial()
  .omit({ file_url: true });

// ============================================
// ASSIGNMENT SCHEMAS
// ============================================

export const createAssignmentSchema = z.object({
  title: z
    .string()
    .min(3, "Title must be at least 3 characters")
    .max(200, "Title too long"),
  subject: z.string().max(100).nullable().optional(),
  description: z.string().max(1000).nullable().optional(),
  due_date: z.string().datetime("Invalid date format"),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
  status: z
    .enum(["pending", "in-progress", "completed"])
    .default("pending")
    .optional(),
});

export const updateAssignmentSchema = z.object({
  title: createAssignmentSchema.shape.title.optional(),
  subject: createAssignmentSchema.shape.subject,
  description: createAssignmentSchema.shape.description,
  due_date: createAssignmentSchema.shape.due_date.optional(),
  priority: z.enum(["low", "medium", "high"]).optional(),
  status: z.enum(["pending", "in-progress", "completed"]).optional(),
});

// ============================================
// FEEDBACK SCHEMAS
// ============================================

export const createFeedbackSchema = z.object({
  type: z.enum(["bug", "feature", "report", "other"]),
  subject: z
    .string()
    .min(5, "Subject must be at least 5 characters")
    .max(200, "Subject too long"),
  description: z
    .string()
    .min(10, "Description must be at least 10 characters")
    .max(2000, "Description too long"),
  priority: z.enum(["low", "medium", "high", "critical"]).default("medium"),
  resource_id: uuidSchema.optional(),
  screenshot_url: z.string().url().optional(),
});

export const updateFeedbackSchema = z.object({
  status: z.enum(["open", "in-progress", "resolved", "closed"]),
  admin_notes: z.string().max(1000).optional(),
});

// ============================================
// LOST ITEM SCHEMAS
// ============================================

export const createLostItemSchema = z.object({
  title: z
    .string()
    .min(3, "Title must be at least 3 characters")
    .max(255, "Title too long"),
  description: z
    .string()
    .min(10, "Description must be at least 10 characters")
    .max(2000, "Description too long"),
  category: z.string().min(1).max(100),
  location: z
    .string()
    .min(3, "Location must be at least 3 characters")
    .max(255, "Location too long"),
  item_image_url: privateFileReferenceSchema.nullable().optional(),
  status: z.enum(["lost", "found", "claimed"]).default("lost"),
  date_lost: z.string().date().nullable().optional(),
  reward_offered: z.string().max(255).nullable().optional(),
});

export const updateLostItemSchema = createLostItemSchema
  .partial()
  .omit({ item_image_url: true });

// ============================================
// CLAIM SCHEMAS
// ============================================

export const createClaimSchema = z.object({
  item_id: uuidSchema,
  claim_description: z
    .string()
    .trim()
    .min(10, "Please provide details to verify ownership")
    .max(1000, "Description too long"),
}).strict();

export const updateClaimSchema = z.object({
  claim_status: z.enum(["pending", "approved", "rejected"]),
});

export const claimDecisionSchema = z.object({
  action: z.enum(["approve", "reject"]),
}).strict();

export const createLostItemMessageSchema = z.object({
  itemId: uuidSchema,
  receiverId: uuidSchema,
  messageText: z
    .string()
    .trim()
    .min(1, "Message cannot be empty")
    .max(2000, "Message must be 2,000 characters or fewer"),
}).strict();

// ============================================
// RATING SCHEMAS
// ============================================

export const createRatingSchema = z.object({
  resource_id: uuidSchema,
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(500).optional(),
});

export const updateRatingSchema = createRatingSchema.omit({
  resource_id: true,
});

// ============================================
// PROFILE SCHEMAS
// ============================================

export const updateProfileSchema = z.object({
  name: z.string().min(2, "Name too short").max(100, "Name too long").optional(),
  roll_number: z.string().max(50).nullable().optional(),
  semester: semesterSchema.nullable().optional(),
  branch: branchSchema.nullable().optional(),
  profile_picture_asset_id: uuidSchema.optional(),
});

const adminActionReasonSchema = z
  .string()
  .trim()
  .min(1, "A reason is required")
  .max(500, "Reason cannot exceed 500 characters");

export const adminUserActionSchema = z.union([
  z
    .object({
      role: z.enum(["student", "moderator", "admin"]),
      reason: adminActionReasonSchema,
    })
    .strict(),
  z
    .object({
      action: z.enum(["suspend", "restore"]),
      reason: adminActionReasonSchema,
    })
    .strict(),
]);

// ============================================
// AUTH SCHEMAS
// ============================================

export const signUpSchema = z
  .object({
    email: emailSchema,
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .regex(/[A-Z]/, "Password must contain uppercase letter")
      .regex(/[0-9]/, "Password must contain a number")
      .regex(/[!@#$%^&*]/, "Password must contain special character"),
    repeatPassword: z.string(),
    name: z.string().min(2).max(100),
    roll_number: z.string().max(50).optional(),
    semester: semesterSchema.optional(),
    branch: branchSchema.optional(),
  })
  .refine((data) => data.password === data.repeatPassword, {
    message: "Passwords do not match",
    path: ["repeatPassword"],
  });

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required"),
});

export const passwordResetSchema = z
  .object({
    password: z
      .string()
      .min(8)
      .regex(/[A-Z]/, "Must contain uppercase")
      .regex(/[0-9]/, "Must contain number")
      .regex(/[!@#$%^&*]/, "Must contain special character"),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

// ============================================
// SEARCH & FILTER SCHEMAS
// ============================================

export const resourceFilterSchema = z.object({
  category: z.enum(["notes", "pyq", "assignment", "books"]).optional(),
  semester: semesterSchema.optional(),
  branch: branchSchema.optional(),
  search: z.string().max(100).optional(),
  page: z.number().int().positive().default(1),
  pageSize: z.number().int().min(10).max(100).default(20),
});

export const assignmentFilterSchema = z.object({
  status: z.enum(["pending", "in-progress", "completed"]).optional(),
  priority: z.enum(["low", "medium", "high"]).optional(),
});

// ============================================
// HELPER FUNCTIONS
// ============================================

/**
 * Validate and parse data against schema
 */
export function validateData<T>(schema: z.ZodSchema<T>, data: unknown): T {
  return schema.parse(data);
}

/**
 * Safe validation that returns result object
 */
export function safeValidate<T>(
  schema: z.ZodSchema<T>,
  data: unknown
): { success: true; data: T } | { success: false; error: string } {
  const result = schema.safeParse(data);

  if (result.success) {
    return { success: true, data: result.data };
  }

  const errorMessage = result.error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join(", ");

  return { success: false, error: errorMessage };
}

/**
 * Usage Example:
 *
 * // In API route
 * const result = safeValidate(createResourceSchema, body)
 * if (!result.success) {
 *   return NextResponse.json({ error: result.error }, { status: 400 })
 * }
 * const validatedData = result.data
 *
 * // In client component
 * try {
 *   const validData = validateData(createAssignmentSchema, formData)
 *   // Submit validData
 * } catch (error) {
 *   if (error instanceof z.ZodError) {
 *     // Show validation errors
 *   }
 * }
 */
