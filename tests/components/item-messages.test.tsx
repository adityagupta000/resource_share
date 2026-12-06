import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ItemMessages } from "@/components/lost-and-found/item-messages";
import { fetchWithCSRF } from "@/lib/csrf";
import { FORM_DRAFT_PREFIX } from "@/lib/form-drafts";
import type { ItemMessage } from "@/lib/types";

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

function renderOwnerMessages() {
  return render(
    <ItemMessages
      itemId={itemId}
      itemOwnerId={ownerId}
      itemOwnerName="Item owner"
      messages={[
        createMessage("message-a", claimantA, ownerId, "A's message"),
        createMessage("message-b", claimantB, ownerId, "B's message"),
      ]}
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

describe("ItemMessages", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    mockFetchWithCSRF.mockReset();
    mockRouterRefresh.mockReset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("shows the owner inline in red with Messages in the same panel", () => {
    renderOwnerMessages();

    const postedBy = screen.getByRole("heading", {
      name: "Posted By: Item owner",
    });
    const panel = postedBy.closest('[data-slot="card"]');
    const messagesTitle = screen.getByText(
      (_content, element) => element?.getAttribute("data-slot") === "card-title",
    );

    expect(postedBy.querySelector("span")).toHaveClass("text-red-600");
    expect(panel).toContainElement(messagesTitle);
    expect(messagesTitle).toHaveTextContent("Messages (1)");
    expect(
      screen.queryByRole("button", { name: "Clear draft" }),
    ).not.toBeInTheDocument();
  });

  it("keeps unsent text scoped to each selected claimant without sending on switch", async () => {
    renderOwnerMessages();

    const participantSelect = screen.getByRole("combobox", {
      name: "Conversation participant",
    });
    const composer = () => screen.getByPlaceholderText("Reply to this claimer...");

    fireEvent.change(participantSelect, { target: { value: claimantA } });
    fireEvent.change(composer(), { target: { value: "Reply for A" } });

    fireEvent.change(participantSelect, { target: { value: claimantB } });
    await waitFor(() => expect(composer()).toHaveValue(""));
    expect(mockFetchWithCSRF).not.toHaveBeenCalled();

    fireEvent.change(composer(), { target: { value: "Reply for B" } });
    await waitFor(() =>
      expect(window.sessionStorage.getItem(draftStorageKey(claimantB))).toBe(
        JSON.stringify({ messageText: "Reply for B" }),
      ),
    );

    fireEvent.change(participantSelect, { target: { value: claimantA } });
    await waitFor(() => expect(composer()).toHaveValue("Reply for A"));

    fireEvent.change(participantSelect, { target: { value: claimantB } });
    await waitFor(() => expect(composer()).toHaveValue("Reply for B"));
    expect(mockFetchWithCSRF).not.toHaveBeenCalled();
  });

  it("restores a saved draft for a different claimant after switching", async () => {
    window.sessionStorage.setItem(
      draftStorageKey(claimantB),
      JSON.stringify({ messageText: "Saved reply for B" }),
    );

    renderOwnerMessages();

    const participantSelect = screen.getByRole("combobox", {
      name: "Conversation participant",
    });
    const composer = () => screen.getByPlaceholderText("Reply to this claimer...");

    fireEvent.change(participantSelect, { target: { value: claimantA } });
    fireEvent.change(composer(), { target: { value: "Reply for A" } });
    fireEvent.change(participantSelect, { target: { value: claimantB } });

    await waitFor(() => expect(composer()).toHaveValue("Saved reply for B"));
    expect(mockFetchWithCSRF).not.toHaveBeenCalled();
  });

  it("submits the active conversation and clears only a successful draft", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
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

    const composer = screen.getByPlaceholderText("Reply to this claimer...");
    fireEvent.change(composer, { target: { value: "  Reply for B  " } });
    fireEvent.click(screen.getByRole("button", { name: "Send Message" }));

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
    fireEvent.click(screen.getByRole("button", { name: "Send Message" }));

    await waitFor(() =>
      expect(mockFetchWithCSRF).toHaveBeenCalledTimes(2),
    );
    await waitFor(() =>
      expect(window.sessionStorage.getItem(draftStorageKey(claimantB))).toBe(
        JSON.stringify({ messageText: "Retry this reply" }),
      ),
    );
    expect(composer).toHaveValue("Retry this reply");
  });

  it("preserves the newly selected draft when an earlier conversation send resolves", async () => {
    let resolveSend!: (response: Response) => void;
    const pendingResponse = new Promise<Response>((resolve) => {
      resolveSend = resolve;
    });
    mockFetchWithCSRF.mockReturnValueOnce(pendingResponse);

    renderOwnerMessages();

    const participantSelect = screen.getByRole("combobox", {
      name: "Conversation participant",
    });
    const composer = () => screen.getByPlaceholderText("Reply to this claimer...");

    fireEvent.change(participantSelect, { target: { value: claimantA } });
    fireEvent.change(composer(), { target: { value: "Reply for A" } });
    fireEvent.click(screen.getByRole("button", { name: "Send Message" }));

    await waitFor(() => expect(mockFetchWithCSRF).toHaveBeenCalledTimes(1));
    fireEvent.change(participantSelect, { target: { value: claimantB } });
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

  it("preserves thread history while hiding send controls for a rejected claimant", () => {
    const message = createMessage(
      "message-1",
      ownerId,
      claimantA,
      "Existing conversation history",
    );

    render(
      <ItemMessages
        itemId={itemId}
        itemOwnerId={ownerId}
        itemOwnerName="Item owner"
        messages={[message]}
        userId={claimantA}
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

  it("keeps the per-conversation message limit for claimants", () => {
    render(
      <ItemMessages
        itemId={itemId}
        itemOwnerId={ownerId}
        itemOwnerName="Item owner"
        messages={[
          createMessage("claim-1", claimantA, ownerId, "First message"),
          createMessage("claim-2", claimantA, ownerId, "Second message"),
        ]}
        userId={claimantA}
        claimStatus="pending"
      />,
    );

    expect(screen.getByText("0 messages remaining")).toBeInTheDocument();
    expect(
      screen.getByText("You've reached the message limit (2 messages max per person)."),
    ).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText("Send a message to the item owner..."),
    ).not.toBeInTheDocument();
  });
});
