export const ADMIN_TABS = [
  "users",
  "resources",
  "lost-found",
  "feedback",
  "audit-log",
  "archive",
] as const;

export type AdminTab = (typeof ADMIN_TABS)[number];

export function isAdminTab(value: unknown): value is AdminTab {
  return typeof value === "string" && ADMIN_TABS.some((tab) => tab === value);
}
