import { isValidElement, type ReactElement, type ReactNode } from "react";
import AdminPage from "@/app/(dashboard)/admin/page";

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

describe("AdminPage authorization boundary", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("rejects a student before issuing any admin data query", async () => {
    mockGetUser.mockResolvedValue({ user: { id: "synthetic-student" } });
    mockGetDashboardProfile.mockResolvedValue({
      id: "synthetic-student",
      role: "student",
    });

    const page = AdminPage({
      searchParams: Promise.resolve({ tab: "resources" }),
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

    await expect(renderContent(content.props as {
      searchParams: Promise<{ tab?: string | string[] }>;
    })).rejects.toThrow("PAGE_REDIRECT:/dashboard");
    expect(mockGetDashboardProfile).toHaveBeenCalledWith("synthetic-student");
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("queries only the requested list and the visible summary totals", async () => {
    mockGetUser.mockResolvedValue({ user: { id: "synthetic-admin" } });
    mockGetDashboardProfile.mockResolvedValue({
      id: "synthetic-admin",
      role: "admin",
    });
    mockQuery.mockResolvedValue({ rows: [] });

    const page = AdminPage({
      searchParams: Promise.resolve({ tab: "resources" }),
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

    await renderContent(content.props as {
      searchParams: Promise<{ tab?: string | string[] }>;
    });

    expect(mockQuery).toHaveBeenCalledTimes(2);
    expect(mockQuery.mock.calls[0][0]).toContain("FROM resources r");
    expect(mockQuery.mock.calls[0][0]).not.toContain("FROM feedback f");
    expect(mockQuery.mock.calls[1][0]).toContain("pending_feedback");
  });
});
