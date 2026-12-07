import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FeedbackManagement } from "@/components/admin/feedback-management";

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

describe("FeedbackManagement", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("offers resolution only for open and in-progress submissions", () => {
    render(
      <FeedbackManagement
        feedback={[
          {
            id: "open-id",
            type: "bug",
            subject: "Open issue",
            description: "Description",
            priority: "low",
            status: "open",
            user_name: "Student",
          },
          {
            id: "in-progress-id",
            type: "bug",
            subject: "In progress issue",
            description: "Description",
            priority: "low",
            status: "in-progress",
            user_name: "Student",
          },
          {
            id: "resolved-id",
            type: "bug",
            subject: "Resolved issue",
            description: "Description",
            priority: "low",
            status: "resolved",
            user_name: "Student",
          },
          {
            id: "closed-id",
            type: "bug",
            subject: "Closed issue",
            description: "Description",
            priority: "low",
            status: "closed",
            user_name: "Student",
          },
        ]}
      />,
    );

    expect(screen.getAllByRole("button", { name: "Mark resolved" })).toHaveLength(
      2,
    );
  });

  it("submits a resolution and refreshes the staff view", async () => {
    const user = userEvent.setup();
    mockFetchWithCSRF.mockResolvedValueOnce(
      {
        ok: true,
        json: async () => ({
          success: true,
          data: { id: "open-id", status: "resolved" },
        }),
      },
    );

    render(
      <FeedbackManagement
        feedback={[
          {
            id: "open-id",
            type: "bug",
            subject: "Open issue",
            description: "Description",
            priority: "low",
            status: "open",
            user_name: "Student",
          },
        ]}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Mark resolved" }));
    await user.type(screen.getByLabelText("Action password"), "staff-action-password");
    await user.click(screen.getByRole("button", { name: "Mark resolved" }));

    await waitFor(() => {
      expect(mockFetchWithCSRF).toHaveBeenCalledWith(
        "/api/admin/feedback/open-id",
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({
            status: "resolved",
            actionPassword: "staff-action-password",
          }),
        }),
      );
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    });
  });
});
