import { createHash } from "node:crypto";
import type { AdminTab } from "./admin-tabs";

export interface AdminCursor {
  tab: AdminTab;
  direction: "next" | "previous";
  timestamp: string | null;
  id: string;
}

export function accountReference(id: string): string {
  return `acct-${createHash("sha256").update(id).digest("hex").slice(0, 24)}`;
}

export const accountReferenceSql =
  "('acct-' || left(encode(sha256(convert_to(p.id::text, 'UTF8')), 'hex'), 24))";

export function adminPageSize(tab: AdminTab): number {
  return tab === "audit-log" ? 200 : tab === "archive" ? 100 : 50;
}

function validTimestamp(value: unknown): value is string | null {
  if (value === null) return true;
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-](\d{2})(?::?(\d{2}))?)$/.exec(value);
  if (!match) return false;
  const [, year, month, day, hour, minute, second, zoneHour, zoneMinute] = match;
  const y = Number(year);
  const m = Number(month);
  const days = [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return y > 0 && m >= 1 && m <= 12 && Number(day) >= 1 &&
    Number(day) <= days[m - 1] && Number(hour) < 24 &&
    Number(minute) < 60 && Number(second) < 60 &&
    Number(zoneHour ?? 0) <= 14 && Number(zoneMinute ?? 0) < 60;
}

export function encodeAdminCursor(cursor: AdminCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

export function parseAdminCursor(
  value: unknown,
  tab: AdminTab,
  isAdmin: boolean,
): AdminCursor | null {
  if (typeof value !== "string" || value.length > 1024 || !/^[\w-]+$/.test(value)) return null;
  try {
    const cursor = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    const idPattern = tab === "users" && !isAdmin
      ? /^acct-[a-f0-9]{24}$/
      : /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
    if (!cursor || cursor.tab !== tab ||
      !["next", "previous"].includes(cursor.direction) ||
      !validTimestamp(cursor.timestamp) || typeof cursor.id !== "string" ||
      !idPattern.test(cursor.id) || Object.keys(cursor).sort().join() !== "direction,id,tab,timestamp") return null;
    return cursor;
  } catch {
    return null;
  }
}

export function adminSearch(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, 160) : "";
}

const columns: Record<AdminTab, { alias: string; timestamp: string; search: string[] }> = {
  users: { alias: "p", timestamp: "created_at", search: ["p.name", "p.semester::text", "p.branch", "p.role"] },
  resources: { alias: "r", timestamp: "created_at", search: ["r.title", "r.category", "r.subject", "r.semester::text", "p.name"] },
  "lost-found": { alias: "li", timestamp: "created_at", search: ["li.title", "li.description", "li.category", "li.location", "li.status", "p.name"] },
  feedback: { alias: "f", timestamp: "created_at", search: ["f.type", "f.subject", "f.description", "f.priority", "f.status", "p.name"] },
  "audit-log": { alias: "sal", timestamp: "created_at", search: ["sal.event_type", "sal.severity", "p.name"] },
  archive: { alias: "lia", timestamp: "archived_at", search: ["lia.title", "lia.description", "lia.category", "lia.location", "lia.status", "lia.archive_reason", "p.name"] },
};

export function adminSearchPredicate(tab: AdminTab, isAdmin: boolean, search: string) {
  if (!search) return { text: "TRUE", values: [] as string[] };
  const fields = [...columns[tab].search];
  if (tab === "users") fields.push(accountReferenceSql);
  if (tab === "audit-log" && !isAdmin) fields.push(accountReferenceSql.replace("p.id", "sal.user_id"));
  if (tab === "archive") fields.push(accountReferenceSql.replace("p.id", "lia.user_id"));
  if (isAdmin && tab === "users") fields.push("p.email", "p.roll_number");
  if (isAdmin && tab === "audit-log") fields.push("u.email", "sal.ip_address", "sal.message", "sal.user_id::text");
  if (isAdmin && tab === "archive") fields.push("u.email");
  return {
    text: `(${fields.map(field => `${field} ILIKE $1 ESCAPE chr(92)`).join(" OR ")})`,
    values: [`%${search.replace(/[\\%_]/g, "\\$&")}%`],
  };
}

export function adminBoundaryQuery(cursor: AdminCursor, search: string) {
  const filter = adminSearchPredicate("users", false, search);
  const n = filter.values.length;
  return {
    text: `SELECT p.id FROM public.profiles p WHERE (${filter.text})
      AND ${accountReferenceSql} = $${n + 1}
      AND p.created_at IS NOT DISTINCT FROM $${n + 2}::timestamptz LIMIT 2`,
    values: [...filter.values, cursor.id, cursor.timestamp],
  };
}

