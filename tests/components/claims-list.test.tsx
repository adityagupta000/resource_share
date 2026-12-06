import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ClaimsList } from "@/components/lost-and-found/claims-list";
import { ItemMessages } from "@/components/lost-and-found/item-messages";
import { ItemConversationProvider } from "@/components/lost-and-found/item-conversation-context";
import { fetchWithCSRF } from "@/lib/csrf";
import type { Claim } from "@/lib/types";

const mockRouterRefresh = jest.fn();
const mockFetchWithCSRF = jest.mocked(fetchWithCSRF);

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

const itemId = "item-1";
const ownerId = "owner-1";
const claimerId = "claimer-1";

function createProfile() {
  return {
    id: claimerId,
    name: "Requester",
    email: "requester@example.test",
    roll_number: null,
    semester: null,
    branch: null,
    role: "student" as const,
    profile_picture: null,
    reputation_score: 0,
    created_at: "2026-01-01T00:00:00.000Z",
    last_login: "2026-01-01T00:00:00.000Z",
  };
}

function createClaim(): Claim {
  return {
    id: "claim-1",
    item_id: itemId,
    claimer_id: claimerId,
    claim_status: "pending",
    claim_description: "A private identifying detail",
    claimed_at: "2026-01-01T00:00:00.000Z",
    resolved_at: null,
    conversation_opened_at: null,
    profiles: createProfile(),
  };
}

describe("ClaimsList", () => {
  beforeEach(() => {
    mockFetchWithCSRF.mockReset();
    mockRouterRefresh.mockReset();
  });

  it("selects and focuses a pending requester even when they have no messages", async () => {
    const claim = createClaim();
    render(
      <ItemConversationProvider>
        <div>
          <ClaimsList claims={[claim]} itemStatus="found" />
          <ItemMessages
            itemId={itemId}
            itemOwnerId={ownerId}
            itemOwnerName="Poster"
            messages={[]}
            claims={[claim]}
            itemStatus="found"
            userId={ownerId}
          />
        </div>
      </ItemConversationProvider>,
    );

    expect(screen.getByText(/\(1 pending\)/)).toBeInTheDocument();
    expect(screen.getAllByText("A private identifying detail")).toHaveLength(2);
    const messageButton = screen.getByRole("button", { name: "Message" });
    fireEvent.click(messageButton);

    const participantSelect = screen.getByRole("combobox", {
      name: "Conversation participant",
    });
    await waitFor(() => expect(participantSelect).toHaveTextContent("Requester"));
    const composer = screen.getByPlaceholderText(
      "Reply to this requester...",
    );
    await waitFor(() => expect(composer).toHaveFocus());
    expect(screen.getByText("No messages in this request yet. Reply to open the conversation."))
      .toBeInTheDocument();
  });

  it("requires explicit confirmation before closing an item for new requests", async () => {
    const claim = createClaim();
    mockFetchWithCSRF.mockResolvedValue(
      new Response(JSON.stringify({ ...claim, claim_status: "approved" }), {
        status: 200,
      }),
    );
    render(
      <ItemConversationProvider>
        <ClaimsList claims={[claim]} itemStatus="found" />
      </ItemConversationProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Approve claim" }));
    expect(
      screen.getByText(/closes the item to new requests and declines all other pending requests/i),
    ).toBeInTheDocument();
    expect(mockFetchWithCSRF).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Approve claim" }));
    await waitFor(() =>
      expect(mockFetchWithCSRF).toHaveBeenCalledWith(
        "/api/claims/claim-1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ action: "approve" }),
        }),
      ),
    );
  });
});
