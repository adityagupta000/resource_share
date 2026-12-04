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
  const users = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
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
    const [ownerToken, firstClaimerToken, secondClaimerToken, strangerToken] =
      tokens;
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

    const firstMessage = await sendMessage(
      itemId,
      firstClaimerToken,
      users[0],
      "first-claimer-private-message",
    );
    const secondMessage = await sendMessage(
      itemId,
      secondClaimerToken,
      users[0],
      "second-claimer-private-message",
    );
    expect(firstMessage.status).toBe(201);
    expect(secondMessage.status).toBe(201);
    const firstMessageId = (await firstMessage.json()).message.id as string;
    const secondMessageId = (await secondMessage.json()).message.id as string;

    const [firstThread, secondThread, ownerThreads, strangerThread] =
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
      ]);
    const firstThreadMessages = (await firstThread.json()).messages as {
      id: string;
      message_text: string;
    }[];
    const secondThreadMessages = (await secondThread.json()).messages as {
      id: string;
      message_text: string;
    }[];
    const ownerThreadMessages = (await ownerThreads.json()).messages as {
      id: string;
      message_text: string;
    }[];

    expect(firstThread.status).toBe(200);
    expect(firstThreadMessages.map(({ id }) => id)).toContain(firstMessageId);
    expect(firstThreadMessages.map(({ message_text }) => message_text)).not.toContain(
      "second-claimer-private-message",
    );
    expect(secondThread.status).toBe(200);
    expect(secondThreadMessages.map(({ id }) => id)).toContain(secondMessageId);
    expect(secondThreadMessages.map(({ message_text }) => message_text)).not.toContain(
      "first-claimer-private-message",
    );
    expect(ownerThreads.status).toBe(200);
    expect(ownerThreadMessages.map(({ id }) => id)).toEqual(
      expect.arrayContaining([firstMessageId, secondMessageId]),
    );
    expect(strangerThread.status).toBe(404);

    const strangerMessage = await sendMessage(
      itemId,
      strangerToken,
      users[1],
      "unauthorized-message-must-not-persist",
    );
    expect(strangerMessage.status).toBe(404);
    const unauthorizedMessageCount = await ownerPool.query(
      `SELECT COUNT(*)::int AS count FROM public.item_messages
       WHERE item_id = $1 AND message_text = 'unauthorized-message-must-not-persist'`,
      [itemId],
    );
    expect(unauthorizedMessageCount.rows[0].count).toBe(0);

    const decisions = await Promise.all([
      reviewClaim(firstClaim.id, ownerToken, "approve"),
      reviewClaim(secondClaim.id, ownerToken, "approve"),
    ]);
    expect(decisions.map(({ status }) => status).sort()).toEqual([200, 409]);

    const approvedState = await ownerPool.query(
      `SELECT li.status, c.id AS approved_claim_id,
              COUNT(DISTINCT c.id) FILTER (WHERE c.claim_status = 'approved')::int AS approved_count,
              COUNT(DISTINCT im.id) FILTER (
                WHERE im.message_text LIKE 'Your claim for % has been approved.%'
              )::int AS decision_messages
       FROM public.lost_items li
       JOIN public.claims c ON c.item_id = li.id
       LEFT JOIN public.item_messages im ON im.item_id = li.id
       WHERE li.id = $1
       GROUP BY li.status, c.id
       HAVING c.claim_status = 'approved'`,
      [itemId],
    );
    expect(approvedState.rows).toHaveLength(1);
    expect(approvedState.rows[0]).toMatchObject({
      status: "claimed",
      approved_count: 1,
      decision_messages: 1,
    });

    const approvedClaimId = approvedState.rows[0].approved_claim_id as string;
    const retry = await reviewClaim(approvedClaimId, ownerToken, "approve");
    expect(retry.status).toBe(200);
    const decisionMessageCount = await ownerPool.query(
      `SELECT COUNT(*)::int AS count FROM public.item_messages
       WHERE item_id = $1
         AND message_text LIKE 'Your claim for % has been approved.%'`,
      [itemId],
    );
    expect(decisionMessageCount.rows[0].count).toBe(1);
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
