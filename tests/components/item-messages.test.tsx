import { render, screen } from "@testing-library/react";
import { ItemMessages } from "@/components/lost-and-found/item-messages";
import type { ItemMessage } from "@/lib/types";

const mockRouterRefresh = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRouterRefresh }),
}));

jest.mock("@/lib/csrf", () => ({
  fetchWithCSRF: jest.fn(),
}));

jest.mock("sonner", () => ({
  toast: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

describe("ItemMessages rejected claimant view", () => {
  it("preserves thread history while hiding the send controls", () => {
    const message: ItemMessage = {
      id: "message-1",
      item_id: "item-1",
      sender_id: "owner-1",
      receiver_id: "claimer-1",
      message_text: "Existing conversation history",
      is_read: false,
      sent_at: new Date("2026-01-01T00:00:00.000Z").toISOString(),
    };

    render(
      <ItemMessages
        itemId="item-1"
        itemOwnerId="owner-1"
        itemOwnerName="Item owner"
        messages={[message]}
        userId="claimer-1"
        claimStatus="rejected"
      />,
    );

    expect(screen.getByText("Existing conversation history")).toBeInTheDocument();
    expect(
      screen.getByText(
        "This claim was not accepted. The conversation is read-only.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Send Message" }),
    ).not.toBeInTheDocument();
  });
});
