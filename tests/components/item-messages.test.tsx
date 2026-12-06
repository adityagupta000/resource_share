import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ItemMessages } from "@/components/lost-and-found/item-messages";
import { ItemConversationProvider } from "@/components/lost-and-found/item-conversation-context";
import { fetchWithCSRF } from "@/lib/csrf";
import { FORM_DRAFT_PREFIX } from "@/lib/form-drafts";
import type { Claim, ItemMessage } from "@/lib/types";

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
const claimantA = "claimant-a";
const claimantB = "claimant-b";

function createMessage(
  id: string,
  senderId: string,
  receiverId: string,
  messageText: string,
): ItemMessage {
  return {
    id,
    item_id: itemId,
    sender_id: senderId,
    receiver_id: receiverId,
    message_text: messageText,
    is_read: false,
    sent_at: new Date("2026-01-01T00:00:00.000Z").toISOString(),
  };
}

function createProfile(id: string, name: string) {
  return {
    id,
    name,
    email: `${id}@example.test`,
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

function createClaim(claimerId: string, name: string): Claim {
  return {
    id: `claim-${claimerId}`,
    item_id: itemId,
    claimer_id: claimerId,
    claim_status: "pending",
    claim_description: `Private note for ${name}`,
    claimed_at: "2026-01-01T00:00:00.000Z",
    resolved_at: null,
    conversation_opened_at: "2026-01-02T00:00:00.000Z",
    profiles: createProfile(claimerId, name),
  };
}

function renderWithProvider(element: React.ReactNode) {
  return render(<ItemConversationProvider>{element}</ItemConversationProvider>);
}

function renderOwnerMessages() {
  return renderWithProvider(
    <ItemMessages
      itemId={itemId}
      itemOwnerId={ownerId}
      itemOwnerName="Item owner"
      messages={[
        createMessage("message-a", claimantA, ownerId, "A's message"),
        createMessage("message-b", claimantB, ownerId, "B's message"),
      ]}
      claims={[
        createClaim(claimantA, "Claimant A"),
        createClaim(claimantB, "Claimant B"),
      ]}
      itemStatus="found"
      userId={ownerId}
    />,
  );
}

function draftStorageKey(participantId: string) {
  return `${FORM_DRAFT_PREFIX}user:${ownerId}:lost-item-message:${itemId}:${participantId}`;
}

function responseWith(body: unknown, status = 201): Response {
  return new Response(JSON.stringify(body), { status });
}

async function chooseParticipant(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  await user.click(
    screen.getByRole("combobox", { name: "Conversation participant" }),
  );
  await user.click(await screen.findByRole("option", { name }));
}

const originalHasPointerCapture = HTMLElement.prototype.hasPointerCapture;
const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;

describe("ItemMessages", () => {
  beforeAll(() => {
    HTMLElement.prototype.hasPointerCapture = () => false;
    HTMLElement.prototype.scrollIntoView = () => {};
  });

  afterAll(() => {
    HTMLElement.prototype.hasPointerCapture = originalHasPointerCapture;
    HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
  });

  beforeEach(() => {
    window.sessionStorage.clear();
    mockFetchWithCSRF.mockReset();
    mockRouterRefresh.mockReset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("shows only the active authorized request conversation", () => {
    renderOwnerMessages();

    expect(screen.getByText("Conversation with Claimant B")).toBeInTheDocument();
    expect(screen.getByText("B's message")).toBeInTheDocument();
    expect(screen.queryByText("A's message")).not.toBeInTheDocument();
    expect(screen.getByText("Private note for Claimant B")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Clear draft" }),
    ).not.toBeInTheDocument();
  });

  it("keeps unsent text scoped to each selected claimant without sending on switch", async () => {
    const user = userEvent.setup();
    renderOwnerMessages();

    const composer = () =>
      screen.getByPlaceholderText("Reply to this requester...");

    await chooseParticipant(user, "Claimant A");
    fireEvent.change(composer(), { target: { value: "Reply for A" } });

    await chooseParticipant(user, "Claimant B");
    await waitFor(() => expect(composer()).toHaveValue(""));
    expect(mockFetchWithCSRF).not.toHaveBeenCalled();

    fireEvent.change(composer(), { target: { value: "Reply for B" } });
    await waitFor(() =>
      expect(window.sessionStorage.getItem(draftStorageKey(claimantB))).toBe(
        JSON.stringify({ messageText: "Reply for B" }),
      ),
    );

    await chooseParticipant(user, "Claimant A");
    await waitFor(() => expect(composer()).toHaveValue("Reply for A"));

    await chooseParticipant(user, "Claimant B");
    await waitFor(() => expect(composer()).toHaveValue("Reply for B"));
    expect(mockFetchWithCSRF).not.toHaveBeenCalled();
  });

  it("restores a saved draft for a different claimant after switching", async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem(
      draftStorageKey(claimantB),
      JSON.stringify({ messageText: "Saved reply for B" }),
    );

    renderOwnerMessages();

    const composer = () =>
      screen.getByPlaceholderText("Reply to this requester...");

    await chooseParticipant(user, "Claimant A");
    fireEvent.change(composer(), { target: { value: "Reply for A" } });
    await chooseParticipant(user, "Claimant B");

    await waitFor(() => expect(composer()).toHaveValue("Saved reply for B"));
    expect(mockFetchWithCSRF).not.toHaveBeenCalled();
  });

  it("submits the active conversation and clears only a successful draft", async () => {
    const sentMessage = createMessage(
      "sent-b",
      ownerId,
      claimantB,
      "Reply for B",
    );
    mockFetchWithCSRF
      .mockResolvedValueOnce(responseWith({ message: sentMessage }))
      .mockResolvedValueOnce(responseWith({ error: "Temporary failure" }, 500));

    renderOwnerMessages();

    const composer = screen.getByPlaceholderText("Reply to this requester...");
    fireEvent.change(composer, { target: { value: "  Reply for B  " } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    await waitFor(() =>
      expect(mockFetchWithCSRF).toHaveBeenCalledWith(
        "/api/lost-items/messages",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            itemId,
            receiverId: claimantB,
            messageText: "Reply for B",
          }),
        }),
      ),
    );
    await waitFor(() =>
      expect(window.sessionStorage.getItem(draftStorageKey(claimantB))).toBeNull(),
    );
    expect(composer).toHaveValue("");

    fireEvent.change(composer, { target: { value: "Retry this reply" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    await waitFor(() => expect(mockFetchWithCSRF).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(window.sessionStorage.getItem(draftStorageKey(claimantB))).toBe(
        JSON.stringify({ messageText: "Retry this reply" }),
      ),
    );
    expect(composer).toHaveValue("Retry this reply");
  });

  it("preserves the newly selected draft when an earlier conversation send resolves", async () => {
    const user = userEvent.setup();
    let resolveSend!: (response: Response) => void;
    const pendingResponse = new Promise<Response>((resolve) => {
      resolveSend = resolve;
    });
    mockFetchWithCSRF.mockReturnValueOnce(pendingResponse);

    renderOwnerMessages();

    const composer = () =>
      screen.getByPlaceholderText("Reply to this requester...");

    await chooseParticipant(user, "Claimant A");
    fireEvent.change(composer(), { target: { value: "Reply for A" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    await waitFor(() => expect(mockFetchWithCSRF).toHaveBeenCalledTimes(1));
    await chooseParticipant(user, "Claimant B");
    fireEvent.change(composer(), { target: { value: "Reply for B" } });

    await waitFor(() =>
      expect(window.sessionStorage.getItem(draftStorageKey(claimantB))).toBe(
        JSON.stringify({ messageText: "Reply for B" }),
      ),
    );

    await act(async () => {
      resolveSend(
        responseWith({
          message: createMessage(
            "sent-a",
            ownerId,
            claimantA,
            "Reply for A",
          ),
        }),
      );
      await pendingResponse;
    });

    expect(composer()).toHaveValue("Reply for B");
    expect(window.sessionStorage.getItem(draftStorageKey(claimantB))).toBe(
      JSON.stringify({ messageText: "Reply for B" }),
    );
    expect(window.sessionStorage.getItem(draftStorageKey(claimantA))).toBeNull();
  });

  it("keeps an unopened request read-only for the requester", () => {
    renderWithProvider(
      <ItemMessages
        itemId={itemId}
        itemOwnerId={ownerId}
        itemOwnerName="Item owner"
        messages={[]}
        userId={claimantA}
        itemStatus="found"
        userClaim={{
          ...createClaim(claimantA, "Claimant A"),
          conversation_opened_at: null,
        }}
      />,
    );

    expect(
      screen.getByText("Waiting for the poster to reply before you can send messages."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Send message" }),
    ).not.toBeInTheDocument();
  });

  it("keeps authorized history readable for a declined requester but blocks writes", () => {
    renderWithProvider(
      <ItemMessages
        itemId={itemId}
        itemOwnerId={ownerId}
        itemOwnerName="Item owner"
        messages={[
          createMessage(
            "message-1",
            ownerId,
            claimantA,
            "Existing conversation history",
          ),
        ]}
        userId={claimantA}
        itemStatus="found"
        userClaim={{
          ...createClaim(claimantA, "Claimant A"),
          claim_status: "rejected",
        }}
      />,
    );

    expect(screen.getByText("Existing conversation history")).toBeInTheDocument();
    expect(
      screen.getByText("This request was declined. The conversation is read-only."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send message" })).not.toBeInTheDocument();
  });

  it("does not display historical messages without an authorized claimant selection", () => {
    renderWithProvider(
      <ItemMessages
        itemId={itemId}
        itemOwnerId={ownerId}
        itemOwnerName="Item owner"
        messages={[
          createMessage(
            "legacy",
            "unlisted-claimant",
            ownerId,
            "Legacy unassociated conversation",
          ),
        ]}
        claims={[]}
        itemStatus="found"
        userId={ownerId}
      />,
    );

    expect(
      screen.getByText(/Each request will have its own private conversation/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Legacy unassociated conversation"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Send message" }),
    ).not.toBeInTheDocument();
  });

  it("preserves the per-conversation message limit for an opened claimant", () => {
    renderWithProvider(
      <ItemMessages
        itemId={itemId}
        itemOwnerId={ownerId}
        itemOwnerName="Item owner"
        messages={[
          createMessage("claim-1", claimantA, ownerId, "First message"),
          createMessage("claim-2", claimantA, ownerId, "Second message"),
        ]}
        userId={claimantA}
        itemStatus="found"
        userClaim={createClaim(claimantA, "Claimant A")}
      />,
    );

    expect(screen.getByText("0 messages remaining")).toBeInTheDocument();
    expect(
      screen.getByText("You have reached the 2-message limit for this conversation."),
    ).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText("Send a message to the item poster..."),
    ).not.toBeInTheDocument();
  });
});
