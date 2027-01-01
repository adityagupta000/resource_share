import {
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import AdminPage from "@/app/(dashboard)/admin/page";
import { UserManagement } from "@/components/admin/user-management";
import { AdminListPagination } from "@/components/admin/admin-list-pagination";
import { accountReference, encodeAdminCursor } from "@/lib/admin-pagination";
import { renderToStaticMarkup } from "react-dom/server";

const mockQuery = jest.fn();
const mockGetUser = jest.fn();
const mockGetDashboardProfile = jest.fn();

jest.mock("@/lib/database/client", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

jest.mock("@/lib/auth/server", () => ({
  getUser: (...args: unknown[]) => mockGetUser(...args),
  getDashboardProfile: (...args: unknown[]) =>
    mockGetDashboardProfile(...args),
}));

jest.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

jest.mock("next/navigation", () => ({
  redirect: (destination: string): never => {
    throw new Error(`PAGE_REDIRECT:${destination}`);
  },
}));

async function renderAdminContent(
  role: "student" | "faculty" | "moderator" | "admin",
  tab: string | string[] | undefined,
  queryImplementation?: (sql: string) => Promise<{ rows: unknown[] }>,
  params: { cursor?: string; q?: string } = {},
) {
  mockGetUser.mockResolvedValue({ user: { id: `synthetic-${role}` } });
  mockGetDashboardProfile.mockResolvedValue({
    id: `synthetic-${role}`,
    role,
  });
  if (queryImplementation) {
    mockQuery.mockImplementation(queryImplementation);
  } else {
    mockQuery.mockResolvedValue({ rows: [] });
  }

  const page = AdminPage({
    searchParams: Promise.resolve({ tab, ...params }),
  });
  if (!isValidElement(page)) {
    throw new Error("Expected an admin page suspense boundary.");
  }
  const content = (page.props as { children?: ReactNode }).children;
  if (!isValidElement(content)) {
    throw new Error("Expected the admin page content component.");
  }

  const renderContent = content.type as (props: {
    searchParams: Promise<{ tab?: string | string[] }>;
  }) => Promise<ReactElement>;
  return renderContent(content.props as {
    searchParams: Promise<{ tab?: string | string[] }>;
  });
}

function findComponentProps(
  node: ReactNode,
  component: ReactElement["type"],
): Record<string, unknown>[] {
  if (Array.isArray(node)) {
    return node.flatMap((child) => findComponentProps(child, component));
  }
  if (!isValidElement(node)) {
    return [];
  }

  const found =
    node.type === component
      ? [node.props as Record<string, unknown>]
      : [];
  const children = (node.props as { children?: ReactNode }).children;
  return found.concat(findComponentProps(children, component));
}

describe("AdminPage data loading", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each(["student", "faculty"] as const)("rejects a %s before issuing any admin data query", async role => {
    await expect(renderAdminContent(role, "resources")).rejects.toThrow(
      "PAGE_REDIRECT:/dashboard",
    );
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it.each(["next", "previous"] as const)("keeps nullable moderator %s links and page metadata redacted", async direction => {
    const rows = Array.from({ length: 51 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
      name: `Visible ${i}`, role: "student", cursor_time: null,
    }));
    const cursor = encodeAdminCursor({ tab: "users", direction, timestamp: null, id: accountReference(rows[0].id) });
    const output = await renderAdminContent("moderator", "users", async sql => ({
      rows: sql.includes("LIMIT 2") ? [{ id: rows[0].id }] : sql.includes("LIMIT $") ? rows : [],
    }), { cursor });
    const pagination = findComponentProps(output, AdminListPagination)[0];
    const markup = renderToStaticMarkup(AdminListPagination(pagination as Parameters<typeof AdminListPagination>[0]));
    for (const name of ["next", "previous"]) {
      const decoded = JSON.parse(Buffer.from(pagination[name] as string, "base64url").toString());
      expect(decoded.timestamp).toBeNull();
      expect(decoded.id).toMatch(/^acct-[a-f0-9]{24}$/);
      for (const row of rows) expect(JSON.stringify(decoded)).not.toContain(row.id);
    }
    for (const row of rows) {
      expect(markup).not.toContain(row.id);
      expect(JSON.stringify(findComponentProps(output, UserManagement))).not.toContain(row.id);
    }
  });

  it("keeps UUIDs out of decoded moderator navigation and serialized props", async () => {
    const rows = Array.from({ length: 51 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
      name: `Visible ${i}`, role: "student", semester: 1, branch: "CSE",
      email: "hidden@example.test", cursor_time: i < 20 ? null : "2026-01-01 00:00:00.123456+00",
    }));
    const output = await renderAdminContent("moderator", "users", async sql => ({ rows: sql.includes("LIMIT $") ? rows : [] }));
    const pagination = findComponentProps(output, AdminListPagination)[0];
    const decoded = JSON.parse(Buffer.from(pagination.next as string, "base64url").toString());
    expect(decoded).toEqual({ tab: "users", direction: "next", timestamp: rows[49].cursor_time, id: accountReference(rows[49].id) });
    for (const props of [...findComponentProps(output, UserManagement), pagination]) {
      const serialized = JSON.stringify(props);
      for (const row of rows) expect(serialized).not.toContain(row.id);
      expect(serialized).not.toContain("hidden@example.test");
    }
  });

  it.each([{ resolved: [] }, { resolved: [{ id: "first" }, { id: "second" }] }])("restarts stale or ambiguous moderator boundaries without exposing lookup details", async ({ resolved }) => {
    const cursor = encodeAdminCursor({ tab: "users", direction: "next", timestamp: null, id: accountReference("00000000-0000-4000-8000-000000000001") });
    await renderAdminContent("moderator", "users", async sql => ({ rows: sql.includes("LIMIT 2") ? resolved : [] }), { cursor, q: "visible" });
    expect(mockQuery.mock.calls).toHaveLength(3);
    expect(mockQuery.mock.calls[0][0]).toContain("IS NOT DISTINCT FROM");
    expect(mockQuery.mock.calls[1][0]).toContain("AND (TRUE)");
    expect(mockQuery.mock.calls[1][1]).toEqual(["%visible%", 51]);
  });

  it("rejects a UUID cursor in moderator directory and preserves admin UUID navigation", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const cursor = encodeAdminCursor({ tab: "users", direction: "next", timestamp: null, id });
    await renderAdminContent("moderator", "users", undefined, { cursor });
    expect(mockQuery.mock.calls[0][1]).toEqual([51]);
    jest.clearAllMocks();
    await renderAdminContent("admin", "users", undefined, { cursor });
    expect(mockQuery.mock.calls[0][1]).toEqual([id, 51]);
  });

  it("queries only the requested list and the visible summary totals", async () => {
    await renderAdminContent("admin", "resources");

    expect(mockQuery).toHaveBeenCalledTimes(2);
    expect(mockQuery.mock.calls[0][0]).toContain("FROM resources r");
    expect(mockQuery.mock.calls[0][0]).not.toContain("FROM feedback f");
    expect(mockQuery.mock.calls[1][0]).toContain("pending_feedback");
  });

  it("defaults invalid or repeated tab values to the user directory", async () => {
    await renderAdminContent("moderator", ["resources", "audit-log"]);

    expect(mockQuery).toHaveBeenCalledTimes(2);
    expect(mockQuery.mock.calls[0][0]).toContain("FROM public.profiles");
    expect(mockQuery.mock.calls[0][0]).not.toContain("FROM resources r");
  });

  it("sends moderators only pseudonymous user fields to the client", async () => {
    const privateId = "00000000-0000-4000-8000-000000000101";
    const privateEmail = "private-user@example.test";
    const output = await renderAdminContent("moderator", "users", async (sql) =>
      sql.includes("FROM public.profiles") && sql.includes("LIMIT $")
        ? {
            rows: [
              {
                id: privateId,
                name: "Synthetic User",
                email: privateEmail,
                roll_number: "PRIVATE-ROLL",
                semester: 2,
                branch: "CSE",
                role: "student",
                is_suspended: false,
              },
            ],
          }
        : { rows: [] },
    );
    const userProps = findComponentProps(output, UserManagement)[0] as {
      users: Array<Record<string, unknown>>;
      canSearchEmail: boolean;
    };

    expect(userProps.canSearchEmail).toBe(false);
    expect(userProps.users[0]).toEqual({
      name: "Synthetic User",
      semester: 2,
      branch: "CSE",
      role: "student",
      account_ref: expect.stringMatching(/^acct-[a-f0-9]{24}$/),
    });
    const serializedProps = JSON.stringify(userProps);
    expect(serializedProps).not.toContain(privateId);
    expect(serializedProps).not.toContain(privateEmail);
    expect(serializedProps).not.toContain("PRIVATE-ROLL");
  });
});