export function adminListQuery(base: string, tab: AdminTab, isAdmin: boolean, search: string, cursor: AdminCursor | null) {
  const { alias, timestamp } = columns[tab];
  const ts = `${alias}.${timestamp}`;
  const id = `${alias}.id`;
  const filter = adminSearchPredicate(tab, isAdmin, search);
  const values: (string | number | null)[] = [...filter.values];
  let boundary = "TRUE";
  const previous = cursor?.direction === "previous";
  if (cursor) {
    const n = values.length;
    values.push(cursor.id);
    const op = previous ? ">" : "<";
    if (cursor.timestamp === null) {
      boundary = previous
        ? `(${ts} IS NULL AND ${id} > $${n + 1}::uuid)`
        : `((${ts} IS NULL AND ${id} < $${n + 1}::uuid) OR ${ts} IS NOT NULL)`;
    } else {
      values.push(cursor.timestamp);
      boundary = `(${ts}, ${id}) ${op} ($${n + 2}::timestamptz, $${n + 1}::uuid)`;
      if (previous) boundary = `(${ts} IS NULL OR ${boundary})`;
    }
  }
  values.push(adminPageSize(tab) + 1);
  const order = previous ? "ASC NULLS LAST" : "DESC NULLS FIRST";
  const projection = base.replace(/\s+ORDER BY[\s\S]*$/i, "").replace(/\s+FROM\s/i, `, ${ts}::text AS cursor_time FROM `);
  return {
    text: `${projection} WHERE (${filter.text}) AND (${boundary}) ORDER BY ${ts} ${order}, ${id} ${previous ? "ASC" : "DESC"} LIMIT $${values.length}`,
    values,
  };
}

export function getAdminListQuery(tab: AdminTab, isAdmin: boolean): string {
  switch (tab) {
    case "users":
      return isAdmin
        ? `
          SELECT p.id, p.name, p.email, p.roll_number, p.semester, p.branch, p.role,
                 COALESCE(a.suspended_at IS NOT NULL, FALSE) AS is_suspended
          FROM public.profiles AS p
          LEFT JOIN auth.account_access AS a ON a.user_id = p.id
          ORDER BY p.created_at DESC
          LIMIT 50
        `
        : `
          SELECT p.id, p.name, p.semester, p.branch, p.role
          FROM public.profiles p
          ORDER BY created_at DESC
          LIMIT 50
        `;
    case "resources":
      return `
        SELECT r.id, r.title, r.category, r.subject, r.semester, r.verified,
               CASE
                 WHEN r.uploaded_by IS NULL THEN 'Past user'
                 ELSE COALESCE(p.name, 'Anonymous')
               END AS uploader_name
        FROM resources r
        LEFT JOIN profiles p ON p.id = r.uploaded_by
        ORDER BY r.created_at DESC
        LIMIT 50
      `;
    case "lost-found":
      return `
        SELECT li.id, li.title, li.description, li.category, li.location,
               li.status, li.reward_offered,
               p.name AS name
        FROM lost_items li
        LEFT JOIN profiles p ON li.user_id = p.id
        ORDER BY li.created_at DESC
        LIMIT 50
      `;
    case "feedback":
      return `
        SELECT f.id, f.type, f.subject, f.description, f.priority, f.status,
               p.name AS user_name
        FROM feedback f
        LEFT JOIN profiles p ON p.id = f.user_id
        ORDER BY f.created_at DESC
        LIMIT 50
      `;
    case "audit-log":
      return isAdmin
        ? `
          SELECT
            sal.id, sal.event_type, sal.severity, sal.user_id,
            sal.ip_address, sal.message, sal.created_at,
            p.name AS user_name, u.email AS user_email
          FROM security_audit_log sal
          LEFT JOIN auth.users u ON u.id = sal.user_id
          LEFT JOIN profiles p ON p.id = sal.user_id
          ORDER BY sal.created_at DESC
          LIMIT 200
        `
        : `
          SELECT sal.id, sal.event_type, sal.severity, sal.user_id,
                 sal.created_at, p.name AS user_name
          FROM security_audit_log sal
          LEFT JOIN profiles p ON p.id = sal.user_id
          ORDER BY sal.created_at DESC
          LIMIT 200
        `;
    case "archive":
      return isAdmin
        ? `
          SELECT
            lia.id, lia.user_id, lia.title, lia.description, lia.category,
            lia.location, lia.status, lia.created_at, lia.claimed_at,
            lia.archived_at, lia.archive_reason,
            p.name AS user_name, u.email AS user_email
          FROM lost_items_archive lia
          LEFT JOIN auth.users u ON u.id = lia.user_id
          LEFT JOIN profiles p ON p.id = lia.user_id
          ORDER BY lia.archived_at DESC
          LIMIT 100
        `
        : `
          SELECT lia.id, lia.user_id, lia.title, lia.description, lia.category,
                 lia.location, lia.status, lia.created_at, lia.claimed_at,
                 lia.archived_at, lia.archive_reason,
                 p.name AS user_name
          FROM lost_items_archive lia
          LEFT JOIN profiles p ON p.id = lia.user_id
          ORDER BY lia.archived_at DESC
          LIMIT 100
        `;
  }
}
