/** @jest-environment node */

import { randomUUID } from "crypto";
import { readFileSync } from "fs";
import { resolve } from "path";
import { Pool } from "pg";
import { NextRequest } from "next/server";
jest.mock("next/cache", () => ({
  revalidateTag: jest.fn(),
  revalidatePath: jest.fn(),
}));
import {
  digestAuthToken,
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
  const appPool = new Pool({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || "5432"),
    database: process.env.DB_NAME,
    user: process.env.DB_APP_USER,
    password: process.env.DB_APP_PASSWORD,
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
        [users[index], digestAuthToken(token), getJWTExpirationDate(token)],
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
      await appPool.end();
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
    const itemBeforeRequests = await ownerPool.query(
      "SELECT status, expires_at FROM public.lost_items WHERE id = $1",
      [itemId],
    );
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
    expect(messageCountBeforeRetry.rows[0].count).toBe(0);
    const itemAfterRequests = await ownerPool.query(
      "SELECT status, expires_at FROM public.lost_items WHERE id = $1",
      [itemId],
    );
    expect(itemAfterRequests.rows).toEqual(itemBeforeRequests.rows);

    const unopenedAttempts = await Promise.all([
      sendMessage(
        itemId,
        firstClaimerToken,
        users[0],
        "first-claimer-before-opening",
      ),
      sendMessage(
        itemId,
        secondClaimerToken,
        users[0],
        "second-claimer-before-opening",
      ),
    ]);
    expect(unopenedAttempts.map(({ status }) => status)).toEqual([409, 409]);
    await expect(
      appPool.query(
        `INSERT INTO public.item_messages
         (item_id, sender_id, receiver_id, message_text)
         VALUES ($1, $2, $3, $4)`,
        [itemId, users[1], users[0], "direct-app-role-before-opening"],
      ),
    ).rejects.toThrow("CONVERSATION_CLOSED");
    const noPrematureMessages = await ownerPool.query(
      "SELECT COUNT(*)::int AS count FROM public.item_messages WHERE item_id = $1",
      [itemId],
    );
    expect(noPrematureMessages.rows[0].count).toBe(0);

    const openedB = await sendMessage(
      itemId,
      ownerToken,
      users[2],
      "Owner opens B's conversation",
    );
    const openedA = await sendMessage(
      itemId,
      ownerToken,
      users[1],
      "Owner opens A's conversation",
    );
    expect([openedA.status, openedB.status]).toEqual([201, 201]);
    const openedClaims = await ownerPool.query(
      `SELECT claimer_id, conversation_opened_at
       FROM public.claims WHERE item_id = $1`,
      [itemId],
    );
    expect(openedClaims.rows.every(
      ({ conversation_opened_at }) => conversation_opened_at !== null,
    )).toBe(true);
    const stateAfterOpeners = await ownerPool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM public.claims WHERE item_id = $1) AS claims,
         (SELECT COUNT(*)::int FROM public.item_messages WHERE item_id = $1) AS messages`,
      [itemId],
    );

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
    expect(stateAfterUnauthorizedDecisions.rows).toEqual(stateAfterOpeners.rows);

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
      "Owner opens B's conversation",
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
    expect(rejectedMessages.map(({ message_text }) => message_text)).not.toContain(
      "Claim submitted: \"First claimant private claim detail\"",
    );
    expect(rejectedMessages.map(({ message_text }) => message_text)).not.toEqual(
      expect.arrayContaining([
        expect.stringContaining("was not approved because another claimant was selected."),
      ]),
    );
    expect(
      rejectedMessages.some(({ message_text }) =>
        message_text.startsWith("Owner opens "),
      ),
    ).toBe(true);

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
      appPool.query(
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
              OR message_text LIKE 'Your claim for % was not approved.%')`,
      [itemId],
    );
    expect(decisionMessageCount.rows[0].count).toBe(0);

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

    const opened = await sendMessage(
      itemId,
      ownerToken,
      users[1],
      "Owner opens the winning conversation",
    );
    expect(opened.status).toBe(201);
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
      "Owner opens the winning conversation",
    );
    expect(messages.map(({ message_text }) => message_text)).not.toContain(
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

  it("declines one request without closing another request on the same item", async () => {
    const [ownerToken, firstClaimerToken, secondClaimerToken] = tokens;
    const itemId = await createItem(
      ownerToken,
      `Phase 07 independent decline ${randomUUID()}`,
    );
    const firstClaim = await submitClaim(
      itemId,
      firstClaimerToken,
      "First request to decline",
    );
    await submitClaim(
      itemId,
      secondClaimerToken,
      "Second request stays eligible",
    );
    const beforeDecision = await ownerPool.query(
      "SELECT status, expires_at FROM public.lost_items WHERE id = $1",
      [itemId],
    );

    const decline = await reviewClaim(firstClaim.id, ownerToken, "reject");
    expect(decline.status).toBe(200);
    const afterDecision = await ownerPool.query(
      `SELECT li.status, li.expires_at, c.claimer_id, c.claim_status
       FROM public.lost_items li
       JOIN public.claims c ON c.item_id = li.id
       WHERE li.id = $1 ORDER BY c.claimer_id`,
      [itemId],
    );
    expect(afterDecision.rows.map(({ status, expires_at }) => ({
      status,
      expires_at,
    }))).toEqual([
      { ...beforeDecision.rows[0], status: "lost" },
      { ...beforeDecision.rows[0], status: "lost" },
    ]);
    expect(
      afterDecision.rows.find(({ claimer_id }) => claimer_id === users[1])
        ?.claim_status,
    ).toBe("rejected");
    expect(
      afterDecision.rows.find(({ claimer_id }) => claimer_id === users[2])
        ?.claim_status,
    ).toBe("pending");

    const ownerReply = await sendMessage(
      itemId,
      ownerToken,
      users[2],
      "Opening the still-pending request",
    );
    expect(ownerReply.status).toBe(201);
    expect(
      (
        await sendMessage(
          itemId,
          firstClaimerToken,
          users[0],
          "Declined request write",
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await sendMessage(
          itemId,
          secondClaimerToken,
          users[0],
          "Still-eligible request reply",
        )
      ).status,
    ).toBe(201);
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
    const beforePosterReply = await sendMessage(
      itemId,
      firstClaimerToken,
      users[0],
      "Approved request still unopened",
    );
    expect(beforePosterReply.status).toBe(409);
    const posterReply = await sendMessage(
      itemId,
      ownerToken,
      users[1],
      "Owner opens an approved request",
    );
    expect(posterReply.status).toBe(201);
    const requesterReply = await sendMessage(
      itemId,
      firstClaimerToken,
      users[0],
      "Approved requester reply after opening",
    );
    expect(requesterReply.status).toBe(201);
    const secondRequesterReply = await sendMessage(
      itemId,
      firstClaimerToken,
      users[0],
      "Approved requester second reply",
    );
    expect(secondRequesterReply.status).toBe(201);
    const thirdRequesterReply = await sendMessage(
      itemId,
      firstClaimerToken,
      users[0],
      "Approved requester third reply",
    );
    expect(thirdRequesterReply.status).toBe(500);
    const requesterMessageCount = await ownerPool.query(
      `SELECT COUNT(*)::int AS count
       FROM public.item_messages
       WHERE item_id = $1 AND sender_id = $2`,
      [itemId, users[1]],
    );
    expect(requesterMessageCount.rows[0].count).toBe(2);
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

    const openFirst = await sendMessage(
      itemId,
      ownerToken,
      users[1],
      "Owner opens first losing-test conversation",
    );
    const openSecond = await sendMessage(
      itemId,
      ownerToken,
      users[2],
      "Owner opens second losing-test conversation",
    );
    expect([openFirst.status, openSecond.status]).toEqual([201, 201]);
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
    expect(rejectionNotice.rows[0].count).toBe(0);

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
    expect(losingMessages.map(({ message_text }) => message_text)).toContain(
      losingClaim!.claimer_id === users[1]
        ? "Owner opens first losing-test conversation"
        : "Owner opens second losing-test conversation",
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
      appPool.query(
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

  it("leaves expired decisions unchanged and rolls back a failed first reply", async () => {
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

    const openingItemId = await createItem(
      ownerToken,
      `Phase 07 first reply rollback ${randomUUID()}`,
    );
    const openingClaim = await submitClaim(
      openingItemId,
      firstClaimerToken,
      "Claim for first reply rollback fixture",
    );

    await ownerPool.query(`
      CREATE OR REPLACE FUNCTION public.phase07_fail_first_reply()
      RETURNS TRIGGER LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.message_text = 'synthetic failed first reply' THEN
          RAISE EXCEPTION 'synthetic Phase 07 first reply failure';
        END IF;
        RETURN NEW;
      END;
      $$;
      DROP TRIGGER IF EXISTS phase07_fail_first_reply ON public.item_messages;
      CREATE TRIGGER phase07_fail_first_reply
      BEFORE INSERT ON public.item_messages
      FOR EACH ROW EXECUTE FUNCTION public.phase07_fail_first_reply();
    `);
    try {
      const failedReply = await sendMessage(
        openingItemId,
        ownerToken,
        users[1],
        "synthetic failed first reply",
      );
      expect(failedReply.status).toBe(500);
    } finally {
      await ownerPool.query(
        "DROP TRIGGER IF EXISTS phase07_fail_first_reply ON public.item_messages",
      );
      await ownerPool.query(
        "DROP FUNCTION IF EXISTS public.phase07_fail_first_reply()",
      );
    }

    const failedReplyState = await ownerPool.query(
      `SELECT c.conversation_opened_at,
              (SELECT COUNT(*)::int FROM public.item_messages
               WHERE item_id = c.item_id) AS message_count
       FROM public.claims c WHERE c.id = $1`,
      [openingClaim.id],
    );
    expect(failedReplyState.rows).toEqual([
      { conversation_opened_at: null, message_count: 0 },
    ]);

    const successfulReply = await sendMessage(
      openingItemId,
      ownerToken,
      users[1],
      "Owner's first successful reply",
    );
    expect(successfulReply.status).toBe(201);
    await expect(
      appPool.query(
        `INSERT INTO public.item_messages
         (item_id, sender_id, receiver_id, message_text)
         VALUES ($1, $2, $3, $4)`,
        [openingItemId, users[1], users[0], "App-role reply after opening"],
      ),
    ).resolves.toMatchObject({ rowCount: 1 });
    const openedAfterReply = await ownerPool.query(
      `SELECT c.conversation_opened_at,
              (SELECT COUNT(*)::int FROM public.item_messages
               WHERE item_id = c.item_id) AS message_count
       FROM public.claims c WHERE c.id = $1`,
      [openingClaim.id],
    );
    expect(openedAfterReply.rows[0].conversation_opened_at).not.toBeNull();
    expect(openedAfterReply.rows[0].message_count).toBe(2);

    const approval = await reviewClaim(openingClaim.id, ownerToken, "approve");
    expect(approval.status).toBe(200);
    const decisionMessages = await ownerPool.query(
      `SELECT COUNT(*)::int AS count
       FROM public.item_messages
       WHERE item_id = $1
         AND (message_text LIKE 'Your claim for % has been approved.%'
              OR message_text LIKE 'Your claim for % was not approved.%')`,
      [openingItemId],
    );
    expect(decisionMessages.rows[0].count).toBe(0);
  });

  it("upgrades existing messages and backfills only genuine owner replies", async () => {
    const firstItemResult = await ownerPool.query(
      `INSERT INTO public.lost_items
       (user_id, title, description, category, location, status)
       VALUES ($1, $2, 'Migration fixture', 'other', 'Test campus', 'lost')
       RETURNING id`,
      [users[0], `Phase 07 migration pending ${randomUUID()}`],
    );
    const firstItemId = firstItemResult.rows[0].id as string;
    itemIds.push(firstItemId);
    const noticeOnlyClaimResult = await ownerPool.query(
      `INSERT INTO public.claims (item_id, claimer_id, claim_description)
       VALUES ($1, $2, 'Legacy pending request without an owner reply')
       RETURNING id`,
      [firstItemId, users[1]],
    );
    const noticeOnlyClaim = noticeOnlyClaimResult.rows[0];
    const repliedClaimResult = await ownerPool.query(
      `INSERT INTO public.claims (item_id, claimer_id, claim_description)
       VALUES ($1, $2, 'Legacy pending request with an owner reply')
       RETURNING id`,
      [firstItemId, users[2]],
    );
    const repliedClaim = repliedClaimResult.rows[0];

    const approvedItemResult = await ownerPool.query(
      `INSERT INTO public.lost_items
       (user_id, title, description, category, location, status)
       VALUES ($1, $2, 'Migration fixture', 'other', 'Test campus', 'lost')
       RETURNING id`,
      [users[0], `Phase 07 migration approved ${randomUUID()}`],
    );
    const approvedItemId = approvedItemResult.rows[0].id as string;
    itemIds.push(approvedItemId);
    const approvedClaimResult = await ownerPool.query(
      `INSERT INTO public.claims (item_id, claimer_id, claim_description)
       VALUES ($1, $2, 'Legacy approved request')
       RETURNING id`,
      [approvedItemId, users[3]],
    );
    const approvedClaim = approvedClaimResult.rows[0];
    await ownerPool.query(
      `UPDATE public.claims
       SET claim_status = 'approved', resolved_at = NOW()
       WHERE id = $1`,
      [approvedClaim.id],
    );

    await ownerPool.query(`
      DROP TRIGGER IF EXISTS check_message_limit_trigger ON public.item_messages;
      DROP TRIGGER IF EXISTS open_claim_conversation_after_owner_reply_trigger
        ON public.item_messages;
      DROP FUNCTION IF EXISTS public.check_message_limit();
      DROP FUNCTION IF EXISTS public.open_claim_conversation_after_owner_reply();
      ALTER TABLE public.claims
        DROP COLUMN IF EXISTS conversation_opened_at;
    `);

    const messages = [
      [firstItemId, users[0], users[1], "Claim submitted: legacy request"],
      [firstItemId, users[0], users[2], "Claim submitted: legacy request"],
      [firstItemId, users[0], users[2], "Genuine legacy owner reply"],
      [firstItemId, users[2], users[0], "Genuine legacy requester reply"],
      [
        approvedItemId,
        users[0],
        users[3],
        "Your claim for legacy item has been approved.",
      ],
      [approvedItemId, users[0], users[3], "Genuine approved owner reply"],
    ] as const;
    for (const [itemId, senderId, receiverId, messageText] of messages) {
      await ownerPool.query(
        `INSERT INTO public.item_messages
         (item_id, sender_id, receiver_id, message_text)
         VALUES ($1, $2, $3, $4)`,
        [itemId, senderId, receiverId, messageText],
      );
    }

    const migrationSql = readFileSync(
      resolve(
        __dirname,
        "../../database/migrations/20261206_phase07_claim_conversation_opening.sql",
      ),
      "utf8",
    );
    await ownerPool.query(migrationSql);

    const migratedClaims = await ownerPool.query(
      `SELECT c.id, c.claim_status, c.conversation_opened_at,
              (SELECT COUNT(*)::int
               FROM public.item_messages im
               WHERE im.item_id = c.item_id) AS message_count
       FROM public.claims c
       WHERE c.id = ANY($1::uuid[])`,
      [[noticeOnlyClaim.id, repliedClaim.id, approvedClaim.id]],
    );
    const byId = new Map(
      migratedClaims.rows.map((claim) => [claim.id, claim]),
    );
    expect(byId.get(noticeOnlyClaim.id)).toMatchObject({
      claim_status: "pending",
      conversation_opened_at: null,
      message_count: 4,
    });
    expect(byId.get(repliedClaim.id)).toMatchObject({
      claim_status: "pending",
      message_count: 4,
    });
    expect(byId.get(repliedClaim.id)?.conversation_opened_at).not.toBeNull();
    expect(byId.get(approvedClaim.id)).toMatchObject({
      claim_status: "approved",
      message_count: 2,
    });
    expect(byId.get(approvedClaim.id)?.conversation_opened_at).not.toBeNull();

    const legacyClient = await appPool.connect();
    try {
      await legacyClient.query("BEGIN");
      await legacyClient.query(
        `INSERT INTO public.claims
         (item_id, claimer_id, claim_description, claim_status)
         VALUES ($1, $2, 'Legacy application retry', 'pending')`,
        [firstItemId, users[4]],
      );
      await expect(
        legacyClient.query(
          `INSERT INTO public.item_messages
           (item_id, sender_id, receiver_id, message_text)
           VALUES ($1, $2, $3, $4)`,
          [
            firstItemId,
            users[4],
            users[0],
            'Claim submitted: "Legacy application retry"',
          ],
        ),
      ).rejects.toMatchObject({
        code: "P0001",
        message: "CONVERSATION_CLOSED",
      });
    } finally {
      try {
        await legacyClient.query("ROLLBACK");
      } finally {
        legacyClient.release();
      }
    }

    const afterLegacyRollback = await ownerPool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM public.claims
          WHERE item_id = $1) AS claims,
         (SELECT COUNT(*)::int FROM public.item_messages
          WHERE item_id = $1) AS messages`,
      [firstItemId],
    );
    expect(afterLegacyRollback.rows).toEqual([{ claims: 2, messages: 4 }]);

    const compatibleReply = await sendMessage(
      firstItemId,
      tokens[0],
      users[1],
      "Reply from the migrated-schema-compatible app",
    );
    expect(compatibleReply.status).toBe(201);
    const compatibleRequesterReply = await sendMessage(
      firstItemId,
      tokens[1],
      users[0],
      "Requester reply after migration",
    );
    expect(compatibleRequesterReply.status).toBe(201);
    const compatibleThreadState = await ownerPool.query(
      `SELECT c.conversation_opened_at,
              COUNT(im.id)::int AS message_count
       FROM public.claims c
       JOIN public.item_messages im ON im.item_id = c.item_id
       WHERE c.id = $1
       GROUP BY c.id`,
      [noticeOnlyClaim.id],
    );
    expect(compatibleThreadState.rows[0].conversation_opened_at).not.toBeNull();
    expect(compatibleThreadState.rows[0].message_count).toBe(6);
  });
});
