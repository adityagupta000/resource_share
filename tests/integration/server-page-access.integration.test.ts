/** @jest-environment node */

import { randomUUID } from "crypto";
import { NextRequest } from "next/server";
import { Children, createElement, isValidElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AdminPage from "@/app/(dashboard)/admin/page";
import FeedbackPage from "@/app/(dashboard)/feedback/page";
import { PUT as updateUserRole } from "@/app/api/admin/users/[id]/route";
import {
  ArchivedItems,
  type ArchivedItem,
} from "@/components/admin/archived-items";
import { AdminStats } from "@/components/admin/admin-stats";
import { FeedbackManagement } from "@/components/admin/feedback-management";
import { LostFoundManagement } from "@/components/admin/lost-found-management";
import { ResourceManagement } from "@/components/admin/resource-management";
import {
  SecurityAuditLog,
  type AuditLogEntry,
} from "@/components/admin/security-audit-log";
import {
  UserManagement,
  type AdminUser,
} from "@/components/admin/user-management";
import { FeedbackList } from "@/components/feedback/feedback-list";
import {
  digestAuthToken,
  getUserFromToken,
  hashPassword,
  signIn,
} from "@/lib/auth/self-hosted";
import { closePool } from "@/lib/database/client";
import {
  createOwnerPool,
  createUsers,
  deleteUsers,
  type Phase08User,
} from "../e2e/phase08-fixture";

let mockSessionToken: string | null = null;
const resourceId = randomUUID();
const lostItemId = randomUUID();
const archivedItemId = randomUUID();
const profilePrivateSentinel = "PROFILE_PRIVATE_FIELD_SENTINEL";
const profileRollSentinel = "PROFILE_ROLL_NUMBER_SENTINEL";
const auditIp = "198.51.100.77";
const auditMetadataSentinel = "AUDIT_METADATA_PRIVATE_SENTINEL";
const auditUserAgentSentinel = "AUDIT_USER_AGENT_PRIVATE_SENTINEL";

jest.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) =>
      name === (process.env.SESSION_COOKIE_NAME || "campusconnect_session") &&
      mockSessionToken
        ? { value: mockSessionToken }
        : undefined,
  }),
}));

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn() }),
  redirect: (destination: string): never => {
    throw new Error(`PAGE_REDIRECT:${destination}`);
  },
}));

const enabled = process.env.ACCESS_MATRIX_INTEGRATION_DB === "true";
const describeIfEnabled = enabled ? describe : describe.skip;

function getSuspenseContent(page: ReactNode): ReactElement {
  if (!isValidElement(page)) {
    throw new Error("Expected the page to return a suspense element.");
  }
  const children = (page.props as { children?: ReactNode }).children;
  if (!isValidElement(children)) {
    throw new Error("Expected the suspense element to contain page content.");
  }
  return children;
}

function findElementByType(
  node: ReactNode,
  type: unknown,
): ReactElement | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement(child)) {
      continue;
    }
    if (child.type === type) {
      return child;
    }
    const nested = findElementByType(
      (child.props as { children?: ReactNode }).children,
      type,
    );
    if (nested) {
      return nested;
    }
  }
  return undefined;
}

function getComponentProps<T>(page: ReactNode, type: unknown): T {
  const element = findElementByType(page, type);
  if (!element) {
    throw new Error("Expected component was not rendered.");
  }
  return element.props as T;
}

