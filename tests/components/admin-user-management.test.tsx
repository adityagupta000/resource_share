import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  UserManagement,
  type AdminUser,
} from "@/components/admin/user-management";

const mockFetchWithCSRF = jest.fn();
const mockRefresh = jest.fn();

jest.mock("@/lib/csrf", () => ({
  fetchWithCSRF: (...args: unknown[]) => mockFetchWithCSRF(...args),
}));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));
jest.mock("sonner", () => ({
  toast: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

const adminUser: AdminUser = {
  account_ref: "acct-0123456789abcdef01234567",
  user_id: "00000000-0000-4000-8000-000000000012",
  name: "Synthetic Student",
  email: "student@example.test",
  roll_number: "SYNTHETIC-01",
  semester: 2,
  branch: "CSE",
  role: "student",
};

const moderatorUser: AdminUser = {
  account_ref: adminUser.account_ref,
  name: adminUser.name,
  semester: adminUser.semester,
  branch: adminUser.branch,
  role: adminUser.role,
};

describe("UserManagement", () => {
  beforeAll(() => {
    Object.defineProperties(HTMLElement.prototype, {
      hasPointerCapture: {
        configurable: true,
        value: () => false,
      },
      setPointerCapture: {
        configurable: true,
        value: () => undefined,
      },
      releasePointerCapture: {
        configurable: true,
        value: () => undefined,
      },
      scrollIntoView: {
        configurable: true,
        value: () => undefined,
      },
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("keeps the moderator directory read-only", () => {
    const { container } = render(
      <UserManagement
        users={[moderatorUser]}
        canSearchEmail={false}
        canEditRoles={false}
      />,
    );

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /save role/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /suspend account/i })).toBeNull();
    expect(screen.queryByRole("textbox", { name: /reason for actions/i })).toBeNull();
    expect(container.textContent).toContain(adminUser.account_ref);
  });

  it("submits an admin role change and refreshes the directory", async () => {
    const user = userEvent.setup();
    mockFetchWithCSRF.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        success: true,
        data: { id: adminUser.user_id, role: "moderator" },
      }),
    });

    render(
      <UserManagement
        users={[adminUser]}
        canSearchEmail
        canEditRoles
        currentAdminId="00000000-0000-4000-8000-000000000099"
      />,
    );

    await user.type(
      screen.getByRole("textbox", {
        name: `Reason for actions on ${adminUser.name}`,
      }),
      "Assigning moderation duties",
    );
    const roleSelect = screen.getByRole("combobox", {
      name: `Role for ${adminUser.name}`,
    });
    await user.click(roleSelect);
    await user.click(screen.getByRole("option", { name: "Moderator" }));
    await user.click(
      screen.getByRole("button", {
        name: `Save role for ${adminUser.name}`,
      }),
    );

    await waitFor(() => {
      expect(mockFetchWithCSRF).toHaveBeenCalledWith(
        `/api/admin/users/${adminUser.user_id}`,
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({
            role: "moderator",
            reason: "Assigning moderation duties",
          }),
        }),
      );
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    });
  });

  it("submits reversible suspension actions with a required reason", async () => {
    const user = userEvent.setup();
    mockFetchWithCSRF
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          data: { id: adminUser.user_id, role: "student", is_suspended: true },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          data: { id: adminUser.user_id, role: "student", is_suspended: false },
        }),
      });

    const suspendedUser = { ...adminUser, is_suspended: true };
    const { rerender } = render(
      <UserManagement
        users={[adminUser]}
        canSearchEmail
        canEditRoles
        currentAdminId="00000000-0000-4000-8000-000000000099"
      />,
    );
    const reasonInput = screen.getByRole("textbox", {
      name: `Reason for actions on ${adminUser.name}`,
    });
    await user.type(reasonInput, "Access review pending");
    await user.click(
      screen.getByRole("button", {
        name: `Suspend account for ${adminUser.name}`,
      }),
    );

    await waitFor(() => {
      expect(mockFetchWithCSRF).toHaveBeenCalledWith(
        `/api/admin/users/${adminUser.user_id}`,
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({
            action: "suspend",
            reason: "Access review pending",
          }),
        }),
      );
    });

    rerender(
      <UserManagement
        users={[suspendedUser]}
        canSearchEmail
        canEditRoles
        currentAdminId="00000000-0000-4000-8000-000000000099"
      />,
    );
    await user.clear(
      screen.getByRole("textbox", {
        name: `Reason for actions on ${adminUser.name}`,
      }),
    );
    await user.type(
      screen.getByRole("textbox", {
        name: `Reason for actions on ${adminUser.name}`,
      }),
      "Appeal approved",
    );
    await user.click(
      screen.getByRole("button", {
        name: `Restore access for ${adminUser.name}`,
      }),
    );

    await waitFor(() => {
      expect(mockFetchWithCSRF).toHaveBeenLastCalledWith(
        `/api/admin/users/${adminUser.user_id}`,
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({
            action: "restore",
            reason: "Appeal approved",
          }),
        }),
      );
    });
  });
});
