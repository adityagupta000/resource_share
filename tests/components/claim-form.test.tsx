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
      expect(screen.queryByText("Claim This Item")).not.toBeInTheDocument();
      expect(screen.queryByText("Submit Claim")).not.toBeInTheDocument();
    });

    it("should show explanation that owner cannot claim", () => {
      render(<ClaimForm itemId="item-123" isOwner={true} />);
      expect(
        screen.getByText(/cannot claim your own item/i),
      ).toBeInTheDocument();
    });
  });

  describe("when user is NOT the owner", () => {
    it("should render the claim form", () => {
      render(<ClaimForm itemId="item-123" isOwner={false} />);
      expect(screen.getByText("Claim This Item")).toBeInTheDocument();
      expect(screen.getByText("Submit Claim")).toBeInTheDocument();
    });

    it("should render textarea for claim description", () => {
      render(<ClaimForm itemId="item-123" isOwner={false} />);
      expect(
        screen.getByPlaceholderText(/describe identifying features/i),
      ).toBeInTheDocument();
    });

    it("should disable submit button when textarea is empty", () => {
      render(<ClaimForm itemId="item-123" isOwner={false} />);
      const submitBtn = screen.getByRole("button", { name: /submit claim/i });
      expect(submitBtn).toBeDisabled();
    });

    it("should enable submit button when text is entered", () => {
      render(<ClaimForm itemId="item-123" isOwner={false} />);
      const textarea = screen.getByPlaceholderText(
        /describe identifying features/i,
      );
      fireEvent.change(textarea, { target: { value: "My blue backpack details" } });

      const submitBtn = screen.getByRole("button", { name: /submit claim/i });
      expect(submitBtn).not.toBeDisabled();
    });

    it("should still disable submit for whitespace-only input", () => {
      render(<ClaimForm itemId="item-123" isOwner={false} />);
      const textarea = screen.getByPlaceholderText(
        /describe identifying features/i,
      );
      fireEvent.change(textarea, { target: { value: "   " } });

      const submitBtn = screen.getByRole("button", { name: /submit claim/i });
      expect(submitBtn).toBeDisabled();
    });

    it("should call fetchWithCSRF on submit", async () => {
      mockFetchWithCSRF.mockResolvedValue(
        mockResponse({ id: "claim-1" }, { status: 201 }),
      );

      render(<ClaimForm itemId="item-123" isOwner={false} />);
      const textarea = screen.getByPlaceholderText(
        /describe identifying features/i,
      );
      fireEvent.change(textarea, { target: { value: "My item description" } });
      fireEvent.click(screen.getByRole("button", { name: /submit claim/i }));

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

      render(<ClaimForm itemId="item-123" isOwner={false} />);
      const textarea = screen.getByPlaceholderText(
        /describe identifying features/i,
      );
      fireEvent.change(textarea, { target: { value: "My item description" } });
      fireEvent.click(screen.getByRole("button", { name: /submit claim/i }));

      await waitFor(() => {
        expect(mockToastSuccess).toHaveBeenCalledWith(
          "Claim submitted successfully. The item owner will review it.",
        );
      });
    });

    it("should clear textarea after successful submit", async () => {
      mockFetchWithCSRF.mockResolvedValue(
        mockResponse({ id: "claim-1" }, { status: 201 }),
      );

      render(<ClaimForm itemId="item-123" isOwner={false} />);
      const textarea = screen.getByPlaceholderText(
        /describe identifying features/i,
      );
      fireEvent.change(textarea, { target: { value: "My item description" } });
      fireEvent.click(screen.getByRole("button", { name: /submit claim/i }));

      await waitFor(() => {
        expect(textarea).toHaveValue("");
      });
    });

    it("should refresh router after successful submit", async () => {
      mockFetchWithCSRF.mockResolvedValue(
        mockResponse({ id: "claim-1" }, { status: 201 }),
      );

      render(<ClaimForm itemId="item-123" isOwner={false} />);
      const textarea = screen.getByPlaceholderText(
        /describe identifying features/i,
      );
      fireEvent.change(textarea, { target: { value: "My description here" } });
      fireEvent.click(screen.getByRole("button", { name: /submit claim/i }));

      await waitFor(() => {
        expect(mockRefresh).toHaveBeenCalled();
      });
    });

    it("should show error toast on failed submit", async () => {
      mockFetchWithCSRF.mockResolvedValue(
        mockResponse({ error: "Item not found" }, { status: 404 }),
      );

      render(<ClaimForm itemId="item-123" isOwner={false} />);
      const textarea = screen.getByPlaceholderText(
        /describe identifying features/i,
      );
      fireEvent.change(textarea, { target: { value: "My description here" } });
      fireEvent.click(screen.getByRole("button", { name: /submit claim/i }));

      await waitFor(() => {
        expect(mockToastError).toHaveBeenCalledWith("Item not found");
      });
    });

    it("should show general request failures in the shared toast", async () => {
      mockFetchWithCSRF.mockResolvedValue(
        mockResponse({ error: "Server error" }, { status: 500 }),
      );

      render(<ClaimForm itemId="item-123" isOwner={false} />);
      const textarea = screen.getByPlaceholderText(
        /describe identifying features/i,
      );
      fireEvent.change(textarea, { target: { value: "My description here" } });
      fireEvent.click(screen.getByRole("button", { name: /submit claim/i }));

      await waitFor(() => {
        expect(mockToastError).toHaveBeenCalledWith("Server error");
      });
      expect(screen.queryByText("Server error")).not.toBeInTheDocument();
    });

    it("should show loading state during submit", async () => {
      let resolveResponse: (value: any) => void;
      mockFetchWithCSRF.mockReturnValue(
        new Promise((resolve) => (resolveResponse = resolve)),
      );

      render(<ClaimForm itemId="item-123" isOwner={false} />);
      const textarea = screen.getByPlaceholderText(
        /describe identifying features/i,
      );
      fireEvent.change(textarea, { target: { value: "My description here" } });
      fireEvent.click(screen.getByRole("button", { name: /submit claim/i }));

      expect(screen.getByText("Submitting...")).toBeInTheDocument();
      expect(textarea).toBeDisabled();

      // Resolve to clean up
      resolveResponse!(mockResponse({}, { status: 201 }));
      await waitFor(() => {
        expect(screen.queryByText("Submitting...")).not.toBeInTheDocument();
      });
    });
  });
});
