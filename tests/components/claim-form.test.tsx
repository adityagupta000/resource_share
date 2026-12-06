/**
 * Component Tests: ClaimForm
 * Tests for lost item claim form with ownership check
 */
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ClaimForm } from "@/components/lost-and-found/claim-form";

// Mock dependencies
const mockPush = jest.fn();
const mockRefresh = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
    back: jest.fn(),
  }),
}));

jest.mock("sonner", () => ({
  toast: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock("@/lib/csrf", () => ({
  fetchWithCSRF: jest.fn(),
}));

// Import the mocked module
import { fetchWithCSRF } from "@/lib/csrf";
import { toast } from "sonner";
const mockToastSuccess = jest.mocked(toast.success);
const mockToastError = jest.mocked(toast.error);
const mockFetchWithCSRF = fetchWithCSRF as jest.MockedFunction<
  typeof fetchWithCSRF
>;

// Helper to create a mock Response-like object
function mockResponse(body: any, init: { status: number }) {
  return {
    ok: init.status >= 200 && init.status < 300,
    status: init.status,
    json: async () => body,
    text: async () => JSON.stringify(body),
    headers: new Headers(),
  } as unknown as Response;
}

function renderFoundClaimForm() {
  const result = render(
    <ClaimForm itemId="item-123" isOwner={false} itemStatus="found" />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Claim this item" }));
  return result;
}

describe("ClaimForm", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.sessionStorage.clear();
  });

  describe("when user is the owner", () => {
    it("should show 'This is Your Item' info box", () => {
      render(<ClaimForm itemId="item-123" isOwner={true} />);
      expect(screen.getByText("This is Your Item")).toBeInTheDocument();
    });

    it("should not show the claim form", () => {
      render(<ClaimForm itemId="item-123" isOwner={true} />);
      expect(
        screen.queryByRole("button", { name: "Claim this item" }),
      ).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Send request" })).not.toBeInTheDocument();
    });

    it("should show explanation that owner cannot claim", () => {
      render(<ClaimForm itemId="item-123" isOwner={true} />);
      expect(
        screen.getByText(/cannot request your own item/i),
      ).toBeInTheDocument();
    });
  });

  describe("when user is NOT the owner", () => {
    it("opens the short request form from the found-item action", () => {
      render(<ClaimForm itemId="item-123" isOwner={false} />);
      expect(
        screen.getByRole("button", { name: "Claim this item" }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Claim this item" }));
      expect(
        screen.getByPlaceholderText(/private identifying detail/i),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Send request" })).toBeInTheDocument();
    });

    it("should render textarea for claim description", () => {
      renderFoundClaimForm();
      expect(
        screen.getByPlaceholderText(/private identifying detail/i),
      ).toBeInTheDocument();
    });

    it("should disable submit button when textarea is empty", () => {
      renderFoundClaimForm();
      const submitBtn = screen.getByRole("button", { name: /send request/i });
      expect(submitBtn).toBeDisabled();
    });

    it("should enable submit button when text is entered", () => {
      renderFoundClaimForm();
      const textarea = screen.getByPlaceholderText(
        /private identifying detail/i,
      );
      fireEvent.change(textarea, { target: { value: "My blue backpack details" } });

      const submitBtn = screen.getByRole("button", { name: /send request/i });
      expect(submitBtn).not.toBeDisabled();
    });

    it("should still disable submit for whitespace-only input", () => {
      renderFoundClaimForm();
      const textarea = screen.getByPlaceholderText(
        /private identifying detail/i,
      );
      fireEvent.change(textarea, { target: { value: "   " } });

      const submitBtn = screen.getByRole("button", { name: /send request/i });
      expect(submitBtn).toBeDisabled();
    });

    it("should call fetchWithCSRF on submit", async () => {
      mockFetchWithCSRF.mockResolvedValue(
        mockResponse({ id: "claim-1" }, { status: 201 }),
      );

      renderFoundClaimForm();
      const textarea = screen.getByPlaceholderText(
        /private identifying detail/i,
      );
      fireEvent.change(textarea, { target: { value: "My item description" } });
      fireEvent.click(screen.getByRole("button", { name: /send request/i }));

      await waitFor(() => {
        expect(mockFetchWithCSRF).toHaveBeenCalledWith("/api/claims", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            item_id: "item-123",
            claim_description: "My item description",
          }),
        });
      });
    });

    it("should show success toast on successful submit", async () => {
      mockFetchWithCSRF.mockResolvedValue(
        mockResponse({ id: "claim-1" }, { status: 201 }),
      );

      renderFoundClaimForm();
      const textarea = screen.getByPlaceholderText(
        /private identifying detail/i,
      );
      fireEvent.change(textarea, { target: { value: "My item description" } });
      fireEvent.click(screen.getByRole("button", { name: /send request/i }));

      await waitFor(() => {
        expect(mockToastSuccess).toHaveBeenCalledWith(
          "Request sent. Waiting for the poster to reply.",
        );
      });
    });

    it("shows a waiting state and clears the request form after success", async () => {
      mockFetchWithCSRF.mockResolvedValue(
        mockResponse({ id: "claim-1" }, { status: 201 }),
      );

      renderFoundClaimForm();
      const textarea = screen.getByPlaceholderText(
        /private identifying detail/i,
      );
      fireEvent.change(textarea, { target: { value: "My item description" } });
      fireEvent.click(screen.getByRole("button", { name: /send request/i }));

      await waitFor(() => {
        expect(
          screen.getByText(/Waiting for the poster to reply/),
        ).toBeInTheDocument();
      });
      expect(textarea).not.toBeInTheDocument();
    });

    it("should refresh router after successful submit", async () => {
      mockFetchWithCSRF.mockResolvedValue(
        mockResponse({ id: "claim-1" }, { status: 201 }),
      );

      renderFoundClaimForm();
      const textarea = screen.getByPlaceholderText(
        /private identifying detail/i,
      );
      fireEvent.change(textarea, { target: { value: "My description here" } });
      fireEvent.click(screen.getByRole("button", { name: /send request/i }));

      await waitFor(() => {
        expect(mockRefresh).toHaveBeenCalled();
      });
    });

    it("should show error toast on failed submit", async () => {
      mockFetchWithCSRF.mockResolvedValue(
        mockResponse({ error: "Item not found" }, { status: 404 }),
      );

      renderFoundClaimForm();
      const textarea = screen.getByPlaceholderText(
        /private identifying detail/i,
      );
      fireEvent.change(textarea, { target: { value: "My description here" } });
      fireEvent.click(screen.getByRole("button", { name: /send request/i }));

      await waitFor(() => {
        expect(mockToastError).toHaveBeenCalledWith("Item not found");
      });
    });

    it("should show general request failures in the shared toast", async () => {
      mockFetchWithCSRF.mockResolvedValue(
        mockResponse({ error: "Server error" }, { status: 500 }),
      );

      renderFoundClaimForm();
      const textarea = screen.getByPlaceholderText(
        /private identifying detail/i,
      );
      fireEvent.change(textarea, { target: { value: "My description here" } });
      fireEvent.click(screen.getByRole("button", { name: /send request/i }));

      await waitFor(() => {
        expect(mockToastError).toHaveBeenCalledWith("Server error");
      });
      expect(
        screen.getByPlaceholderText(/private identifying detail/i),
      ).toHaveValue("My description here");
      expect(screen.queryByText("Server error")).not.toBeInTheDocument();
    });

    it("uses the where-and-when note for lost-item tips", () => {
      render(<ClaimForm itemId="item-tip" isOwner={false} itemStatus="lost" />);
      fireEvent.click(
        screen.getByRole("button", { name: "I have information" }),
      );
      expect(screen.getByPlaceholderText(/where did you see it, and when/i))
        .toBeInTheDocument();
    });

    it("should show loading state during submit", async () => {
      let resolveResponse: (value: any) => void;
      mockFetchWithCSRF.mockReturnValue(
        new Promise((resolve) => (resolveResponse = resolve)),
      );

      renderFoundClaimForm();
      const textarea = screen.getByPlaceholderText(
        /private identifying detail/i,
      );
      fireEvent.change(textarea, { target: { value: "My description here" } });
      fireEvent.click(screen.getByRole("button", { name: /send request/i }));

      expect(screen.getByText("Sending request...")).toBeInTheDocument();
      expect(textarea).toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name: /sending request/i }));
      expect(mockFetchWithCSRF).toHaveBeenCalledTimes(1);

      // Resolve to clean up
      resolveResponse!(mockResponse({}, { status: 201 }));
      await waitFor(() => {
        expect(screen.queryByText("Sending request...")).not.toBeInTheDocument();
      });
    });
  });
});