describeIfEnabled("server-page access matrix with disposable PostgreSQL", () => {
  const ownerPool = createOwnerPool();
  let users: Phase08User[] = [];
  let feedbackIds: string[] = [];
  let auditId = "";
  const archivedItemIds = [archivedItemId];

  async function loadFeedbackPage(
    token: string,
    searchParams: {
      type?: string | string[];
      status?: string | string[];
      page?: string | string[];
    } = {},
  ): Promise<ReactNode> {
    mockSessionToken = token;
    const page = FeedbackPage({ searchParams: Promise.resolve(searchParams) });
    const content = getSuspenseContent(page);
    const renderContent = content.type as (props: {
      searchParams: Promise<{
        type?: string | string[];
        status?: string | string[];
        page?: string | string[];
      }>;
    }) => Promise<ReactNode>;
    return renderContent(
      content.props as {
        searchParams: Promise<{
          type?: string | string[];
          status?: string | string[];
          page?: string | string[];
        }>;
      },
    );
  }

  async function loadAdminPage(
    token: string,
    tab?: string | string[],
  ): Promise<ReactNode> {
    mockSessionToken = token;
    const content = getSuspenseContent(
      AdminPage({ searchParams: Promise.resolve(tab ? { tab } : {}) }),
    );
    const renderContent = content.type as (props: {
      searchParams: Promise<{ tab?: string | string[] }>;
    }) => Promise<ReactNode>;
    return renderContent(
      content.props as {
        searchParams: Promise<{ tab?: string | string[] }>;
      },
    );
  }

  beforeAll(async () => {
    if (
      !process.env.DB_HOST ||
      !process.env.DB_NAME ||
      !process.env.DB_USER ||
      !process.env.DB_PASSWORD ||
      !process.env.JWT_SECRET
    ) {
      throw new Error(
        "Server-page access integration requires disposable PostgreSQL credentials and JWT_SECRET.",
      );
    }

    users = await createUsers(ownerPool, [
      "student",
      "student",
      "moderator",
      "admin",
      "student",
      "admin",
      "admin",
    ]);
    const adminPasswordHash = await hashPassword(
      "Phase 08 synthetic role-change password",
    );
    const adminActionPassword =
      "Phase 08 synthetic staff action password";
    const adminActionPasswordHash = await hashPassword(adminActionPassword);
    await ownerPool.query(
      `UPDATE auth.users
       SET encrypted_password = $1
       WHERE id = ANY($2::uuid[])`,
      [adminPasswordHash, [users[3].id, users[4].id, users[5].id, users[6].id]],
    );
    await ownerPool.query(
      `INSERT INTO auth.staff_action_credentials (user_id, password_hash)
       VALUES ($1, $2), ($3, $2), ($4, $2)`,
      [users[3].id, adminActionPasswordHash, users[5].id, users[6].id],
    );
    feedbackIds = [randomUUID(), randomUUID()];
    auditId = randomUUID();
    await ownerPool.query(
      `UPDATE public.profiles
       SET roll_number = $1, profile_picture = $2, reputation_score = 4321
       WHERE id = $3`,
      [
        profileRollSentinel,
        `/private/${profilePrivateSentinel}`,
        users[0].id,
      ],
    );
    await ownerPool.query(
      `INSERT INTO public.feedback
       (id, user_id, type, subject, description, priority, status)
       VALUES
         ($1, $2, 'bug', $3, 'Synthetic access-matrix feedback A', 'low', 'open'),
         ($4, $5, 'bug', $6, 'Synthetic access-matrix feedback B', 'low', 'open')`,
      [
        feedbackIds[0],
        users[0].id,
        `access-matrix-student-a-${feedbackIds[0]}`,
        feedbackIds[1],
        users[1].id,
        `access-matrix-student-b-${feedbackIds[1]}`,
      ],
    );
    await ownerPool.query(
      `INSERT INTO public.resources
       (id, title, description, category, subject, file_url, file_name,
        uploaded_by)
       VALUES ($1, 'Synthetic access-matrix resource',
               'Synthetic resource description', 'notes', 'Access matrix',
               '/api/files/00000000-0000-4000-8000-000000000001',
               'synthetic.pdf', $2)`,
      [resourceId, users[0].id],
    );
    await ownerPool.query(
      `INSERT INTO public.lost_items
       (id, user_id, title, description, category, location)
       VALUES ($1, $2, 'Synthetic access-matrix lost item',
               'Synthetic lost item description', 'other', 'Test campus')`,
      [lostItemId, users[0].id],
    );
    await ownerPool.query(
      `INSERT INTO public.security_audit_log
       (id, event_type, severity, user_id, ip_address, user_agent,
        metadata, message)
       VALUES ($1, 'access_matrix_test', 'low', $2, $3, $4, $5, $6)`,
      [
        auditId,
        users[3].id,
        auditIp,
        auditUserAgentSentinel,
        JSON.stringify({ note: auditMetadataSentinel }),
        `synthetic-audit-${auditId}`,
      ],
    );
    await ownerPool.query(
      `INSERT INTO public.lost_items_archive
       (id, user_id, title, description, category, location, status,
        archive_reason)
       VALUES ($1, $2, 'Synthetic archived item',
               'Synthetic archived description', 'other', 'Test campus',
               'lost', 'expired')`,
      [archivedItemId, users[0].id],
    );
  });

  afterAll(async () => {
    mockSessionToken = null;
    try {
      if (feedbackIds.length > 0) {
        await ownerPool.query(
          "DELETE FROM public.feedback WHERE id = ANY($1::uuid[])",
          [feedbackIds],
        );
      }
      if (auditId) {
        await ownerPool.query(
          "DELETE FROM public.security_audit_log WHERE id = $1",
          [auditId],
        );
      }
      await ownerPool.query(
        "DELETE FROM public.lost_items_archive WHERE id = ANY($1::uuid[])",
        [archivedItemIds],
      );
      await ownerPool.query("DELETE FROM public.lost_items WHERE id = $1", [
        lostItemId,
      ]);
      await ownerPool.query("DELETE FROM public.resources WHERE id = $1", [
        resourceId,
      ]);
      if (users.length > 0) {
        await deleteUsers(ownerPool, users);
      }
    } finally {
      await closePool();
      await ownerPool.end();
    }
  });

  it("limits student feedback reads and gives moderators/admins the staff view", async () => {
    const studentA = await loadFeedbackPage(users[0].token);
    const studentAList = findElementByType(studentA, FeedbackList);
    expect(studentAList).toBeDefined();
    expect(
      (studentAList!.props as { feedback: { subject: string }[] }).feedback.map(
        ({ subject }) => subject,
      ),
    ).toEqual([`access-matrix-student-a-${feedbackIds[0]}`]);

    const studentB = await loadFeedbackPage(users[1].token);
    const studentBList = findElementByType(studentB, FeedbackList);
    expect(studentBList).toBeDefined();
    expect(
      (studentBList!.props as { feedback: { subject: string }[] }).feedback.map(
        ({ subject }) => subject,
      ),
    ).toEqual([`access-matrix-student-b-${feedbackIds[1]}`]);

    for (const staff of [users[2], users[3]]) {
      const staffPage = await loadFeedbackPage(staff.token);
      const staffList = findElementByType(staffPage, FeedbackList);
      expect(staffList).toBeDefined();
      expect(
        (staffList!.props as { feedback: { subject: string }[] }).feedback.map(
          ({ subject }) => subject,
        ),
      ).toEqual(
        expect.arrayContaining([
          `access-matrix-student-a-${feedbackIds[0]}`,
          `access-matrix-student-b-${feedbackIds[1]}`,
        ]),
      );
    }
  });

  it("scopes feedback rows and totals to the same role and active filters", async () => {
    const studentPage = await loadFeedbackPage(users[0].token, {
      type: "bug",
      status: "open",
    });
    const studentList = getComponentProps<{
      feedback: Array<{ subject: string }>;
      totalCount: number;
      currentPage: number;
      totalPages: number;
    }>(studentPage, FeedbackList);
    expect(studentList.totalCount).toBe(1);
    expect(studentList.currentPage).toBe(1);
    expect(studentList.totalPages).toBe(1);
    expect(studentList.feedback.map(({ subject }) => subject)).toEqual([
      `access-matrix-student-a-${feedbackIds[0]}`,
    ]);

    const moderatorPage = await loadFeedbackPage(users[2].token, {
      type: "bug",
      status: "open",
    });
    const moderatorList = getComponentProps<{
      feedback: Array<{ subject: string }>;
      totalCount: number;
    }>(moderatorPage, FeedbackList);
    expect(moderatorList.totalCount).toBe(2);
    expect(moderatorList.feedback.map(({ subject }) => subject)).toEqual(
      expect.arrayContaining([
        `access-matrix-student-a-${feedbackIds[0]}`,
        `access-matrix-student-b-${feedbackIds[1]}`,
      ]),
    );
  });

  it("shows a resolved feedback status to its original author", async () => {
    await ownerPool.query(
      `UPDATE public.feedback
       SET status = 'resolved', resolved_at = NOW()
       WHERE id = $1`,
      [feedbackIds[0]],
    );

    const authorPage = await loadFeedbackPage(users[0].token);
    const authorList = findElementByType(authorPage, FeedbackList);
    const authorFeedback = (
      authorList!.props as {
        feedback: Array<{ subject: string; status: string }>;
      }
    ).feedback;

    expect(authorFeedback).toEqual([
      expect.objectContaining({
        subject: `access-matrix-student-a-${feedbackIds[0]}`,
        status: "resolved",
      }),
    ]);
  });

  it("projects moderator data and preserves authorized admin audit correlation", async () => {
    const moderatorPage = await loadAdminPage(users[2].token);
    const moderatorResourcePage = await loadAdminPage(
      users[2].token,
      "resources",
    );
    const moderatorFeedbackPage = await loadAdminPage(
      users[2].token,
      "feedback",
    );
    const moderatorLostFoundPage = await loadAdminPage(
      users[2].token,
      "lost-found",
    );
    const moderatorAuditPage = await loadAdminPage(
      users[2].token,
      "audit-log",
    );
    const moderatorArchivePage = await loadAdminPage(
      users[2].token,
      "archive",
    );
    const moderatorUsers = getComponentProps<{
      users: AdminUser[];
      canSearchEmail: boolean;
      canEditRoles: boolean;
    }>(moderatorPage, UserManagement);
    const moderatorLogs = getComponentProps<{
      logs: AuditLogEntry[];
      showSensitiveDetails: boolean;
    }>(moderatorAuditPage, SecurityAuditLog);
    const moderatorArchive = getComponentProps<{
      items: ArchivedItem[];
    }>(moderatorArchivePage, ArchivedItems);
    const moderatorResources = getComponentProps<{
      resources: Array<Record<string, unknown>>;
    }>(moderatorResourcePage, ResourceManagement);
    const moderatorFeedback = getComponentProps<{
      feedback: Array<Record<string, unknown>>;
    }>(moderatorFeedbackPage, FeedbackManagement);
    const moderatorLostItems = getComponentProps<{
      items: Array<Record<string, unknown>>;
    }>(moderatorLostFoundPage, LostFoundManagement);

    expect(findElementByType(moderatorPage, ResourceManagement)).toBeUndefined();
    expect(findElementByType(moderatorPage, SecurityAuditLog)).toBeUndefined();
    expect(moderatorUsers.canSearchEmail).toBe(false);
    expect(moderatorUsers.canEditRoles).toBe(false);
    expect(moderatorLogs.showSensitiveDetails).toBe(false);
    const moderatorAccount = moderatorUsers.users.find(
      (user) => user.name === users[3].name,
    );
    const moderatorAudit = moderatorLogs.logs.find((log) => log.id === auditId);
    expect(moderatorAccount?.account_ref).toMatch(/^acct-[a-f0-9]{24}$/);
    expect(moderatorAudit?.actor_ref).toBe(moderatorAccount?.account_ref);
    expect(moderatorArchive.items[0]?.account_ref).toBe(
      moderatorUsers.users.find((user) => user.name === users[0].name)
        ?.account_ref,
    );
    expect(moderatorResources.resources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          title: "Synthetic access-matrix resource",
          uploader_name: users[0].name,
        }),
      ]),
    );
    expect(moderatorFeedback.feedback).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          subject: `access-matrix-student-a-${feedbackIds[0]}`,
          user_name: users[0].name,
        }),
      ]),
    );
    expect(moderatorLostItems.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          title: "Synthetic access-matrix lost item",
          name: users[0].name,
        }),
      ]),
    );

    const moderatorSerialized = JSON.stringify({
      users: moderatorUsers.users,
      logs: moderatorLogs.logs,
      archives: moderatorArchive.items,
      resources: moderatorResources.resources,
      feedback: moderatorFeedback.feedback,
      lostItems: moderatorLostItems.items,
    });
    for (const restrictedValue of [
      users[0].id,
      users[1].id,
      users[2].id,
      users[3].id,
      users[0].email,
      users[3].email,
      profilePrivateSentinel,
      profileRollSentinel,
      auditIp,
      auditMetadataSentinel,
      auditUserAgentSentinel,
      `synthetic-audit-${auditId}`,
    ]) {
      expect(moderatorSerialized).not.toContain(restrictedValue);
    }

    const moderatorMarkup = [
      renderToStaticMarkup(
        createElement(UserManagement, {
          users: moderatorUsers.users,
          canSearchEmail: false,
          canEditRoles: false,
        }),
      ),
      renderToStaticMarkup(
        createElement(SecurityAuditLog, {
          logs: moderatorLogs.logs,
          showSensitiveDetails: false,
        }),
      ),
      renderToStaticMarkup(
        createElement(ArchivedItems, { items: moderatorArchive.items }),
      ),
    ].join("");
    expect(moderatorMarkup).toContain(users[3].name);
    expect(moderatorMarkup).toContain(moderatorAccount!.account_ref);
    expect(moderatorMarkup).not.toContain("Change role");
    expect(moderatorUsers.users.every((user) => !user.user_id)).toBe(true);
    for (const restrictedValue of [
      users[0].email,
      users[3].email,
      profilePrivateSentinel,
      profileRollSentinel,
      auditIp,
      auditMetadataSentinel,
      auditUserAgentSentinel,
      users[3].id,
    ]) {
      expect(moderatorMarkup).not.toContain(restrictedValue);
    }

    const adminPage = await loadAdminPage(users[3].token);
    const adminAuditPage = await loadAdminPage(users[3].token, "audit-log");
    const adminArchivePage = await loadAdminPage(users[3].token, "archive");
    const adminUsers = getComponentProps<{
      users: AdminUser[];
      canSearchEmail: boolean;
      canEditRoles: boolean;
    }>(adminPage, UserManagement);
    const adminLogs = getComponentProps<{
      logs: AuditLogEntry[];
      showSensitiveDetails: boolean;
    }>(adminAuditPage, SecurityAuditLog);
    const adminArchive = getComponentProps<{
      items: ArchivedItem[];
    }>(adminArchivePage, ArchivedItems);
    expect(adminUsers.canSearchEmail).toBe(true);
    expect(adminUsers.canEditRoles).toBe(true);
    expect(adminLogs.showSensitiveDetails).toBe(true);
    expect(adminUsers.users.some((user) => user.email === users[3].email)).toBe(
      true,
    );
    expect(adminLogs.logs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: auditId,
          user_id: users[3].id,
          ip_address: auditIp,
          user_email: users[3].email,
          message: `synthetic-audit-${auditId}`,
        }),
      ]),
    );
    expect(adminArchive.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ user_email: users[0].email }),
      ]),
    );
    expect(adminUsers.users.some((user) => user.email === users[0].email)).toBe(
      true,
    );
    expect(
      adminUsers.users.some(
        (user) => user.email === users[3].email && user.user_id === users[3].id,
      ),
    ).toBe(true);

    const adminSerialized = JSON.stringify({
      users: adminUsers.users,
      logs: adminLogs.logs,
      archives: adminArchive.items,
    });
    expect(adminSerialized).toContain(users[3].email);
    expect(adminSerialized).toContain(users[3].id);
    expect(adminSerialized).toContain(auditIp);
    expect(adminSerialized).toContain(profileRollSentinel);
    for (const managedUser of users) {
      expect(
        adminUsers.users.some((user) => user.user_id === managedUser.id),
      ).toBe(true);
    }
    expect(adminSerialized).not.toContain(profilePrivateSentinel);
    expect(adminSerialized).not.toContain(auditMetadataSentinel);
    expect(adminSerialized).not.toContain(auditUserAgentSentinel);

    const adminMarkup = [
      renderToStaticMarkup(
        createElement(UserManagement, {
          users: adminUsers.users,
          canSearchEmail: true,
          canEditRoles: true,
          currentAdminId: users[3].id,
        }),
      ),
      renderToStaticMarkup(
        createElement(SecurityAuditLog, {
          logs: adminLogs.logs,
          showSensitiveDetails: true,
        }),
      ),
      renderToStaticMarkup(
        createElement(ArchivedItems, { items: adminArchive.items }),
      ),
    ].join("");
    expect(adminMarkup).toContain(users[3].email);
    expect(adminMarkup).toContain(users[3].id);
    expect(adminMarkup).toContain("Change role");
    expect(adminMarkup).toContain(auditIp);
    expect(adminMarkup).toContain(profileRollSentinel);
    expect(adminMarkup).not.toContain(profilePrivateSentinel);
    expect(adminMarkup).not.toContain(auditMetadataSentinel);
    expect(adminMarkup).not.toContain(auditUserAgentSentinel);
  });

  it("validates direct tab names and preserves the visible summary totals", async () => {
    const resourceTab = await loadAdminPage(users[3].token, "resources");
    expect(findElementByType(resourceTab, ResourceManagement)).toBeDefined();
    expect(findElementByType(resourceTab, UserManagement)).toBeUndefined();

    const invalidTab = await loadAdminPage(users[3].token, "not-a-tab");
    expect(findElementByType(invalidTab, UserManagement)).toBeDefined();
    expect(findElementByType(invalidTab, ResourceManagement)).toBeUndefined();

    const summary = getComponentProps<{
      stats: {
        totalUsers: number;
        totalResources: number;
        totalLostItems: number;
        pendingFeedback: number;
      };
    }>(resourceTab, AdminStats);
    const expectedTotals = await ownerPool.query<{
      total_users: string;
      total_resources: string;
      total_lost_items: string;
      pending_feedback: string;
    }>(`
      SELECT
        (SELECT COUNT(*) FROM public.profiles)::text AS total_users,
        (SELECT COUNT(*) FROM public.resources)::text AS total_resources,
        (SELECT COUNT(*) FROM public.lost_items)::text AS total_lost_items,
        (SELECT COUNT(*) FROM public.feedback WHERE status = 'open')::text
          AS pending_feedback
    `);
    expect(summary.stats).toMatchObject({
      totalUsers: Number(expectedTotals.rows[0].total_users),
      totalResources: Number(expectedTotals.rows[0].total_resources),
      totalLostItems: Number(expectedTotals.rows[0].total_lost_items),
      pendingFeedback: Number(expectedTotals.rows[0].pending_feedback),
    });
  });

  it("denies student and moderator role writes and serializes concurrent admin demotions", async () => {
    const adminActionPassword =
      "Phase 08 synthetic staff action password";
    const makeRoleRequest = (
      user: Phase08User,
      targetId: string,
      role: Phase08User["role"],
      reason = "Synthetic integration role change",
      actionPassword?: string,
    ) => {
      const csrfToken = randomUUID();
      const request = new NextRequest(
        `http://localhost/api/admin/users/${targetId}`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Cookie: `${process.env.SESSION_COOKIE_NAME || "campusconnect_session"}=${user.token}; csrf_token=${csrfToken}`,
            "x-csrf-token": csrfToken,
          },
          body: JSON.stringify({
            role,
            reason,
            ...(actionPassword ? { actionPassword } : {}),
          }),
        },
      );
      return updateUserRole(request, {
        params: Promise.resolve({ id: targetId }),
      });
    };

    const studentDenied = await makeRoleRequest(users[0], users[1].id, "admin");
    const moderatorDenied = await makeRoleRequest(
      users[2],
      users[1].id,
      "admin",
    );
    expect(studentDenied.status).toBe(403);
    expect(moderatorDenied.status).toBe(403);

    const missingPassword = await makeRoleRequest(
      users[3],
      users[0].id,
      "moderator",
      "Synthetic integration promotion without confirmation",
    );
    expect(missingPassword.status).toBe(400);
    const incorrectPassword = await makeRoleRequest(
      users[3],
      users[0].id,
      "moderator",
      "Synthetic integration promotion with incorrect confirmation",
      "Incorrect disposable staff action password",
    );
    expect(incorrectPassword.status).toBe(403);

    const adminUpdate = await makeRoleRequest(
      users[3],
      users[0].id,
      "moderator",
      "Synthetic integration promotion",
      adminActionPassword,
    );
    expect((await adminUpdate).status).toBe(200);
    const changedUser = await ownerPool.query(
      "SELECT role FROM public.profiles WHERE id = $1",
      [users[0].id],
    );
    expect(changedUser.rows[0].role).toBe("moderator");
    const resetUser = await makeRoleRequest(
      users[3],
      users[0].id,
      "student",
      "Synthetic integration role restoration",
      adminActionPassword,
    );
    expect(resetUser.status).toBe(200);

    try {
      const [first, second] = await Promise.all([
        makeRoleRequest(
          users[3],
          users[5].id,
          "moderator",
          "Synthetic concurrent demotion",
          adminActionPassword,
        ),
        makeRoleRequest(
          users[5],
          users[3].id,
          "moderator",
          "Synthetic concurrent demotion",
          adminActionPassword,
        ),
      ]);
      expect([first.status, second.status].sort()).toEqual([200, 403]);

      const remainingAdmins = await ownerPool.query(
        `SELECT COUNT(*)::int AS count
         FROM public.profiles p
         JOIN auth.users u ON u.id = p.id
         LEFT JOIN auth.account_access a ON a.user_id = p.id
         WHERE p.id = ANY($1::uuid[])
           AND p.role = 'admin'
           AND u.email_confirmed_at IS NOT NULL
           AND u.encrypted_password LIKE '$argon2id$%'
           AND a.suspended_at IS NULL`,
        [[users[3].id, users[5].id]],
      );
      expect(remainingAdmins.rows[0].count).toBe(1);
    } finally {
      await ownerPool.query(
        "UPDATE public.profiles SET role = 'admin' WHERE id = ANY($1::uuid[])",
        [[users[3].id, users[5].id]],
      );
      await ownerPool.query(
        "DELETE FROM auth.account_access WHERE user_id = ANY($1::uuid[])",
        [[users[3].id, users[5].id]],
      );
    }
  });

  it("suspends accounts atomically, blocks sign-in, and restores access without reviving old sessions", async () => {
    const adminActionPassword =
      "Phase 08 synthetic staff action password";
    const makeActionRequest = (
      user: Phase08User,
      targetId: string,
      body: {
        action: "suspend" | "restore";
        reason: string;
        actionPassword?: string;
      },
    ) => {
      const csrfToken = randomUUID();
      const request = new NextRequest(
        `http://localhost/api/admin/users/${targetId}`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Cookie: `${process.env.SESSION_COOKIE_NAME || "campusconnect_session"}=${user.token}; csrf_token=${csrfToken}`,
            "x-csrf-token": csrfToken,
          },
          body: JSON.stringify(body),
        },
      );
      return updateUserRole(request, {
        params: Promise.resolve({ id: targetId }),
      });
    };

    const actor = users[6];
    const target = users[4];
    const suspendedSignIn = () =>
      signIn(target.email, "Phase 08 synthetic role-change password");

    await expect(
      makeActionRequest(users[0], target.id, {
        action: "suspend",
        reason: "Synthetic forbidden student suspension",
      }),
    ).resolves.toMatchObject({ status: 403 });
    await expect(
      makeActionRequest(users[2], target.id, {
        action: "suspend",
        reason: "Synthetic forbidden moderator suspension",
      }),
    ).resolves.toMatchObject({ status: 403 });
    const missingPassword = await makeActionRequest(actor, actor.id, {
      action: "suspend",
      reason: "Synthetic self-suspension without confirmation",
    });
    expect(missingPassword.status).toBe(400);
    const incorrectPassword = await makeActionRequest(actor, actor.id, {
      action: "suspend",
      reason: "Synthetic self-suspension with incorrect confirmation",
      actionPassword: "Incorrect disposable staff action password",
    });
    expect(incorrectPassword.status).toBe(403);
    const selfSuspension = await makeActionRequest(actor, actor.id, {
      action: "suspend",
      reason: "Synthetic forbidden self-suspension",
      actionPassword: adminActionPassword,
    });
    expect(selfSuspension.status).toBe(409);
    const selfAccess = await ownerPool.query(
      "SELECT suspended_at IS NOT NULL AS suspended FROM auth.account_access WHERE user_id = $1",
      [actor.id],
    );
    expect(selfAccess.rows[0]?.suspended ?? false).toBe(false);

    const before = await ownerPool.query(
      "SELECT count(*)::int AS count FROM auth.sessions WHERE user_id = $1",
      [target.id],
    );
    expect(before.rows[0].count).toBeGreaterThan(0);

    const suspensionReason = "Synthetic integration suspension";
    await expect(
      makeActionRequest(actor, target.id, {
        action: "suspend",
        reason: suspensionReason,
        actionPassword: adminActionPassword,
      }),
    ).resolves.toMatchObject({ status: 200 });

    const suspendedAccount = await ownerPool.query(
      `SELECT suspended_at, suspended_by, suspension_reason
       FROM auth.account_access WHERE user_id = $1`,
      [target.id],
    );
    expect(suspendedAccount.rows[0]).toMatchObject({
      suspended_at: expect.any(Date),
      suspended_by: actor.id,
      suspension_reason: suspensionReason,
    });
    const afterSuspension = await ownerPool.query(
      "SELECT count(*)::int AS count FROM auth.sessions WHERE user_id = $1",
      [target.id],
    );
    expect(afterSuspension.rows[0].count).toBe(0);
    await expect(getUserFromToken(target.token)).resolves.toBeNull();
    await expect(suspendedSignIn()).rejects.toThrow(/invalid/i);

    const suspensionAudit = await ownerPool.query(
      `SELECT metadata
       FROM public.security_audit_log
       WHERE event_type = 'admin_action'
         AND user_id = $1
         AND metadata->>'targetUserId' = $2
         AND metadata->>'action' = 'suspend'`,
      [actor.id, target.id],
    );
    expect(suspensionAudit.rows).toEqual([
      expect.objectContaining({
        metadata: expect.objectContaining({
          action: "suspend",
          targetUserId: target.id,
          reason: suspensionReason,
          previousSuspended: false,
          suspended: true,
        }),
      }),
    ]);

    await expect(
      makeActionRequest(actor, target.id, {
        action: "restore",
        reason: "Synthetic integration restoration",
        actionPassword: adminActionPassword,
      }),
    ).resolves.toMatchObject({ status: 200 });

    const restoredAccount = await ownerPool.query(
      `SELECT suspended_at, suspended_by, suspension_reason
       FROM auth.account_access WHERE user_id = $1`,
      [target.id],
    );
    expect(restoredAccount.rows[0]).toEqual({
      suspended_at: null,
      suspended_by: null,
      suspension_reason: null,
    });
    await expect(getUserFromToken(target.token)).resolves.toBeNull();
    const restoredSignIn = await suspendedSignIn();
    expect(restoredSignIn.user.id).toBe(target.id);
    await expect(getUserFromToken(restoredSignIn.token)).resolves.toMatchObject({
      id: target.id,
    });
  });

  it("redirects students and revoked sessions on direct admin-page requests", async () => {
    for (const student of [users[0], users[1]]) {
      await expect(loadAdminPage(student.token, "resources")).rejects.toThrow(
        "PAGE_REDIRECT:/dashboard",
      );
    }

    await ownerPool.query("DELETE FROM auth.sessions WHERE token = $1", [
      digestAuthToken(users[4].token),
    ]);
    await expect(loadFeedbackPage(users[4].token)).rejects.toThrow(
      "PAGE_REDIRECT:/auth/login",
    );
    await expect(loadAdminPage(users[4].token)).rejects.toThrow(
      "PAGE_REDIRECT:/auth/login",
    );
  });
});
