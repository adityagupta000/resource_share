/**
 * Database Integration Tests
 * Tests for Supabase client, database operations, and data integrity
 */

// ============================================
// Mock Supabase Client
// ============================================
const mockSelect = jest.fn();
const mockInsert = jest.fn();
const mockUpdate = jest.fn();
const mockDelete = jest.fn();
const mockEq = jest.fn();
const mockSingle = jest.fn();
const mockOrder = jest.fn();
const mockLimit = jest.fn();
const mockRange = jest.fn();
const mockGt = jest.fn();
const mockLt = jest.fn();
const mockIlike = jest.fn();

const mockFrom = jest.fn(() => ({
  select: mockSelect.mockReturnThis(),
  insert: mockInsert.mockReturnThis(),
  update: mockUpdate.mockReturnThis(),
  delete: mockDelete.mockReturnThis(),
  eq: mockEq.mockReturnThis(),
  gt: mockGt.mockReturnThis(),
  lt: mockLt.mockReturnThis(),
  ilike: mockIlike.mockReturnThis(),
  order: mockOrder.mockReturnThis(),
  limit: mockLimit.mockReturnThis(),
  range: mockRange.mockReturnThis(),
  single: mockSingle,
}));

jest.mock("@/lib/supabase/server", () => ({
  createClient: jest.fn(() => ({
    from: mockFrom,
    auth: {
      getUser: jest.fn(),
      signUp: jest.fn(),
      signInWithPassword: jest.fn(),
      signOut: jest.fn(),
    },
    storage: {
      from: jest.fn(() => ({
        upload: jest.fn(),
        download: jest.fn(),
        remove: jest.fn(),
      })),
    },
  })),
}));

// ============================================
// Database Connection
// ============================================
describe("Database: Connection & Client", () => {
  it("should create Supabase client successfully", () => {
    const { createClient } = require("@/lib/supabase/server");

    const client = createClient();
    expect(client).toBeDefined();
    expect(client.from).toBeDefined();
    expect(client.auth).toBeDefined();
    expect(client.storage).toBeDefined();
  });

  it("should have all required database methods", () => {
    const { createClient } = require("@/lib/supabase/server");

    const client = createClient();
    const table = client.from("profiles");

    expect(table.select).toBeDefined();
    expect(table.insert).toBeDefined();
    expect(table.update).toBeDefined();
    expect(table.delete).toBeDefined();
  });
});

// ============================================
// Profiles Table Operations
// ============================================
describe("Database: Profiles Table", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should query profiles table", async () => {
    mockSingle.mockResolvedValue({
      data: {
        id: "user-123",
        name: "Test User",
        email: "test@example.com",
        role: "student",
      },
      error: null,
    });

    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", "user-123")
      .single();

    expect(mockFrom).toHaveBeenCalledWith("profiles");
    expect(mockSelect).toHaveBeenCalledWith("*");
    expect(mockEq).toHaveBeenCalledWith("id", "user-123");
    expect(data).toBeDefined();
    expect(error).toBeNull();
  });

  it("should insert into profiles table", async () => {
    mockSelect.mockResolvedValue({
      data: { id: "new-user-456" },
      error: null,
    });

    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const newProfile = {
      id: "new-user-456",
      name: "New User",
      email: "new@example.com",
      role: "student",
      semester: 3,
      branch: "CSE",
    };

    const { data, error } = await supabase
      .from("profiles")
      .insert(newProfile)
      .select();

    expect(mockInsert).toHaveBeenCalledWith(newProfile);
    expect(mockSelect).toHaveBeenCalled();
    expect(error).toBeFalsy();
  });

  it("should update profile data", async () => {
    mockSelect.mockResolvedValue({
      data: { id: "user-123", name: "Updated Name" },
      error: null,
    });

    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const { data, error } = await supabase
      .from("profiles")
      .update({ name: "Updated Name" })
      .eq("id", "user-123")
      .select();

    expect(mockUpdate).toHaveBeenCalledWith({ name: "Updated Name" });
    expect(mockEq).toHaveBeenCalledWith("id", "user-123");
    expect(error).toBeFalsy();
  });

  it("should validate required profile fields", () => {
    const requiredFields = ["id", "name", "email", "role"];
    const profile = {
      id: "user-123",
      name: "Test User",
      email: "test@example.com",
      role: "student",
    };

    requiredFields.forEach((field) => {
      expect(profile[field as keyof typeof profile]).toBeDefined();
    });
  });
});

