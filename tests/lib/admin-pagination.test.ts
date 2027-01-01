/** @jest-environment node */
import {
  accountReference, adminBoundaryQuery, adminListQuery, adminPageSize,
  adminSearch, encodeAdminCursor, getAdminListQuery, parseAdminCursor,
  type AdminCursor,
} from "@/lib/admin-pagination";
import { ADMIN_TABS } from "@/lib/admin-tabs";

const id = "00000000-0000-4000-8000-000000000101";
const cursor: AdminCursor = { tab: "users", direction: "next", timestamp: "2026-01-02 03:04:05.123456+00", id };

describe("admin pagination boundaries", () => {
  it("preserves null and microsecond timestamp cursors independently of missing input", () => {
    expect(parseAdminCursor(undefined, "users", true)).toBeNull();
    expect(parseAdminCursor(encodeAdminCursor(cursor), "users", true)).toEqual(cursor);
    expect(parseAdminCursor(encodeAdminCursor({ ...cursor, timestamp: null }), "users", true)).toEqual({ ...cursor, timestamp: null });
  });

  it.each(["2026-02-30 00:00:00+00", "2026-13-01 00:00:00+00", "2026-01-01 25:00:00+00", "garbage"])("rejects invalid timestamp %s", timestamp => {
    expect(parseAdminCursor(encodeAdminCursor({ ...cursor, timestamp }), "users", true)).toBeNull();
  });

  it("validates role-specific identifiers, tab, direction, shape and bounded input", () => {
    const reference = { ...cursor, id: accountReference(id) };
    expect(parseAdminCursor(encodeAdminCursor(reference), "users", false)).toEqual(reference);
    expect(parseAdminCursor(encodeAdminCursor(cursor), "users", false)).toBeNull();
    expect(parseAdminCursor(encodeAdminCursor(reference), "users", true)).toBeNull();
    expect(parseAdminCursor(encodeAdminCursor(cursor), "resources", true)).toBeNull();
    for (const value of ["!", "a".repeat(1025), encodeAdminCursor({ ...cursor, id: "no" }), Buffer.from(JSON.stringify({ ...cursor, direction: "back" })).toString("base64url")]) {
      expect(parseAdminCursor(value, "users", true)).toBeNull();
    }
  });

  it.each(ADMIN_TABS)("bounds %s and binds literal searches and both cursor values", tab => {
    const result = adminListQuery(getAdminListQuery(tab, true), tab, true, "%_\\", { ...cursor, tab });
    expect(result.values[0]).toBe("%\\%\\_\\\\%");
    expect(result.values).toContain(cursor.timestamp);
    expect(result.values).toContain(id);
    expect(result.values.at(-1)).toBe(adminPageSize(tab) + 1);
    expect(result.text).toContain("DESC NULLS FIRST");
    expect(result.text).not.toContain(id);
    expect(result.text).not.toContain(cursor.timestamp);
  });

  it("groups null forward and reverse partitions with search", () => {
    const base = getAdminListQuery("users", false);
    const next = adminListQuery(base, "users", false, "sample", { ...cursor, timestamp: null });
    expect(next.text).toContain("((p.created_at IS NULL AND p.id < $2::uuid) OR p.created_at IS NOT NULL)");
    const previous = adminListQuery(base, "users", false, "sample", { ...cursor, direction: "previous" });
    expect(previous.text).toContain("p.created_at IS NULL OR (p.created_at, p.id) >");
    expect(previous.text).toContain("ASC NULLS LAST, p.id ASC");
    const nullPrevious = adminListQuery(base, "users", false, "", { ...cursor, direction: "previous", timestamp: null });
    expect(nullPrevious.text).toContain("p.created_at IS NULL AND p.id >");
  });

  it("resolves at most two authorized reference boundaries with exact nullable timestamp", () => {
    const reference = accountReference(id);
    const result = adminBoundaryQuery({ ...cursor, id: reference, timestamp: null }, "visible");
    expect(result.values).toEqual(["%visible%", reference, null]);
    expect(result.text).toContain("IS NOT DISTINCT FROM $3::timestamptz LIMIT 2");
    expect(result.text).not.toMatch(/p\.email|p\.roll_number/);
    expect(JSON.stringify({ ...cursor, id: reference })).not.toContain(id);
  });

  it("limits search and excludes hidden fields from moderator filtering", () => {
    expect(adminSearch(" a ")).toBe("a");
    expect(adminSearch(["a"])).toBe("");
    expect(adminSearch("x".repeat(1000))).toHaveLength(160);
    for (const tab of ["users", "audit-log", "archive"] as const) {
      const result = adminListQuery(getAdminListQuery(tab, false), tab, false, "private", null);
      expect(result.text).not.toMatch(/u\.email|p\.email|p\.roll_number|sal\.ip_address|sal\.message/);
    }
  });

  it("preserves searchable actor and archive references without exposing moderator UUID search", () => {
    const audit = adminListQuery(getAdminListQuery("audit-log", false), "audit-log", false, accountReference(id), null);
    expect(audit.text).toContain("convert_to(sal.user_id::text, 'UTF8')");
    expect(audit.text).not.toContain("OR sal.user_id::text ILIKE");
    const adminAudit = adminListQuery(getAdminListQuery("audit-log", true), "audit-log", true, id, null);
    expect(adminAudit.text).toContain("sal.user_id::text ILIKE");
    for (const isAdmin of [true, false]) {
      const archive = adminListQuery(getAdminListQuery("archive", isAdmin), "archive", isAdmin, accountReference(id), null);
      expect(archive.text).toContain("convert_to(lia.user_id::text, 'UTF8')");
    }
  });
});
