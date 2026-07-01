/**
 * Assignments API - CRUD operations for user assignments
 */
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/middleware";
import { query } from "@/lib/database/client";
import { z } from "zod";

const assignmentSchema = z.object({
  title: z.string().min(1),
  subject: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  due_date: z.string().datetime(),
  priority: z.enum(["low", "medium", "high"]),
  status: z.enum(["pending", "in-progress", "completed"]).default("pending"),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const body = await request.json();
    const data = assignmentSchema.parse(body);

    const result = await query(
      `INSERT INTO assignments (user_id, title, subject, description, due_date, priority, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
       RETURNING *`,
      [user.id, data.title, data.subject, data.description, data.due_date, data.priority, data.status]
    );

    return NextResponse.json({ assignment: result.rows[0] }, { status: 201 });
  } catch (error) {
    console.error("[Assignments] Error:", error);
    return NextResponse.json({ error: "Failed to create assignment" }, { status: 500 });
  }
}
