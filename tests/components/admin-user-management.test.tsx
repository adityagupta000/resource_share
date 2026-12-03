import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { UserManagement } from "@/components/admin/user-management";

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

const student = {
  id: "00000000-0000-4000-8000-000000000012",
  name: "Synthetic Student",
  email: "student@example.test",
  roll_number: "SYNTHETIC-01",
  semester: 2,
  branch: "CSE",
  role: "student" as const,
  is_suspended: false,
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
    render(
      <UserManagement
        users={[student]}
        canEditRoles={false}
      />,
    );

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /save role/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /suspend/i })).toBeNull();
    expect(
      screen.queryByRole("textbox", { name: /reason for actions/i }),
    ).toBeNull();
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
        users={[student]}
        canEditRoles
        currentAdminId="00000000-0000-4000-8000-000000000099"
      />,
    );
    const reason = screen.getByRole("textbox", {
      name: `Reason for actions on ${student.name}`,
    });
    await user.type(reason, "Assigning moderation duties");
    await user.click(
      screen.getByRole("combobox", { name: `Role for ${student.name}` }),
    );
    await user.click(screen.getByRole("option", { name: "Moderator" }));
    await user.click(screen.getByRole("button", { name: "Save role" }));

    await waitFor(() => {
      expect(mockFetchWithCSRF).toHaveBeenNthCalledWith(
        1,
        `/api/admin/users/${student.id}`,
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({
            role: "moderator",
            reason: "Assigning moderation duties",
          }),
        }),
      );
    });

    await user.clear(reason);
    await user.type(reason, "Temporary access review");
    await user.click(screen.getByRole("button", { name: "Suspend" }));
    await waitFor(() => {
      expect(mockFetchWithCSRF).toHaveBeenNthCalledWith(
        2,
        `/api/admin/users/${student.id}`,
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({
            action: "suspend",
            reason: "Temporary access review",
          }),
        }),
      );
    });

    rerender(
      <UserManagement
        users={[{ ...student, is_suspended: true }]}
        canEditRoles
        currentAdminId="00000000-0000-4000-8000-000000000099"
      />,
    );
    expect(screen.getByText("Suspended")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Restore access" }),
    ).toBeInTheDocument();
  });
});
