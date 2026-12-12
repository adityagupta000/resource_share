import { randomUUID } from "crypto";
import { expect, test, type Browser, type BrowserContext } from "@playwright/test";
import { SignJWT } from "jose";
import { Pool } from "pg";
import { digestAuthToken } from "@/lib/auth/self-hosted";

const enabled =
  process.env.PHASE07_DATABASE_E2E === "true" &&
  Boolean(process.env.DB_HOST) &&
  Boolean(process.env.DB_NAME) &&
  Boolean(process.env.DB_USER) &&
  Boolean(process.env.DB_PASSWORD) &&
  Boolean(process.env.JWT_SECRET);
const appBaseURL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";
const cookieName = process.env.SESSION_COOKIE_NAME || "campusconnect_session";

test.describe("Lost & Found conversation privacy", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(!enabled, "Requires the isolated Phase 07 PostgreSQL and production app fixture");

  const userIds = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const emails = userIds.map((id) => `phase07-browser-${id}@example.test`);
  const names = ["Conversation Owner", "First Claimer", "Second Claimer", "Stranger"];
  const tokens: string[] = [];
  let pool: Pool;
  let itemId = "";

  async function createContext(browser: Browser, token: string): Promise<BrowserContext> {
    const context = await browser.newContext({ baseURL: appBaseURL });
    await context.addCookies([
      {
        name: cookieName,
        value: token,
        domain: "localhost",
        path: "/",
        httpOnly: true,
        secure: false,
        sameSite: "Lax",
      },
      {
        name: "csrf_token",
        value: randomUUID(),
        domain: "localhost",
        path: "/",
        httpOnly: false,
        secure: false,
        sameSite: "Lax",
      },
    ]);
    return context;
  }

  async function postWithCsrf(
    context: BrowserContext,
    url: string,
    data: Record<string, unknown>,
  ) {
    const csrfToken = randomUUID();
    await context.addCookies([
      {
        name: "csrf_token",
        value: csrfToken,
        domain: "localhost",
        path: "/",
        httpOnly: false,
        secure: false,
        sameSite: "Lax",
      },
    ]);
    return context.request.post(url, {
      headers: { "x-csrf-token": csrfToken },
      data,
    });
  }

  async function patchWithCsrf(
    context: BrowserContext,
    url: string,
    data: Record<string, unknown>,
  ) {
    const csrfToken = randomUUID();
    await context.addCookies([
      {
        name: "csrf_token",
        value: csrfToken,
        domain: "localhost",
        path: "/",
        httpOnly: false,
        secure: false,
        sameSite: "Lax",
      },
    ]);
    return context.request.patch(url, {
      headers: { "x-csrf-token": csrfToken },
      data,
    });
  }

  test.beforeAll(async () => {
    if (
      !process.env.DB_HOST ||
      !process.env.DB_NAME ||
      !process.env.DB_USER ||
      !process.env.DB_PASSWORD ||
      !process.env.JWT_SECRET
    ) {
      throw new Error("Phase 07 browser journey requires isolated database credentials.");
    }

    pool = new Pool({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT || "5432"),
      database: process.env.DB_NAME,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
    });

    for (let index = 0; index < userIds.length; index += 1) {
      const token = await new SignJWT({ email: emails[index] })
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(userIds[index])
        .setJti(randomUUID())
        .setIssuedAt()
        .setExpirationTime("30m")
        .sign(new TextEncoder().encode(process.env.JWT_SECRET));
      tokens.push(token);
      await pool.query(
        `INSERT INTO auth.users
         (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data)
         VALUES ($1, $2, 'disposable-test-hash', NOW(), $3)`,
        [userIds[index], emails[index], JSON.stringify({ name: names[index] })],
      );
      await pool.query(
        `INSERT INTO auth.sessions (user_id, token, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '30 minutes')`,
        [userIds[index], digestAuthToken(token)],
      );
    }
  });

  test.afterAll(async () => {
    if (!pool) return;
    try {
      if (itemId) {
        await pool.query("DELETE FROM public.lost_items WHERE id = $1", [itemId]);
      }
      await pool.query("DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [userIds]);
    } finally {
      await pool.end();
    }
  });

  test("renders expired lost-item detail only for the owner", async ({
    browser,
  }) => {
    const [ownerContext, , , strangerContext] =
      await Promise.all(tokens.map((token) => createContext(browser, token)));
    try {
      itemId = randomUUID();
      await pool.query(
        `INSERT INTO public.lost_items
         (id, user_id, title, description, category, location,
          status, created_at)
         VALUES ($1, $2, 'Expired browser owner fixture',
                 'Synthetic expired detail fixture', 'other', 'Test campus',
                 'lost', NOW() - INTERVAL '8 days')`,
        [itemId, userIds[0]],
      );

      const ownerPage = await ownerContext.newPage();
      const ownerResponse = await ownerPage.goto(`/lost-and-found/${itemId}`);
      expect(ownerResponse?.status()).toBe(200);
      await expect(
        ownerPage.getByRole("heading", {
          name: "Expired browser owner fixture",
        }),
      ).toBeVisible();
      const ownerHeading = ownerPage.getByRole("heading", {
        name: "Expired browser owner fixture",
      });
      const themeToggle = ownerPage.getByRole("button", {
        name: "Toggle theme",
      });
      await expect(themeToggle).toBeVisible();
      expect(
        await ownerHeading.evaluate((heading) =>
          heading.closest('[data-slot="card"]'),
        ),
      ).toBeNull();
      expect(
        await themeToggle.evaluate((toggle) =>
          toggle.closest('[data-slot="card"]'),
        ),
      ).toBeNull();

      const strangerPage = await strangerContext.newPage();
      await strangerPage.goto(
        `/lost-and-found/${itemId}`,
      );
      await expect(strangerPage.getByText("404", { exact: true })).toBeVisible();
      await expect(
        strangerPage.getByRole("heading", {
          name: "Expired browser owner fixture",
        }),
      ).toHaveCount(0);
    } finally {
      await Promise.all([
        ownerContext.close(),
        strangerContext.close(),
      ]);
    }
  });

  test("shows each claimant only their conversation and lets the owner switch threads", async ({
    browser,
  }) => {
    const [ownerContext, firstContext, secondContext, strangerContext] =
      await Promise.all(tokens.map((token) => createContext(browser, token)));
    try {
      const itemResponse = await postWithCsrf(
        ownerContext,
        `${appBaseURL}/api/lost-items`,
        {
          title: `Phase 07 browser item ${randomUUID()}`,
          description: "Synthetic conversation privacy fixture",
          category: "other",
          location: "Test campus",
          status: "lost",
        },
      );
      expect(itemResponse.status()).toBe(201);
      const item = await itemResponse.json();
      itemId = item.id;

      for (const [context, claimDescription] of [
        [firstContext, "First claimer has a unique private detail"],
        [secondContext, "Second claimer has a separate private detail"],
      ] as const) {
        const claim = await postWithCsrf(
          context,
          `${appBaseURL}/api/claims`,
          { item_id: itemId, claim_description: claimDescription },
        );
        expect(claim.status()).toBe(201);
      }

      const requestState = await pool.query(
        `SELECT li.status, COUNT(im.id)::int AS message_count
         FROM public.lost_items li
         LEFT JOIN public.item_messages im ON im.item_id = li.id
         WHERE li.id = $1
         GROUP BY li.status`,
        [itemId],
      );
      expect(requestState.rows).toEqual([{ status: "lost", message_count: 0 }]);

      const firstText = `first-claimer-private-${randomUUID()}`;
      const secondText = `second-claimer-private-${randomUUID()}`;
      const firstBeforeOpen = await postWithCsrf(
        firstContext,
        `${appBaseURL}/api/lost-items/messages`,
        { itemId, receiverId: userIds[0], messageText: firstText },
      );
      const secondBeforeOpen = await postWithCsrf(
        secondContext,
        `${appBaseURL}/api/lost-items/messages`,
        { itemId, receiverId: userIds[0], messageText: secondText },
      );
      expect(firstBeforeOpen.status()).toBe(409);
      expect(secondBeforeOpen.status()).toBe(409);

      const ownerPage = await ownerContext.newPage();
      await ownerPage.goto(`/lost-and-found/${itemId}`);
      const participantSelect = ownerPage.getByLabel("Conversation participant");
      const ownerComposer = ownerPage.getByPlaceholder(
        "Reply to this requester...",
      );
      const chooseParticipant = async (claimerName: string) => {
        await participantSelect.click();
        await ownerPage
          .getByRole("option", { name: claimerName, exact: true })
          .click();
      };
      const openConversation = async (claimerName: string, reply: string) => {
        await chooseParticipant(claimerName);
        await ownerComposer.fill(reply);
        const responsePromise = ownerPage.waitForResponse(
          (response) =>
            response.request().method() === "POST" &&
            response.url().endsWith("/api/lost-items/messages"),
        );
        await ownerPage.getByRole("button", { name: "Send message" }).click();
        expect((await responsePromise).status()).toBe(201);
      };

      await openConversation(names[2], "Poster opened claimant B");
      const secondPost = await postWithCsrf(
        secondContext,
        `${appBaseURL}/api/lost-items/messages`,
        { itemId, receiverId: userIds[0], messageText: secondText },
      );
      expect(secondPost.status()).toBe(201);
      const firstWhileBOpen = await postWithCsrf(
        firstContext,
        `${appBaseURL}/api/lost-items/messages`,
        { itemId, receiverId: userIds[0], messageText: firstText },
      );
      expect(firstWhileBOpen.status()).toBe(409);
      await openConversation(names[1], "Poster opened claimant A");
      const firstPost = await postWithCsrf(
        firstContext,
        `${appBaseURL}/api/lost-items/messages`,
        { itemId, receiverId: userIds[0], messageText: firstText },
      );
      expect(firstPost.status()).toBe(201);
      const firstMessageId = (await firstPost.json()).message.id as string;
      const secondMessageId = (await secondPost.json()).message.id as string;

      const [firstApiThread, secondApiThread, ownerApiThread, strangerApiThread] =
        await Promise.all([
          firstContext.request.get(
            `${appBaseURL}/api/lost-items/messages?itemId=${itemId}`,
          ),
          secondContext.request.get(
            `${appBaseURL}/api/lost-items/messages?itemId=${itemId}`,
          ),
          ownerContext.request.get(
            `${appBaseURL}/api/lost-items/messages?itemId=${itemId}`,
          ),
          strangerContext.request.get(
            `${appBaseURL}/api/lost-items/messages?itemId=${itemId}`,
          ),
        ]);
      const firstMessages = (await firstApiThread.json()).messages as {
        id: string;
        message_text: string;
      }[];
      const secondMessages = (await secondApiThread.json()).messages as {
        id: string;
        message_text: string;
      }[];
      const ownerMessages = (await ownerApiThread.json()).messages as {
        id: string;
        message_text: string;
      }[];
      expect(firstApiThread.status()).toBe(200);
      expect(firstMessages.map(({ id }) => id)).toContain(firstMessageId);
      expect(firstMessages.map(({ message_text }) => message_text)).not.toContain(
        secondText,
      );
      expect(secondApiThread.status()).toBe(200);
      expect(secondMessages.map(({ id }) => id)).toContain(secondMessageId);
      expect(secondMessages.map(({ message_text }) => message_text)).not.toContain(
        firstText,
      );
      expect(ownerApiThread.status()).toBe(200);
      expect(ownerMessages.map(({ id }) => id)).toEqual(
        expect.arrayContaining([firstMessageId, secondMessageId]),
      );
      expect(strangerApiThread.status()).toBe(404);
      await ownerPage.reload();
      await expect(ownerPage.getByRole("combobox", {
        name: "Conversation participant",
      })).toBeVisible();
      await participantSelect.click();
      await expect(
        ownerPage.getByRole("option", { name: names[1], exact: true }),
      ).toBeVisible();
      await expect(
        ownerPage.getByRole("option", { name: names[2], exact: true }),
      ).toBeVisible();
      await ownerPage.getByRole("option", { name: names[2], exact: true }).click();
      await expect(participantSelect).toHaveText(names[2]);
      await expect(ownerPage.getByText(secondText, { exact: true })).toBeVisible();
      await expect(ownerPage.getByText(firstText, { exact: true })).toHaveCount(0);
      await chooseParticipant(names[1]);
      await expect(participantSelect).toHaveText(names[1]);
      await expect(ownerPage.getByText(firstText, { exact: true })).toBeVisible();
      await expect(ownerPage.getByText(secondText, { exact: true })).toHaveCount(0);
      await chooseParticipant(names[2]);
      await expect(participantSelect).toHaveText(names[2]);
      await expect(ownerPage.getByText(secondText, { exact: true })).toBeVisible();
      await expect(ownerPage.getByText(firstText, { exact: true })).toHaveCount(0);

      let messageSendRequests = 0;
      ownerPage.on("request", (request) => {
        if (
          request.method() === "POST" &&
          request.url().endsWith("/api/lost-items/messages")
        ) {
          messageSendRequests += 1;
        }
      });

      const composer = ownerPage.getByPlaceholder("Reply to this requester...");
      await chooseParticipant(names[1]);
      await composer.fill("Reply for A");
      await chooseParticipant(names[2]);
      await expect(composer).toHaveValue("");
      expect(messageSendRequests).toBe(0);

      await composer.fill("Reply for B");
      await chooseParticipant(names[1]);
      await expect(composer).toHaveValue("Reply for A");
      await chooseParticipant(names[2]);
      await expect(composer).toHaveValue("Reply for B");

      const sendRequestPromise = ownerPage.waitForRequest(
        (request) =>
          request.method() === "POST" &&
          request.url().endsWith("/api/lost-items/messages"),
      );
      const sendResponsePromise = ownerPage.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          response.url().endsWith("/api/lost-items/messages"),
      );
      await ownerPage.getByRole("button", { name: "Send message" }).click();
      const sendRequest = await sendRequestPromise;
      expect(sendRequest.postDataJSON()).toEqual({
        itemId,
        receiverId: userIds[2],
        messageText: "Reply for B",
      });
      expect((await sendResponsePromise).status()).toBe(201);
      await expect(composer).toHaveValue("");
      await expect(ownerPage.getByText("Reply for B", { exact: true })).toBeVisible();
      expect(messageSendRequests).toBe(1);

      await chooseParticipant(names[1]);
      await expect(composer).toHaveValue("Reply for A");
      await chooseParticipant(names[2]);
      await expect(composer).toHaveValue("");

      const firstPage = await firstContext.newPage();
      await firstPage.goto(`/lost-and-found/${itemId}`);
      await expect(firstPage.getByText(firstText, { exact: true })).toBeVisible();
      await expect(firstPage.getByText(secondText, { exact: true })).toHaveCount(0);
      await expect(
        firstPage.getByText("First claimer has a unique private detail"),
      ).toHaveCount(2);
      await expect(
        firstPage.getByText("Second claimer has a separate private detail"),
      ).toHaveCount(0);

      const secondPage = await secondContext.newPage();
      await secondPage.goto(`/lost-and-found/${itemId}`);
      await expect(
        secondPage.getByText("Second claimer has a separate private detail"),
      ).toHaveCount(2);
      await expect(
        secondPage.getByText("First claimer has a unique private detail"),
      ).toHaveCount(0);

      const strangerPage = await strangerContext.newPage();
      await strangerPage.goto(`/lost-and-found/${itemId}`);
      await expect(strangerPage.getByText(firstText, { exact: true })).toHaveCount(0);
      await expect(strangerPage.getByText(secondText, { exact: true })).toHaveCount(0);

      await ownerPage.setViewportSize({ width: 390, height: 844 });
      const themeToggle = ownerPage.getByRole("button", {
        name: "Toggle theme",
      });
      await expect(themeToggle).toBeVisible();
      expect(
        await themeToggle.evaluate((toggle) =>
          toggle.closest('[data-slot="card"]'),
        ),
      ).toBeNull();
      await expect(
        ownerPage.getByText(/Requests to review/),
      ).toBeVisible();
      await expect(ownerPage.getByLabel("Conversation participant")).toBeVisible();
      const requestPanel = ownerPage
        .getByText("Requests to review")
        .locator('xpath=ancestor::div[@data-slot="card"][1]');
      const mobileActionBounds = await requestPanel
        .locator("article")
        .first()
        .getByRole("button")
        .evaluateAll((buttons) =>
          buttons.map((button) => {
            const bounds = button.getBoundingClientRect();
            return { left: bounds.left, right: bounds.right, top: bounds.top };
          }),
        );
      const mobileViewport = await ownerPage.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }));
      expect(mobileViewport.scrollWidth).toBeLessThanOrEqual(
        mobileViewport.clientWidth,
      );
      expect(mobileActionBounds).toHaveLength(3);
      expect(mobileActionBounds[0].top).toBeLessThan(mobileActionBounds[1].top);
      expect(mobileActionBounds[1].top).toBeLessThan(mobileActionBounds[2].top);
      expect(
        mobileActionBounds.every(
          ({ left, right }) =>
            left >= 0 && right <= mobileViewport.clientWidth,
        ),
      ).toBe(true);
    } finally {
      await Promise.all([
        ownerContext.close(),
        firstContext.close(),
        secondContext.close(),
        strangerContext.close(),
      ]);
    }
  });

  test("keeps a losing claimant's history but blocks new messages", async ({
    browser,
  }) => {
    const [ownerContext, winnerContext, losingContext] = await Promise.all(
      tokens.slice(0, 3).map((token) => createContext(browser, token)),
    );
    try {
      const itemResponse = await postWithCsrf(
        ownerContext,
        `${appBaseURL}/api/lost-items`,
        {
          title: `Phase 07 closed conversation ${randomUUID()}`,
          description: "Synthetic claim resolution browser fixture",
          category: "other",
          location: "Test campus",
          status: "lost",
        },
      );
      expect(itemResponse.status()).toBe(201);
      itemId = (await itemResponse.json()).id;

      const winnerClaim = await postWithCsrf(
        winnerContext,
        `${appBaseURL}/api/claims`,
        {
          item_id: itemId,
          claim_description: "Winner claim with synthetic details",
        },
      );
      const losingClaim = await postWithCsrf(
        losingContext,
        `${appBaseURL}/api/claims`,
        {
          item_id: itemId,
          claim_description: "Losing claim with synthetic details",
        },
      );
      expect(winnerClaim.status()).toBe(201);
      expect(losingClaim.status()).toBe(201);
      const winnerClaimId = (await winnerClaim.json()).id as string;
      const ownerReply = await postWithCsrf(
        ownerContext,
        `${appBaseURL}/api/lost-items/messages`,
        {
          itemId,
          receiverId: userIds[2],
          messageText: "Poster opened the conversation before selecting a winner",
        },
      );
      expect(ownerReply.status()).toBe(201);

      const approval = await patchWithCsrf(
        ownerContext,
        `${appBaseURL}/api/claims/${winnerClaimId}`,
        { action: "approve" },
      );
      expect(approval.status()).toBe(200);

      const thread = await losingContext.request.get(
        `${appBaseURL}/api/lost-items/messages?itemId=${itemId}`,
      );
      expect(thread.status()).toBe(200);
      const messages = (await thread.json()).messages as {
        message_text: string;
      }[];
      expect(messages.map(({ message_text }) => message_text)).toContain(
        "Poster opened the conversation before selecting a winner",
      );
      expect(messages.map(({ message_text }) => message_text)).not.toEqual(
        expect.arrayContaining([
          expect.stringContaining("Claim submitted:"),
          expect.stringContaining("was not approved because another claimant was selected."),
        ]),
      );

      const page = await losingContext.newPage();
      await page.goto(`/lost-and-found/${itemId}`);
      await expect(
        page.getByText(
          "This request was declined. The conversation is read-only.",
        ),
      ).toBeVisible();
      await expect(
        page.getByPlaceholder("Send a message to the item owner..."),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Send Message" }),
      ).toHaveCount(0);

      const rejectedMessageText = "A message that should be rejected";
      const rejectedAttempt = await postWithCsrf(
        losingContext,
        `${appBaseURL}/api/lost-items/messages`,
        { itemId, receiverId: userIds[0], messageText: rejectedMessageText },
      );
      expect(rejectedAttempt.status()).toBe(409);

      const persistedAttempt = await losingContext.request.get(
        `${appBaseURL}/api/lost-items/messages?itemId=${itemId}`,
      );
      const afterAttempt = (await persistedAttempt.json()).messages as {
        message_text: string;
      }[];
      expect(afterAttempt.map(({ message_text }) => message_text)).not.toContain(
        rejectedMessageText,
      );
    } finally {
      await Promise.all([
        ownerContext.close(),
        winnerContext.close(),
        losingContext.close(),
      ]);
    }
  });
});
