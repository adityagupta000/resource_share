import {
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import AdminPage from "@/app/(dashboard)/admin/page";
import { UserManagement } from "@/components/admin/user-management";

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
  role: "student" | "moderator" | "admin",
  tab: string | string[] | undefined,
  queryImplementation?: (sql: string) => Promise<{ rows: unknown[] }>,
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
    searchParams: Promise.resolve({ tab }),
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

  it("rejects a student before issuing any admin data query", async () => {
    await expect(renderAdminContent("student", "resources")).rejects.toThrow(
      "PAGE_REDIRECT:/dashboard",
    );
    expect(mockQuery).not.toHaveBeenCalled();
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
      sql.includes("FROM public.profiles") && sql.includes("LIMIT 50")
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