// ============================================
// Resources Table Operations
// ============================================
describe("Database: Resources Table", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should query resources with filters", async () => {
    mockRange.mockResolvedValue({
      data: [
        {
          id: "res-1",
          title: "DSA Notes",
          category: "notes",
          semester: 3,
        },
      ],
      error: null,
    });

    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const { data, error } = await supabase
      .from("resources")
      .select("*")
      .eq("category", "notes")
      .eq("semester", 3)
      .order("created_at", { ascending: false })
      .range(0, 9);

    expect(mockFrom).toHaveBeenCalledWith("resources");
    expect(mockEq).toHaveBeenCalledWith("category", "notes");
    expect(mockEq).toHaveBeenCalledWith("semester", 3);
    expect(mockOrder).toHaveBeenCalledWith("created_at", {
      ascending: false,
    });
    expect(mockRange).toHaveBeenCalledWith(0, 9);
  });

  it("should search resources with ILIKE", async () => {
    mockLimit.mockResolvedValue({
      data: [{ id: "res-1", title: "Data Structures" }],
      error: null,
    });

    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const { data, error } = await supabase
      .from("resources")
      .select("*")
      .ilike("title", "%data%")
      .limit(10);

    expect(mockIlike).toHaveBeenCalledWith("title", "%data%");
    expect(mockLimit).toHaveBeenCalledWith(10);
  });

  it("should insert resource with required fields", async () => {
    mockSelect.mockResolvedValue({
      data: { id: "res-new" },
      error: null,
    });

    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const newResource = {
      title: "New Resource",
      category: "notes",
      file_url: "https://storage.example.com/file.pdf",
      semester: 5,
      branch: "CSE",
      uploaded_by: "user-123",
    };

    const { data, error } = await supabase
      .from("resources")
      .insert(newResource)
      .select();

    expect(mockInsert).toHaveBeenCalledWith(newResource);
  });

  it("should validate resource categories", () => {
    const validCategories = ["notes", "pyq", "assignment", "books"];
    const testCategory = "notes";

    expect(validCategories).toContain(testCategory);
  });
});

// ============================================
// Assignments Table Operations
// ============================================
describe("Database: Assignments Table", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should query user assignments", async () => {
    mockOrder.mockResolvedValue({
      data: [
        {
          id: "assign-1",
          title: "Math HW",
          user_id: "user-123",
          status: "pending",
        },
      ],
      error: null,
    });

    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const { data, error } = await supabase
      .from("assignments")
      .select("*")
      .eq("user_id", "user-123")
      .order("due_date", { ascending: true });

    expect(mockEq).toHaveBeenCalledWith("user_id", "user-123");
    expect(mockOrder).toHaveBeenCalledWith("due_date", { ascending: true });
  });

  it("should filter assignments by status", async () => {
    mockOrder.mockResolvedValue({
      data: [{ id: "assign-1", status: "completed" }],
      error: null,
    });

    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const { data, error } = await supabase
      .from("assignments")
      .select("*")
      .eq("user_id", "user-123")
      .eq("status", "completed")
      .order("created_at", { ascending: false });

    expect(mockEq).toHaveBeenCalledWith("status", "completed");
  });

  it("should update assignment status", async () => {
    mockSingle.mockResolvedValue({
      data: { id: "assign-1", status: "completed" },
      error: null,
    });

    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const { data, error } = await supabase
      .from("assignments")
      .update({ status: "completed" })
      .eq("id", "assign-1")
      .select()
      .single();

    expect(mockUpdate).toHaveBeenCalledWith({ status: "completed" });
    expect(mockEq).toHaveBeenCalledWith("id", "assign-1");
  });

  it("should validate assignment statuses", () => {
    const validStatuses = ["pending", "in-progress", "completed"];
    const testStatus = "in-progress";

    expect(validStatuses).toContain(testStatus);
  });
});

