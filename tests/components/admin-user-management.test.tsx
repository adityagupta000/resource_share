import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  UserManagement,
  type AdminUser,
} from "@/components/admin/user-management";
import { PreviewProvider } from "@/components/preview/preview-provider";

const mockFetchWithCSRF = jest.fn();
const mockRefresh = jest.fn();

jest.mock("@/lib/csrf", () => ({
  fetchWithCSRF: (...args: unknown[]) => mockFetchWithCSRF(...args),
}));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));
jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

const adminUser: AdminUser = {
  account_ref: "acct-0123456789abcdef01234567",
  user_id: "00000000-0000-4000-8000-000000000012",
  name: "Synthetic Student",
  email: "student@example.test",
  roll_number: "SYNTHETIC-01",
  semester: 2,
  branch: "CSE",
  role: "student" as const,
  is_suspended: false,
};

const moderatorUser: AdminUser = {
  account_ref: adminUser.account_ref,
  name: adminUser.name,
  email: adminUser.email,
  roll_number: adminUser.roll_number,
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

  it("keeps moderator display private while preparing server-side search", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <UserManagement
        users={[moderatorUser]}
        canSearchEmail={false}
        canEditRoles={false}
      />,
    );

    const search = screen.getByPlaceholderText(
      "Search by name or account reference...",
    );
    expect(container.textContent).toContain(adminUser.account_ref);
    expect(container.textContent).not.toContain(adminUser.email);
    expect(container.textContent).not.toContain(adminUser.roll_number);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /save role/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /suspend/i })).toBeNull();
    expect(
      screen.queryByRole("textbox", { name: /reason for actions/i }),
    ).toBeNull();

    await user.type(search, adminUser.email!);
    expect(search).toHaveValue(adminUser.email);
    expect(screen.getByText(adminUser.name)).toBeVisible();
    expect(
      screen.queryByText("No users found matching your search."),
    ).not.toBeInTheDocument();
    expect(container.textContent).not.toContain(adminUser.email);
    expect(container.textContent).not.toContain(adminUser.roll_number);

    const form = search.closest("form");
    expect(form).toHaveAttribute("action", "/admin");
    expect(form).toHaveAttribute("method", "get");
    expect(Array.from(new FormData(form!).entries())).toEqual([
      ["tab", "users"],
      ["q", adminUser.email],
    ]);
  });

  it("submits role changes and reversible suspension actions with reasons", async () => {
    const user = userEvent.setup();
    mockFetchWithCSRF
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true }),
      });

    const { rerender } = render(
      <UserManagement
        users={[adminUser]}
        canSearchEmail
        canEditRoles
        currentAdminId="00000000-0000-4000-8000-000000000099"
      />,
    );
    await user.click(
      screen.getByRole("combobox", { name: `Role for ${adminUser.name}` }),
    );
    await user.click(screen.getByRole("option", { name: "Moderator" }));
    const activeReason = screen.getByRole("textbox", {
      name: `Reason for actions on ${adminUser.name}`,
    });
    expect(activeReason).toHaveAttribute("aria-invalid", "true");
    expect(activeReason).toHaveClass("role-reason-blink");
    const saveRoleButton = screen.getByRole("button", {
      name: `Save role for ${adminUser.name}`,
    });
    expect(saveRoleButton).toBeDisabled();

    await user.type(activeReason, "Assigning moderation duties");
    expect(activeReason).toHaveAttribute("aria-invalid", "false");
    expect(activeReason).not.toHaveClass("role-reason-blink");
    expect(saveRoleButton).toBeEnabled();
    await user.click(
      saveRoleButton,
    );
    await user.type(
      screen.getByLabelText("Action password"),
      "separate-action-password",
    );
    await user.click(
      screen.getByRole("button", { name: "Change role to moderator" }),
    );

    await waitFor(() => {
      expect(mockFetchWithCSRF).toHaveBeenNthCalledWith(
        1,
        `/api/admin/users/${adminUser.user_id}`,
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({
            role: "moderator",
            reason: "Assigning moderation duties",
            actionPassword: "separate-action-password",
          }),
        }),
      );
    });

    await user.clear(activeReason);
    await user.type(activeReason, "Temporary access review");
    await user.click(
      screen.getByRole("button", {
        name: `Suspend account for ${adminUser.name}`,
      }),
    );
    await user.type(
      screen.getByLabelText("Action password"),
      "separate-action-password",
    );
    await user.click(
      screen.getByRole("button", { name: "Suspend account" }),
    );
    await waitFor(() => {
      expect(mockFetchWithCSRF).toHaveBeenNthCalledWith(
        2,
        `/api/admin/users/${adminUser.user_id}`,
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({
            action: "suspend",
            reason: "Temporary access review",
            actionPassword: "separate-action-password",
          }),
        }),
      );
    });

    rerender(
      <UserManagement
        users={[{ ...adminUser, is_suspended: true }]}
        canSearchEmail
        canEditRoles
        currentAdminId="00000000-0000-4000-8000-000000000099"
      />,
    );
    expect(screen.getByText("Suspended")).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: `Restore access for ${adminUser.name}`,
      }),
    ).toBeInTheDocument();
  });

  it("does not ask for action passwords during an admin preview action", async () => {
    const user = userEvent.setup();
    render(
      <PreviewProvider role="admin" hasRealSession={false} isPreview>
        <UserManagement
          users={[adminUser]}
          canSearchEmail
          canEditRoles
          isPreview
        />
      </PreviewProvider>,
    );

    await user.type(
      screen.getByRole("textbox", {
        name: `Reason for actions on ${adminUser.name}`,
      }),
      "Reviewing account access",
    );
    await user.click(
      screen.getByRole("button", {
        name: `Suspend account for ${adminUser.name}`,
      }),
    );
    await user.click(screen.getByRole("button", { name: "Suspend account" }));
    expect(
      await screen.findByText(
        "You can review this screen in preview mode. Only authorized staff can make changes.",
      ),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Keep exploring" }));
    expect(
      screen.getByRole("button", {
        name: `Suspend account for ${adminUser.name}`,
      }),
    ).toHaveFocus();
    expect(screen.queryByLabelText("Action password")).not.toBeInTheDocument();
    expect(mockFetchWithCSRF).not.toHaveBeenCalled();
  });
});
