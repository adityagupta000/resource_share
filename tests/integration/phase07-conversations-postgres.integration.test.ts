/** @jest-environment node */

import { randomUUID } from "crypto";
import { Pool } from "pg";
import { NextRequest } from "next/server";
jest.mock("next/cache", () => ({
  revalidateTag: jest.fn(),
  revalidatePath: jest.fn(),
}));
import {
  generateJWT,
  getJWTExpirationDate,
  signOut,
} from "@/lib/auth/self-hosted";
import { closePool } from "@/lib/database/client";
import { POST as createLostItem } from "@/app/api/lost-items/route";
import { GET as getMessages, POST as postMessage } from "@/app/api/lost-items/messages/route";
import { POST as createClaim } from "@/app/api/claims/route";
import { PATCH as decideClaim } from "@/app/api/claims/[id]/route";
import { assertRequiredPostgresIntegration } from "./required-postgres-env";

assertRequiredPostgresIntegration("PHASE07_INTEGRATION_DB", [
  "DB_HOST",
  "DB_PORT",
  "DB_NAME",
  "DB_USER",
  "DB_PASSWORD",
]);
const enabled = process.env.PHASE07_INTEGRATION_DB === "true";
const describeIfEnabled = enabled ? describe : describe.skip;

describeIfEnabled("PostgreSQL lost-item conversations and claims", () => {
  const ownerPool = new Pool({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || "5432"),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  });
  const cookieName = process.env.SESSION_COOKIE_NAME || "campusconnect_session";
  const users = [
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
  ];
  const emails = users.map((id) => `phase07-${id}@example.test`);
  const tokens: string[] = [];
  const itemIds: string[] = [];

  function request(
    url: string,
    token: string,
    method = "GET",
    body?: unknown,
  ): NextRequest {
    const csrfToken = randomUUID();
    const req = new NextRequest(url, {
      method,
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(method === "GET" ? {} : { "x-csrf-token": csrfToken }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    Object.defineProperty(req, "cookies", {
      value: {
        get: (name: string) => {
          if (name === cookieName) return { value: token };
          if (name === "csrf_token") return { value: csrfToken };
          return undefined;
        },
      },
    });
    return req;
  }

  async function createItem(ownerToken: string, title: string) {
    const response = await createLostItem(
      request(
        "http://localhost/api/lost-items",
        ownerToken,
        "POST",
        {
          title,
          description: "Synthetic fixture for conversation access tests",
          category: "other",
          location: "Test campus",
          status: "lost",
        },
      ),
    );
    expect(response.status).toBe(201);
    const item = await response.json();
    itemIds.push(item.id);
    return item.id as string;
  }

  async function submitClaim(
    itemId: string,
    claimantToken: string,
    description: string,
  ) {
    const response = await createClaim(
      request(
        "http://localhost/api/claims",
        claimantToken,
        "POST",
        { item_id: itemId, claim_description: description },
      ),
    );
    expect(response.status).toBe(201);
    return response.json() as Promise<{ id: string; claim_status: string }>;
  }

  async function sendMessage(
    itemId: string,
    senderToken: string,
    receiverId: string,
    messageText: string,
  ) {
    return postMessage(
      request(
        "http://localhost/api/lost-items/messages",
        senderToken,
        "POST",
        { itemId, receiverId, messageText },
      ),
    );
  }

  async function reviewClaim(
    claimId: string,
    ownerToken: string,
    action: "approve" | "reject",
  ) {
    return decideClaim(
      request(
        `http://localhost/api/claims/${claimId}`,
        ownerToken,
        "PATCH",
        { action },
      ),
      { params: Promise.resolve({ id: claimId }) },
    );
  }

  beforeAll(async () => {
    if (
      !process.env.DB_HOST ||
      !process.env.DB_NAME ||
      !process.env.DB_USER ||
      !process.env.DB_PASSWORD ||
      !process.env.DB_APP_USER ||
      !process.env.DB_APP_PASSWORD ||
      !process.env.JWT_SECRET
    ) {
      throw new Error(
        "Phase 07 integration requires explicit disposable owner/app database credentials and JWT_SECRET.",
      );
    }

    for (let index = 0; index < users.length; index += 1) {
      const token = await generateJWT(users[index], emails[index]);
      tokens.push(token);
      await ownerPool.query(
        `INSERT INTO auth.users
         (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data)
         VALUES ($1, $2, 'disposable-test-hash', NOW(), $3)`,
        [
          users[index],
          emails[index],
          JSON.stringify({ name: `Phase 07 User ${index + 1}` }),
        ],
      );
      await ownerPool.query(
        `INSERT INTO auth.sessions (user_id, token, expires_at)
         VALUES ($1, $2, $3)`,
        [users[index], token, getJWTExpirationDate(token)],
      );
      if (index === 4 || index === 5) {
        await ownerPool.query(
          "UPDATE public.profiles SET role = $1 WHERE id = $2",
          [index === 4 ? "moderator" : "admin", users[index]],
        );
      }
    }
  });

  afterAll(async () => {
    try {
      await ownerPool.query(
        "DELETE FROM public.lost_items WHERE id = ANY($1::uuid[])",
        [itemIds],
      );
      await ownerPool.query("DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [
        users,
      ]);
    } finally {
      await closePool();
      await ownerPool.end();
    }
  });

  it("isolates two claimant threads and allows only one atomic approval", async () => {
    const [
      ownerToken,
      firstClaimerToken,
      secondClaimerToken,
      strangerToken,
      moderatorToken,
      adminToken,
    ] = tokens;
    const itemId = await createItem(ownerToken, `Phase 07 conversation ${randomUUID()}`);
    const firstClaim = await submitClaim(
      itemId,
      firstClaimerToken,
      "First claimant private claim detail",
    );
    const secondClaim = await submitClaim(
      itemId,
      secondClaimerToken,
      "Second claimant private claim detail",
    );

    const messageCountBeforeRetry = await ownerPool.query(
      "SELECT COUNT(*)::int AS count FROM public.item_messages WHERE item_id = $1",
      [itemId],
    );
    const duplicateClaim = await createClaim(
      request("http://localhost/api/claims", firstClaimerToken, "POST", {
        item_id: itemId,
        claim_description: "First claimant private claim detail",
      }),
    );
    expect(duplicateClaim.status).toBe(200);
    const retryState = await ownerPool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM public.claims WHERE item_id = $1) AS claims,
         (SELECT COUNT(*)::int FROM public.item_messages WHERE item_id = $1) AS messages`,
      [itemId],
    );
    expect(retryState.rows[0]).toEqual({
      claims: 2,
      messages: messageCountBeforeRetry.rows[0].count,
    });

    const unauthorizedDecisions = await Promise.all([
      reviewClaim(firstClaim.id, firstClaimerToken, "approve"),
      reviewClaim(firstClaim.id, strangerToken, "reject"),
      reviewClaim(firstClaim.id, moderatorToken, "approve"),
      reviewClaim(firstClaim.id, adminToken, "reject"),
    ]);
    expect(unauthorizedDecisions.map(({ status }) => status)).toEqual([
      403, 403, 403, 403,
    ]);
    const pendingState = await ownerPool.query(
      `SELECT claim_status FROM public.claims
       WHERE item_id = $1 ORDER BY claimer_id`,
      [itemId],
    );
    expect(pendingState.rows.map(({ claim_status }) => claim_status)).toEqual([
      "pending",
      "pending",
    ]);
    const stateAfterUnauthorizedDecisions = await ownerPool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM public.claims WHERE item_id = $1) AS claims,
         (SELECT COUNT(*)::int FROM public.item_messages WHERE item_id = $1) AS messages`,
      [itemId],
    );
    expect(stateAfterUnauthorizedDecisions.rows).toEqual(retryState.rows);

    const firstMessage = await sendMessage(
      itemId,
      firstClaimerToken,
      users[0],
      "first-claimer-private-message",
    );
    expect(firstMessage.status).toBe(201);
    const firstMessageId = (await firstMessage.json()).message.id as string;

    const [
      firstThread,
      secondThread,
      ownerThreads,
      strangerThread,
      moderatorThread,
      adminThread,
    ] =
      await Promise.all([
        getMessages(
          request(
            `http://localhost/api/lost-items/messages?itemId=${itemId}`,
            firstClaimerToken,
          ),
        ),
        getMessages(
          request(
            `http://localhost/api/lost-items/messages?itemId=${itemId}`,
            secondClaimerToken,
          ),
        ),
        getMessages(
          request(
            `http://localhost/api/lost-items/messages?itemId=${itemId}`,
            ownerToken,
          ),
        ),
        getMessages(
          request(
            `http://localhost/api/lost-items/messages?itemId=${itemId}`,
            strangerToken,
          ),
        ),
        getMessages(
          request(
            `http://localhost/api/lost-items/messages?itemId=${itemId}`,
            moderatorToken,
          ),
        ),
        getMessages(
          request(
            `http://localhost/api/lost-items/messages?itemId=${itemId}`,
            adminToken,
          ),
        ),
      ]);
    const firstThreadMessages = (await firstThread.json()).messages as {
      id: string;
      message_text: string;
    }[];
    const secondThreadMessages = (await secondThread.json()).messages as {
      message_text: string;
    }[];
    const ownerThreadMessages = (await ownerThreads.json()).messages as {
      id: string;
      message_text: string;
    }[];

    expect(firstThread.status).toBe(200);
    expect(firstThreadMessages.map(({ id }) => id)).toContain(firstMessageId);
    expect(firstThreadMessages.map(({ message_text }) => message_text)).not.toContain(
      'Claim submitted: "Second claimant private claim detail"',
    );
    expect(secondThread.status).toBe(200);
    expect(secondThreadMessages.map(({ message_text }) => message_text)).not.toContain(
      "first-claimer-private-message",
    );
    expect(ownerThreads.status).toBe(200);
    expect(ownerThreadMessages.map(({ id }) => id)).toEqual(
      expect.arrayContaining([firstMessageId]),
    );
    expect(strangerThread.status).toBe(404);
    expect(moderatorThread.status).toBe(404);
    expect(adminThread.status).toBe(404);

    const beforeUnauthorizedSends = await ownerPool.query(
      `SELECT li.message_count,
              (SELECT COUNT(*)::int FROM public.item_messages WHERE item_id = li.id) AS messages
       FROM public.lost_items li WHERE li.id = $1`,
      [itemId],
    );
    const unauthorizedSends = await Promise.all([
      sendMessage(
        itemId,
        strangerToken,
        users[0],
        "unrelated-message-must-not-persist",
      ),
      sendMessage(
        itemId,
        moderatorToken,
        users[0],
        "moderator-message-must-not-persist",
      ),
      sendMessage(
        itemId,
        adminToken,
        users[0],
        "admin-message-must-not-persist",
      ),
    ]);
    expect(unauthorizedSends.map(({ status }) => status)).toEqual([
      404, 404, 404,
    ]);
    const unauthorizedMessageCount = await ownerPool.query(
      `SELECT li.message_count,
              (SELECT COUNT(*)::int FROM public.item_messages WHERE item_id = li.id) AS messages,
              (SELECT COUNT(*)::int FROM public.item_messages
               WHERE item_id = li.id
                 AND message_text = ANY($2::text[])) AS unauthorized
       FROM public.lost_items li WHERE li.id = $1`,
      [
        itemId,
        [
          "unrelated-message-must-not-persist",
          "moderator-message-must-not-persist",
          "admin-message-must-not-persist",
        ],
      ],
    );
    expect(unauthorizedMessageCount.rows[0]).toMatchObject({
      message_count: beforeUnauthorizedSends.rows[0].message_count,
      messages: beforeUnauthorizedSends.rows[0].messages,
      unauthorized: 0,
    });

    const raceMessageText = "second-claimer-private-message";
    const [decisions, raceMessage] = await Promise.all([
      Promise.all([
        reviewClaim(firstClaim.id, ownerToken, "approve"),
        reviewClaim(secondClaim.id, ownerToken, "approve"),
      ]),
      sendMessage(itemId, secondClaimerToken, users[0], raceMessageText),
    ]);
    expect(decisions.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect([201, 409]).toContain(raceMessage.status);

    const finalState = await ownerPool.query(
      `SELECT li.status, li.claimed_at IS NOT NULL AS has_claimed_at,
              c.id AS claim_id, c.claimer_id, c.claim_status,
              c.resolved_at IS NOT NULL AS is_resolved
       FROM public.lost_items li
       JOIN public.claims c ON c.item_id = li.id
       WHERE li.id = $1
       ORDER BY c.claimer_id`,
      [itemId],
    );
    expect(finalState.rows).toHaveLength(2);
    expect(finalState.rows.map(({ claim_status }) => claim_status).sort()).toEqual([
      "approved",
      "rejected",
    ]);
    expect(
      finalState.rows.every(
        ({ status, has_claimed_at, is_resolved }) =>
          status === "claimed" && has_claimed_at && is_resolved,
      ),
    ).toBe(true);

    const approvedClaim = finalState.rows.find(
      ({ claim_status }) => claim_status === "approved",
    );
    const rejectedClaim = finalState.rows.find(
      ({ claim_status }) => claim_status === "rejected",
    );
    expect(approvedClaim).toBeDefined();
    expect(rejectedClaim).toBeDefined();

    const raceMessageState = await ownerPool.query(
      `SELECT COUNT(*)::int AS count FROM public.item_messages
       WHERE item_id = $1 AND message_text = $2`,
      [itemId, raceMessageText],
    );
    expect(raceMessageState.rows[0].count).toBe(
      raceMessage.status === 201 ? 1 : 0,
    );

    const losingClaim = rejectedClaim!;
    const rejectionNotice = await ownerPool.query(
      `SELECT COUNT(*)::int AS count FROM public.item_messages
       WHERE item_id = $1 AND receiver_id = $2
         AND message_text LIKE 'Your claim for % was not approved because another claimant was selected.'`,
      [itemId, losingClaim.claimer_id],
    );
    expect(rejectionNotice.rows[0].count).toBe(1);

    const rejectedToken =
      losingClaim.claimer_id === users[1]
        ? firstClaimerToken
        : secondClaimerToken;
    const rejectedThread = await getMessages(
      request(
        `http://localhost/api/lost-items/messages?itemId=${itemId}`,
        rejectedToken,
      ),
    );
    expect(rejectedThread.status).toBe(200);
    const rejectedMessages = (await rejectedThread.json()).messages as {
      message_text: string;
    }[];
    expect(rejectedMessages.map(({ message_text }) => message_text)).toEqual(
      expect.arrayContaining([
        `Claim submitted: "${
          losingClaim.claimer_id === users[1]
            ? "First claimant private claim detail"
            : "Second claimant private claim detail"
        }"`,
        expect.stringContaining(
          "was not approved because another claimant was selected.",
        ),
      ]),
    );

    const beforeRejectedSend = await ownerPool.query(
      `SELECT li.message_count,
              (SELECT COUNT(*)::int FROM public.item_messages WHERE item_id = li.id) AS messages
       FROM public.lost_items li WHERE li.id = $1`,
      [itemId],
    );
    const rejectedSend = await sendMessage(
      itemId,
      rejectedToken,
      users[0],
      "post-rejection-message-must-not-persist",
    );
    expect(rejectedSend.status).toBe(409);
    const afterRejectedSend = await ownerPool.query(
      `SELECT li.message_count,
              (SELECT COUNT(*)::int FROM public.item_messages WHERE item_id = li.id) AS messages
       FROM public.lost_items li WHERE li.id = $1`,
      [itemId],
    );
    expect(afterRejectedSend.rows).toEqual(beforeRejectedSend.rows);
    await expect(
      ownerPool.query(
        `INSERT INTO public.item_messages
         (item_id, sender_id, receiver_id, message_text)
         VALUES ($1, $2, $3, $4)`,
        [
          itemId,
          losingClaim.claimer_id,
          users[0],
          "legacy-route-message-must-not-persist",
        ],
      ),
    ).rejects.toThrow("CONVERSATION_CLOSED");
    const afterLegacySend = await ownerPool.query(
      `SELECT li.message_count,
              (SELECT COUNT(*)::int FROM public.item_messages WHERE item_id = li.id) AS messages
       FROM public.lost_items li WHERE li.id = $1`,
      [itemId],
    );
    expect(afterLegacySend.rows).toEqual(afterRejectedSend.rows);

    const approvedClaimId = approvedClaim!.claim_id as string;
    const retry = await reviewClaim(approvedClaimId, ownerToken, "approve");
    expect(retry.status).toBe(200);
    const decisionMessageCount = await ownerPool.query(
      `SELECT COUNT(*)::int AS count FROM public.item_messages
       WHERE item_id = $1
         AND (message_text LIKE 'Your claim for % has been approved.%'
              OR message_text LIKE 'Your claim for % was not approved because another claimant was selected.%')`,
      [itemId],
    );
    expect(decisionMessageCount.rows[0].count).toBe(2);

    const stateBeforeRevocation = await ownerPool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM public.claims WHERE item_id = $1) AS claims,
         (SELECT COUNT(*)::int FROM public.item_messages WHERE item_id = $1) AS messages`,
      [itemId],
    );
    await signOut(strangerToken);
    const revokedMessage = await sendMessage(
      itemId,
      strangerToken,
      users[0],
      "revoked-session-message-must-not-persist",
    );
    const revokedDecision = await reviewClaim(
      approvedClaimId,
      strangerToken,
      "reject",
    );
    expect(revokedMessage.status).toBe(401);
    expect(revokedDecision.status).toBe(401);
    const revokedRead = await getMessages(
      request(
        `http://localhost/api/lost-items/messages?itemId=${itemId}`,
        strangerToken,
      ),
    );
    expect(revokedRead.status).toBe(401);
    const revokedState = await ownerPool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM public.claims WHERE item_id = $1) AS claims,
         (SELECT COUNT(*)::int FROM public.item_messages WHERE item_id = $1) AS messages`,
      [itemId],
    );
    expect(revokedState.rows).toEqual(stateBeforeRevocation.rows);
  });

  it("keeps the winning claimant's thread readable and permits messaging after approval", async () => {
    const [ownerToken, claimerToken] = tokens;
    const title = `Phase 07 winning thread ${randomUUID()}`;
    const itemId = await createItem(
      ownerToken,
      title,
    );
    const claim = await submitClaim(
      itemId,
      claimerToken,
      "Winning claimant's item details",
    );

    const approval = await reviewClaim(claim.id, ownerToken, "approve");
    expect(approval.status).toBe(200);

    const thread = await getMessages(
      request(
        `http://localhost/api/lost-items/messages?itemId=${itemId}`,
        claimerToken,
      ),
    );
    expect(thread.status).toBe(200);
    const messages = (await thread.json()).messages as {
      message_text: string;
    }[];
    expect(messages.map(({ message_text }) => message_text)).toContain(
      `Your claim for "${title}" has been approved.`,
    );

    const send = await sendMessage(
      itemId,
      claimerToken,
      users[0],
      "winning-claimant-message-after-approval",
    );
    expect(send.status).toBe(201);
  });

  it("resolves pending claims and claims the item for legacy database approvals", async () => {
    const [ownerToken, firstClaimerToken, secondClaimerToken] = tokens;
    const itemId = await createItem(
      ownerToken,
      `Phase 07 legacy decision ${randomUUID()}`,
    );
    const winner = await submitClaim(
      itemId,
      firstClaimerToken,
      "Legacy winner fixture",
    );
    const loser = await submitClaim(
      itemId,
      secondClaimerToken,
      "Legacy pending fixture",
    );

    await ownerPool.query(
      `UPDATE public.claims
       SET claim_status = 'approved', resolved_at = NOW()
       WHERE id = $1`,
      [winner.id],
    );

    const state = await ownerPool.query(
      `SELECT li.status, li.claimed_at IS NOT NULL AS has_claimed_at,
              c.id, c.claim_status, c.resolved_at IS NOT NULL AS is_resolved
       FROM public.lost_items li
       JOIN public.claims c ON c.item_id = li.id
       WHERE li.id = $1
       ORDER BY c.claimer_id`,
      [itemId],
    );
    expect(state.rows).toHaveLength(2);
    expect(state.rows.every(
      ({ status, has_claimed_at, is_resolved }) =>
        status === "claimed" && has_claimed_at && is_resolved,
    )).toBe(true);
    expect(
      state.rows.find(({ id }) => id === winner.id)?.claim_status,
    ).toBe("approved");
    expect(
      state.rows.find(({ id }) => id === loser.id)?.claim_status,
    ).toBe("rejected");
  });

  it("rejects new messages from losing claimants while preserving both conversations", async () => {
    const [ownerToken, firstClaimerToken, secondClaimerToken] = tokens;
    const title = `Phase 07 losing claimant ${randomUUID()}`;
    const itemId = await createItem(
      ownerToken,
      title,
    );
    const firstClaim = await submitClaim(
      itemId,
      firstClaimerToken,
      "First claimant ownership details",
    );
    await submitClaim(
      itemId,
      secondClaimerToken,
      "Second claimant ownership details",
    );

    const approval = await reviewClaim(firstClaim.id, ownerToken, "approve");
    expect(approval.status).toBe(200);

    const finalState = await ownerPool.query(
      `SELECT li.status, li.claimed_at IS NOT NULL AS has_claimed_at,
              c.id, c.claimer_id, c.claim_status
       FROM public.lost_items li
       JOIN public.claims c ON c.item_id = li.id
       WHERE li.id = $1
       ORDER BY c.claimer_id`,
      [itemId],
    );
    expect(finalState.rows).toHaveLength(2);
    expect(finalState.rows.map(({ claim_status }) => claim_status).sort()).toEqual([
      "approved",
      "rejected",
    ]);
    expect(
      finalState.rows.every(
        ({ status, has_claimed_at }) =>
          status === "claimed" && has_claimed_at,
      ),
    ).toBe(true);

    const losingClaim = finalState.rows.find(
      ({ claim_status }) => claim_status === "rejected",
    );
    const winningClaim = finalState.rows.find(
      ({ claim_status }) => claim_status === "approved",
    );
    expect(losingClaim).toBeDefined();
    expect(winningClaim).toBeDefined();
    const losingToken =
      losingClaim!.claimer_id === users[1]
        ? firstClaimerToken
        : secondClaimerToken;
    const winningToken =
      winningClaim!.claimer_id === users[1]
        ? firstClaimerToken
        : secondClaimerToken;

    const rejectionNotice = await ownerPool.query(
      `SELECT COUNT(*)::int AS count
       FROM public.item_messages
       WHERE item_id = $1
         AND receiver_id = $2
         AND message_text LIKE 'Your claim for % was not approved because another claimant was selected.'`,
      [itemId, losingClaim!.claimer_id],
    );
    expect(rejectionNotice.rows[0].count).toBe(1);

    const losingThread = await getMessages(
      request(
        `http://localhost/api/lost-items/messages?itemId=${itemId}`,
        losingToken,
      ),
    );
    expect(losingThread.status).toBe(200);
    const losingMessages = (await losingThread.json()).messages as {
      message_text: string;
    }[];
    expect(losingMessages.map(({ message_text }) => message_text)).toEqual(
      expect.arrayContaining([
        `Your claim for "${title}" was not approved because another claimant was selected.`,
      ]),
    );

    const beforeRejectedSend = await ownerPool.query(
      `SELECT li.message_count,
              (SELECT COUNT(*)::int FROM public.item_messages WHERE item_id = li.id) AS messages
       FROM public.lost_items li
       WHERE li.id = $1`,
      [itemId],
    );
    const rejectedSend = await sendMessage(
      itemId,
      losingToken,
      users[0],
      "post-rejection-message-must-not-persist",
    );
    expect(rejectedSend.status).toBe(409);
    await expect(
      ownerPool.query(
        `INSERT INTO public.item_messages
         (item_id, sender_id, receiver_id, message_text)
         VALUES ($1, $2, $3, $4)`,
        [
          itemId,
          losingClaim!.claimer_id,
          users[0],
          "direct-database-message-must-not-persist",
        ],
      ),
    ).rejects.toThrow("CONVERSATION_CLOSED");
    const afterRejectedSend = await ownerPool.query(
      `SELECT li.message_count,
              (SELECT COUNT(*)::int FROM public.item_messages WHERE item_id = li.id) AS messages
       FROM public.lost_items li
       WHERE li.id = $1`,
      [itemId],
    );
    expect(afterRejectedSend.rows).toEqual(beforeRejectedSend.rows);

    const winningThread = await getMessages(
      request(
        `http://localhost/api/lost-items/messages?itemId=${itemId}`,
        winningToken,
      ),
    );
    expect(winningThread.status).toBe(200);
    const winningSend = await sendMessage(
      itemId,
      winningToken,
      users[0],
      "winning-claimant-message-after-approval",
    );
    expect(winningSend.status).toBe(201);
  });

  it("enforces winner and expiry state for direct database approvals", async () => {
    const [ownerToken, firstClaimerToken, secondClaimerToken] = tokens;
    const itemId = await createItem(
      ownerToken,
      `Phase 07 direct approval ${randomUUID()}`,
    );
    const winner = await submitClaim(
      itemId,
      firstClaimerToken,
      "Direct approval winning claim",
    );
    const pendingLoser = await submitClaim(
      itemId,
      secondClaimerToken,
      "Direct approval pending claim",
    );

    await ownerPool.query(
      `UPDATE public.claims
       SET claim_status = 'approved', resolved_at = NOW()
       WHERE id = $1`,
      [winner.id],
    );
    const winnerState = await ownerPool.query(
      `SELECT li.status, li.claimed_at IS NOT NULL AS has_claimed_at,
              c.claim_status
       FROM public.lost_items li
       JOIN public.claims c ON c.item_id = li.id
       WHERE li.id = $1
       ORDER BY c.claimer_id`,
      [itemId],
    );
    expect(winnerState.rows).toHaveLength(2);
    expect(winnerState.rows.every(
      ({ status, has_claimed_at }) =>
        status === "claimed" && has_claimed_at,
    )).toBe(true);
    expect(winnerState.rows.map(({ claim_status }) => claim_status).sort()).toEqual([
      "approved",
      "rejected",
    ]);
    await expect(
      ownerPool.query(
        `UPDATE public.claims
         SET claim_status = 'approved', resolved_at = NOW()
         WHERE id = $1`,
        [pendingLoser.id],
      ),
    ).rejects.toThrow();
    const rejectedAfterRetry = await ownerPool.query(
      `SELECT claim_status FROM public.claims WHERE id = $1`,
      [pendingLoser.id],
    );
    expect(rejectedAfterRetry.rows[0].claim_status).toBe("rejected");

    const expiredItemId = await createItem(
      ownerToken,
      `Phase 07 expired approval ${randomUUID()}`,
    );
    const expiredClaim = await submitClaim(
      expiredItemId,
      firstClaimerToken,
      "Claim for expired item state",
    );
    await ownerPool.query(
      `UPDATE public.lost_items
       SET expires_at = NOW() - INTERVAL '1 minute'
       WHERE id = $1`,
      [expiredItemId],
    );
    await expect(
      ownerPool.query(
        `UPDATE public.claims
         SET claim_status = 'approved', resolved_at = NOW()
         WHERE id = $1`,
        [expiredClaim.id],
      ),
    ).rejects.toThrow("ITEM_EXPIRED");
    const expiredState = await ownerPool.query(
      `SELECT claim_status FROM public.claims WHERE id = $1`,
      [expiredClaim.id],
    );
    expect(expiredState.rows[0].claim_status).toBe("pending");
  });

  it("leaves expired decisions unchanged and rolls back a failed notification insert", async () => {
    const [ownerToken, firstClaimerToken] = tokens;
    const expiredItemId = await createItem(ownerToken, `Phase 07 expired ${randomUUID()}`);
    const expiredClaim = await submitClaim(
      expiredItemId,
      firstClaimerToken,
      "Claim before item expiration",
    );
    await ownerPool.query(
      "UPDATE public.lost_items SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1",
      [expiredItemId],
    );
    const expiredClaimantThread = await getMessages(
      request(
        `http://localhost/api/lost-items/messages?itemId=${expiredItemId}`,
        firstClaimerToken,
      ),
    );
    const expiredOwnerThread = await getMessages(
      request(
        `http://localhost/api/lost-items/messages?itemId=${expiredItemId}`,
        ownerToken,
      ),
    );
    expect(expiredClaimantThread.status).toBe(404);
    expect(expiredOwnerThread.status).toBe(200);
    const expiredMessageCount = await ownerPool.query(
      "SELECT COUNT(*)::int AS count FROM public.item_messages WHERE item_id = $1",
      [expiredItemId],
    );
    const expiredSend = await sendMessage(
      expiredItemId,
      firstClaimerToken,
      users[0],
      "expired-conversation-message-must-not-persist",
    );
    expect(expiredSend.status).toBe(409);
    const afterExpiredSendCount = await ownerPool.query(
      "SELECT COUNT(*)::int AS count FROM public.item_messages WHERE item_id = $1",
      [expiredItemId],
    );
    expect(afterExpiredSendCount.rows).toEqual(expiredMessageCount.rows);

    const expiredDecision = await reviewClaim(
      expiredClaim.id,
      ownerToken,
      "reject",
    );
    expect(expiredDecision.status).toBe(409);
    const unchanged = await ownerPool.query(
      `SELECT li.status, c.claim_status
       FROM public.lost_items li
       JOIN public.claims c ON c.item_id = li.id
       WHERE li.id = $1`,
      [expiredItemId],
    );
    expect(unchanged.rows).toEqual([{ status: "lost", claim_status: "pending" }]);

    const rollbackItemId = await createItem(
      ownerToken,
      `Phase 07 rollback ${randomUUID()}`,
    );
    const rollbackClaim = await submitClaim(
      rollbackItemId,
      firstClaimerToken,
      "Claim for rollback fixture",
    );

    await ownerPool.query(`
      CREATE OR REPLACE FUNCTION public.phase07_fail_decision_message()
      RETURNS TRIGGER LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.message_text LIKE 'Your claim for % has been approved.%' THEN
          RAISE EXCEPTION 'synthetic Phase 07 notification failure';
        END IF;
        RETURN NEW;
      END;
      $$;
      DROP TRIGGER IF EXISTS phase07_fail_decision_message ON public.item_messages;
      CREATE TRIGGER phase07_fail_decision_message
      BEFORE INSERT ON public.item_messages
      FOR EACH ROW EXECUTE FUNCTION public.phase07_fail_decision_message();
    `);
    try {
      const failedDecision = await reviewClaim(
        rollbackClaim.id,
        ownerToken,
        "approve",
      );
      expect(failedDecision.status).toBe(500);
    } finally {
      await ownerPool.query(
        "DROP TRIGGER IF EXISTS phase07_fail_decision_message ON public.item_messages",
      );
      await ownerPool.query(
        "DROP FUNCTION IF EXISTS public.phase07_fail_decision_message()",
      );
    }

    const rolledBack = await ownerPool.query(
      `SELECT li.status, c.claim_status,
              COUNT(DISTINCT im.id) FILTER (
                WHERE im.message_text LIKE 'Your claim for % has been approved.%'
              )::int AS decision_messages
       FROM public.lost_items li
       JOIN public.claims c ON c.item_id = li.id
       LEFT JOIN public.item_messages im ON im.item_id = li.id
       WHERE li.id = $1
       GROUP BY li.status, c.claim_status`,
      [rollbackItemId],
    );
    expect(rolledBack.rows).toEqual([
      { status: "lost", claim_status: "pending", decision_messages: 0 },
    ]);
  });
});