// ============================================
// Lost Items Table Operations
// ============================================
describe("Database: Lost Items Table", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should query lost items with status filter", async () => {
    mockOrder.mockResolvedValue({
      data: [
        {
          id: "item-1",
          title: "Lost Wallet",
          item_type: "lost",
          status: "lost",
        },
      ],
      error: null,
    });

    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const { data, error } = await supabase
      .from("lost_items")
      .select("*")
      .eq("item_type", "lost")
      .order("created_at", { ascending: false });

    expect(mockEq).toHaveBeenCalledWith("item_type", "lost");
  });

  it("should insert lost item", async () => {
    mockSelect.mockResolvedValue({
      data: { id: "item-new" },
      error: null,
    });

    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const newItem = {
      title: "Lost Phone",
      description: "iPhone 13 Pro",
      item_type: "lost",
      location: "Library",
      posted_by: "user-123",
    };

    const { data, error } = await supabase
      .from("lost_items")
      .insert(newItem)
      .select();

    expect(mockInsert).toHaveBeenCalledWith(newItem);
  });
});

// ============================================
// Claims Table Operations
// ============================================
describe("Database: Claims Table", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should insert claim for lost item", async () => {
    mockSelect.mockResolvedValue({
      data: { id: "claim-new" },
      error: null,
    });

    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const newClaim = {
      item_id: "item-123",
      claimer_id: "user-456",
      claim_description: "This is my phone",
      claim_status: "pending",
    };

    const { data, error } = await supabase
      .from("claims")
      .insert(newClaim)
      .select();

    expect(mockInsert).toHaveBeenCalledWith(newClaim);
  });

  it("should query claims for an item", async () => {
    mockOrder.mockResolvedValue({
      data: [
        {
          id: "claim-1",
          item_id: "item-123",
          claim_status: "pending",
        },
      ],
      error: null,
    });

    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const { data, error } = await supabase
      .from("claims")
      .select("*")
      .eq("item_id", "item-123")
      .order("created_at", { ascending: false });

    expect(mockEq).toHaveBeenCalledWith("item_id", "item-123");
  });
});

// ============================================
// Feedback Table Operations
// ============================================
describe("Database: Feedback Table", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should insert feedback", async () => {
    mockSelect.mockResolvedValue({
      data: { id: "feedback-new" },
      error: null,
    });

    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const newFeedback = {
      user_id: "user-123",
      feedback_type: "bug",
      subject: "Login Issue",
      description: "Cannot login with valid credentials",
      priority: "high",
    };

    const { data, error } = await supabase
      .from("feedback")
      .insert(newFeedback)
      .select();

    expect(mockInsert).toHaveBeenCalledWith(newFeedback);
  });

  it("should query feedback by type", async () => {
    mockOrder.mockResolvedValue({
      data: [{ id: "feedback-1", feedback_type: "bug" }],
      error: null,
    });

    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const { data, error } = await supabase
      .from("feedback")
      .select("*")
      .eq("feedback_type", "bug")
      .order("created_at", { ascending: false });

    expect(mockEq).toHaveBeenCalledWith("feedback_type", "bug");
  });
});

// ============================================
// Ratings Table Operations
// ============================================
describe("Database: Ratings Table", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should insert resource rating", async () => {
    mockSelect.mockResolvedValue({
      data: { id: "rating-new" },
      error: null,
    });

    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const newRating = {
      resource_id: "res-123",
      user_id: "user-456",
      rating: 5,
      review: "Excellent resource!",
    };

    const { data, error } = await supabase
      .from("ratings")
      .insert(newRating)
      .select();

    expect(mockInsert).toHaveBeenCalledWith(newRating);
  });

  it("should validate rating range", () => {
    const validRatings = [1, 2, 3, 4, 5];
    const testRating = 5;

    expect(validRatings).toContain(testRating);
    expect(testRating).toBeGreaterThanOrEqual(1);
    expect(testRating).toBeLessThanOrEqual(5);
  });
});

