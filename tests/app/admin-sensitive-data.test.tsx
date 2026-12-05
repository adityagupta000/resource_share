import {
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { cleanup, render, screen } from "@testing-library/react";
import AdminPage from "@/app/(dashboard)/admin/page";
import {
  ArchivedItems,
  type ArchivedItem,
} from "@/components/admin/archived-items";
import {
  SecurityAuditLog,
  type AuditLogEntry,
} from "@/components/admin/security-audit-log";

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

const sensitive = {
  userId: "00000000-0000-4000-8000-000000000101",
  email: "private-audit@example.test",
  ipAddress: "198.51.100.74",
  message: "private-audit-message",
  metadata: { email: "metadata@example.test" },
  userAgent: "private-audit-user-agent",
};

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

async function renderAdminContent(
  role: "student" | "moderator" | "admin",
  tab: string = "users",
) {
  mockGetUser.mockResolvedValue({
    user: { id: `synthetic-${role}` },
  });
  mockGetDashboardProfile.mockResolvedValue({
    id: `synthetic-${role}`,
    role,
  });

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

describe("admin audit and archive data access", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM security_audit_log sal")) {
        return {
          rows: [
            {
              id: "synthetic-audit-entry",
              event_type: "login_failed",
              severity: "medium",
              created_at: "2026-01-03T00:00:00.000Z",
              user_id: sensitive.userId,
              ip_address: sensitive.ipAddress,
              message: sensitive.message,
              user_email: sensitive.email,
              user_name: "Synthetic Actor",
              metadata: sensitive.metadata,
              user_agent: sensitive.userAgent,
            },
          ],
        };
      }
      if (sql.includes("FROM lost_items_archive lia")) {
        return {
          rows: [
            {
              id: "synthetic-archive-entry",
              user_id: sensitive.userId,
              title: "Synthetic archived item",
              description: "Synthetic archive description",
              category: "found",
              location: "Synthetic location",
              status: "found",
              created_at: "2026-01-01T00:00:00.000Z",
              claimed_at: null,
              archived_at: "2026-01-02T00:00:00.000Z",
              archive_reason: "expired",
              user_name: "Synthetic Poster",
              user_email: sensitive.email,
              metadata: sensitive.metadata,
              user_agent: sensitive.userAgent,
            },
          ],
        };
      }
      return { rows: [] };
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("denies students before querying admin data", async () => {
    await expect(renderAdminContent("student")).rejects.toThrow(
      "PAGE_REDIRECT:/dashboard",
    );
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("limits moderator audit and archive queries and client props", async () => {
    const auditOutput = await renderAdminContent("moderator", "audit-log");
    const auditProps = findComponentProps(
      auditOutput,
      SecurityAuditLog,
    )[0] as {
      logs: AuditLogEntry[];
      showSensitiveDetails: boolean;
    };
    const auditSql = mockQuery.mock.calls
      .map(([sql]) => String(sql))
      .find((sql) => sql.includes("FROM security_audit_log sal"));

    expect(auditSql).toBeDefined();
    expect(auditSql).not.toMatch(/\b(ip_address|message|user_email|metadata|user_agent)\b/i);
    expect(auditProps.showSensitiveDetails).toBe(false);
    expect(auditProps.logs[0]).toMatchObject({
      event_type: "login_failed",
      actor_ref: expect.stringMatching(/^acct-[a-f0-9]{24}$/),
      user_name: "Synthetic Actor",
    });
    expect(auditProps.logs[0]).not.toHaveProperty("user_id");
    expect(auditProps.logs[0]).not.toHaveProperty("ip_address");
    expect(auditProps.logs[0]).not.toHaveProperty("user_email");
    expect(auditProps.logs[0]).not.toHaveProperty("message");
    expect(auditProps.logs[0]).not.toHaveProperty("metadata");
    expect(auditProps.logs[0]).not.toHaveProperty("user_agent");
    const serializedAuditProps = JSON.stringify(auditProps);
    expect(serializedAuditProps).not.toContain(sensitive.userId);
    expect(serializedAuditProps).not.toContain(sensitive.email);
    expect(serializedAuditProps).not.toContain(sensitive.ipAddress);
    expect(serializedAuditProps).not.toContain(sensitive.message);
    expect(serializedAuditProps).not.toContain(sensitive.userAgent);

    render(<SecurityAuditLog {...auditProps} />);
    expect(screen.queryByText(`IP: ${sensitive.ipAddress}`)).not.toBeInTheDocument();
    expect(screen.queryByText(sensitive.message)).not.toBeInTheDocument();
    expect(screen.queryByText(sensitive.email)).not.toBeInTheDocument();
    cleanup();

    const archiveOutput = await renderAdminContent("moderator", "archive");
    const archiveProps = findComponentProps(
      archiveOutput,
      ArchivedItems,
    )[0] as {
      items: ArchivedItem[];
      showSensitiveDetails: boolean;
    };
    const archiveSql = mockQuery.mock.calls
      .map(([sql]) => String(sql))
      .find((sql) => sql.includes("FROM lost_items_archive lia"));

    expect(archiveSql).toBeDefined();
    expect(archiveSql).not.toMatch(/\b(user_email|auth\.users|metadata|user_agent)\b/i);
    expect(archiveProps.showSensitiveDetails).toBe(false);
    expect(archiveProps.items[0]).toMatchObject({
      title: "Synthetic archived item",
      account_ref: expect.stringMatching(/^acct-[a-f0-9]{24}$/),
      user_name: "Synthetic Poster",
    });
    expect(archiveProps.items[0]).not.toHaveProperty("user_id");
    expect(archiveProps.items[0]).not.toHaveProperty("user_email");
    expect(archiveProps.items[0]).not.toHaveProperty("metadata");
    expect(archiveProps.items[0]).not.toHaveProperty("user_agent");

    const serializedArchiveProps = JSON.stringify(archiveProps);
    expect(serializedArchiveProps).not.toContain(sensitive.userId);
    expect(serializedArchiveProps).not.toContain(sensitive.email);
    expect(serializedArchiveProps).not.toContain(sensitive.ipAddress);
    expect(serializedArchiveProps).not.toContain(sensitive.message);
    expect(serializedArchiveProps).not.toContain(sensitive.userAgent);

    render(<ArchivedItems {...archiveProps} />);
    expect(screen.getByText(/Account ref: acct-/)).toBeInTheDocument();
    expect(screen.queryByText(sensitive.email)).not.toBeInTheDocument();
  });

  it("preserves sensitive correlation details for administrators only", async () => {
    const auditOutput = await renderAdminContent("admin", "audit-log");
    const auditProps = findComponentProps(
      auditOutput,
      SecurityAuditLog,
    )[0] as {
      logs: AuditLogEntry[];
      showSensitiveDetails: boolean;
    };
    const archiveOutput = await renderAdminContent("admin", "archive");
    const archiveProps = findComponentProps(
      archiveOutput,
      ArchivedItems,
    )[0] as {
      items: ArchivedItem[];
      showSensitiveDetails: boolean;
    };

    expect(auditProps.showSensitiveDetails).toBe(true);
    expect(auditProps.logs[0]).toMatchObject({
      user_id: sensitive.userId,
      ip_address: sensitive.ipAddress,
      message: sensitive.message,
      user_email: sensitive.email,
    });
    expect(auditProps.logs[0]).not.toHaveProperty("metadata");
    expect(auditProps.logs[0]).not.toHaveProperty("user_agent");
    expect(archiveProps.showSensitiveDetails).toBe(true);
    expect(archiveProps.items[0].user_email).toBe(sensitive.email);
    expect(archiveProps.items[0]).not.toHaveProperty("metadata");
    expect(archiveProps.items[0]).not.toHaveProperty("user_agent");

    render(<SecurityAuditLog {...auditProps} />);
    expect(screen.getByText(`IP: ${sensitive.ipAddress}`)).toBeInTheDocument();
    expect(screen.getByText(sensitive.message)).toBeInTheDocument();
    expect(document.body.textContent).toContain(sensitive.email);
    cleanup();
    render(<ArchivedItems {...archiveProps} />);
    expect(document.body.textContent).toContain(sensitive.email);
  });
});