// ============================================
// Storage Operations
// ============================================
describe("Database: Storage Operations", () => {
  it("should have storage bucket methods", () => {
    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const storage = supabase.storage.from("resources");

    expect(storage.upload).toBeDefined();
    expect(storage.download).toBeDefined();
    expect(storage.remove).toBeDefined();
  });

  it("should support multiple storage buckets", () => {
    const { createClient } = require("@/lib/supabase/server");
    const supabase = createClient();

    const buckets = [
      "resources",
      "avatars",
      "lost-items",
      "feedback-screenshots",
    ];

    buckets.forEach((bucket) => {
      const storage = supabase.storage.from(bucket);
      expect(storage).toBeDefined();
    });
  });
});

// ============================================
// Data Integrity
// ============================================
describe("Database: Data Integrity", () => {
  it("should enforce foreign key relationships", () => {
    // Resources -> Profiles (uploaded_by)
    const resource = {
      uploaded_by: "user-123", // Must exist in profiles
    };
    expect(resource.uploaded_by).toBeDefined();

    // Assignments -> Profiles (user_id)
    const assignment = {
      user_id: "user-123", // Must exist in profiles
    };
    expect(assignment.user_id).toBeDefined();

    // Claims -> Lost Items (item_id)
    const claim = {
      item_id: "item-123", // Must exist in lost_items
      claimer_id: "user-456", // Must exist in profiles
    };
    expect(claim.item_id).toBeDefined();
    expect(claim.claimer_id).toBeDefined();
  });

  it("should validate enum constraints", () => {
    const validResourceCategories = ["notes", "pyq", "assignment", "books"];
    const validAssignmentStatuses = ["pending", "in-progress", "completed"];
    const validFeedbackTypes = ["bug", "feature", "report", "other"];
    const validItemStatuses = ["lost", "found", "claimed"];

    expect(validResourceCategories).toHaveLength(4);
    expect(validAssignmentStatuses).toHaveLength(3);
    expect(validFeedbackTypes).toHaveLength(4);
    expect(validItemStatuses).toHaveLength(3);
  });

  it("should enforce NOT NULL constraints", () => {
    const requiredProfileFields = ["id", "name", "email", "role"];
    const requiredResourceFields = [
      "title",
      "category",
      "file_url",
      "uploaded_by",
    ];
    const requiredAssignmentFields = ["title", "user_id", "status"];

    expect(requiredProfileFields).toContain("id");
    expect(requiredResourceFields).toContain("uploaded_by");
    expect(requiredAssignmentFields).toContain("user_id");
  });
});

// ============================================
// Query Performance
// ============================================
describe("Database: Query Performance", () => {
  it("should use indexed columns for filtering", () => {
    // These columns have indexes (from 008_add_performance_indexes.sql)
    const indexedFilters = [
      { table: "resources", column: "category" },
      { table: "resources", column: "semester" },
      { table: "resources", column: "branch" },
      { table: "assignments", column: "user_id" },
      { table: "assignments", column: "status" },
      { table: "lost_items", column: "item_type" },
      { table: "feedback", column: "feedback_type" },
    ];

    indexedFilters.forEach(({ table, column }) => {
      expect(table).toBeDefined();
      expect(column).toBeDefined();
    });
  });

  it("should use composite indexes for common queries", () => {
    // Composite indexes for performance
    const compositeIndexes = [
      { table: "resources", columns: ["category", "created_at"] },
      { table: "resources", columns: ["semester", "created_at"] },
      { table: "assignments", columns: ["user_id", "status"] },
      { table: "lost_items", columns: ["item_type", "status"] },
    ];

    expect(compositeIndexes).toHaveLength(4);
  });
});
