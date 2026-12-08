import { expect, test } from "@playwright/test";
import { hash } from "argon2";
import type { Pool } from "pg";
import {
  appBaseURL,
  createOwnerPool,
  createUserContext,
  createUsers,
  deleteUsers,
  phase08Enabled,
} from "./phase08-fixture";

const previewChoices = [
  {
    role: "student",
    button: "Student preview",
    landingPath: /\/dashboard$/,
    landingHeading: /Welcome back,\s*Riya/,
  },
  {
    role: "moderator",
    button: "Moderator preview",
    landingPath: /\/admin$/,
    landingHeading: "Admin Dashboard",
  },
  {
    role: "admin",
    button: "Admin preview",
    landingPath: /\/admin$/,
    landingHeading: "Admin Dashboard",
  },
] as const;

for (const choice of previewChoices) {
  test(`starts the ${choice.role} preview in the actual dashboard`, async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: choice.button }).click();

    await expect(page).toHaveURL(choice.landingPath);
    await expect(
      page.getByRole("heading", { name: choice.landingHeading }),
    ).toBeVisible();
    expect(
      (await page.context().cookies()).some(
        (cookie) =>
          cookie.name === "campusconnect_preview" &&
          cookie.httpOnly &&
          cookie.sameSite === "Lax",
      ),
    ).toBe(true);

    if (choice.role === "moderator") {
      await expect(
        page.getByRole("heading", { name: "User directory" }),
      ).toBeVisible();
      await expect(
        page.getByPlaceholder("Search by name or account reference..."),
      ).toBeVisible();
    }

    if (choice.role === "admin") {
      await expect(
        page.getByRole("heading", { name: "User management" }),
      ).toBeVisible();
      await expect(
        page.getByPlaceholder("Search by name, email, or roll number..."),
      ).toBeVisible();
    }
  });
}

test("exiting a demo preview returns to homepage preview choices", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Admin preview" }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.getByTitle("Exit preview").click();

  await expect(page).toHaveURL(new URL("/", appBaseURL).toString());
  await expect(
    page.getByRole("button", { name: "Admin preview" }),
  ).toBeVisible();
  expect(
    (await page.context().cookies()).some(
      (cookie) => cookie.name === "campusconnect_preview",
    ),
  ).toBe(false);
});

test("keeps staff preview actions read-only and restores focus", async ({
  page,
}) => {
  const privilegedRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/admin/")) {
      privilegedRequests.push(`${request.method()} ${request.url()}`);
    }
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Admin preview" }).click();
  await expect(page).toHaveURL(/\/admin$/);

  const suspendButton = page.getByRole("button", {
    name: "Suspend account for Sam Sample",
  });
  await page
    .getByRole("textbox", { name: "Reason for actions on Sam Sample" })
    .fill("Previewing the staff workflow");
  await suspendButton.click();
  await page.getByRole("button", { name: "Suspend account", exact: true }).click();

  await expect(
    page.getByText(
      "You can review this screen in preview mode. Only authorized staff can make changes.",
    ),
  ).toBeVisible();
  expect(page.getByLabel("Action password")).toHaveCount(0);
  expect(privilegedRequests).toEqual([]);

  await page.getByRole("button", { name: "Keep exploring" }).click();
  await expect(suspendButton).toBeFocused();
});

test("denies anonymous direct calls to privileged endpoints", async ({
  page,
}) => {
  await page.goto("/auth/login");

  const response = await page.request.put(
    "/api/admin/users/44444444-4444-4444-8444-444444444444",
    {
      data: {
        action: "suspend",
        reason: "Direct anonymous request",
        actionPassword: "not-a-credential",
      },
    },
  );

  expect(response.status()).toBe(401);
});

test("keeps homepage preview choices within a narrow phone viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");

  for (const choice of previewChoices) {
    await expect(page.getByRole("button", { name: choice.button })).toBeVisible();
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("top demo link scrolls to preview on desktop and mobile", async ({
  page,
}) => {
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 375, height: 812 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/");

    if (viewport.width < 768) {
      await page.getByRole("button", { name: "Open menu" }).click();
    }

    await page.getByRole("link", { name: "Try a demo" }).click();
    await expect(page).toHaveURL(/#preview$/);
    await expect(
      page.getByRole("region", { name: "Explore CampusConnect" }),
    ).toBeVisible();
  }
});

test("does not show preview choices on the sign-in page", async ({ page }) => {
  await page.goto("/auth/login");

  for (const choice of previewChoices) {
    await expect(page.getByRole("button", { name: choice.button })).toHaveCount(0);
  }
});

test("normal sign-in creates a session and opens the protected dashboard", async ({
  browser,
}) => {
  test.skip(!phase08Enabled, "Requires the isolated PostgreSQL browser fixture");

  const pool: Pool = createOwnerPool();
  const users = await createUsers(pool, ["admin"]);
  const loginPassword = "Disposable-Signin-Login-123!";
  await pool.query(
    "UPDATE auth.users SET encrypted_password = $2 WHERE id = $1",
    [users[0].id, await hash(loginPassword)],
  );

  const context = await browser.newContext({ baseURL: appBaseURL });
  await context.setExtraHTTPHeaders({
    "x-campusconnect-client-ip": "127.0.0.59",
  });
  const page = await context.newPage();

  try {
    await page.goto("/auth/login");
    await page.getByLabel("Email").fill(users[0].email);
    await page.getByLabel("Password").fill(loginPassword);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();

    await expect
      .poll(async () =>
        (await context.cookies()).some(
          (cookie) =>
            cookie.name === "campusconnect_session" &&
            Boolean(cookie.value),
        ),
      )
      .toBe(true);
    await expect(page).toHaveURL(/\/(dashboard|admin)$/);
  } finally {
    await context.close();
    await deleteUsers(pool, users);
    await pool.end();
  }
});

test("keeps preview choices usable on tablets in light and dark themes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto("/");

    for (const choice of previewChoices) {
      await expect(
        page.getByRole("button", { name: choice.button }),
      ).toBeVisible();
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
});

test("dropping a resource in preview preserves fields and sends no upload", async ({
  page,
}) => {
  const uploadRequests: string[] = [];
  page.on("request", (request) => {
    const pathname = new URL(request.url()).pathname;
    if (
      request.method() !== "GET" &&
      (pathname.startsWith("/api/upload") ||
        pathname === "/api/resources")
    ) {
      uploadRequests.push(`${request.method()} ${pathname}`);
    }
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Student preview" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/resources/upload");
  await page.getByLabel("Title").fill("Preserved upload title");

  await page.evaluate(() => {
    const file = new File(["preview"], "preview.pdf", {
      type: "application/pdf",
    });
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    document.querySelector("form")?.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer,
      }),
    );
  });

  await expect(
    page.getByRole("heading", { name: "Upload files to your workspace" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Create an account or sign in to upload files to your workspace.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Keep exploring" }).click();
  await expect(page.getByLabel("Title")).toHaveValue(
    "Preserved upload title",
  );
  expect(uploadRequests).toEqual([]);
});

test("restores focus across consecutive upload and submission blocks", async ({
  page,
}) => {
  const mutationRequests: string[] = [];
  page.on("request", (request) => {
    const pathname = new URL(request.url()).pathname;
    if (
      request.method() !== "GET" &&
      (pathname.startsWith("/api/upload") ||
        pathname === "/api/resources" ||
        pathname === "/api/feedback")
    ) {
      mutationRequests.push(`${request.method()} ${pathname}`);
    }
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Student preview" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("link", { name: /Upload Resource/ }).click();
  await expect(
    page.getByRole("heading", { name: "Upload Resource" }),
  ).toBeVisible();

  const resourceTitle = page.getByLabel("Title");
  const fileInput = page.locator("#resource-file");
  await resourceTitle.fill("Preserved upload title");
  await fileInput.click();
  await expect(
    page.getByRole("heading", { name: "Upload files to your workspace" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Keep exploring" }).click();
  await expect(fileInput).toBeFocused();
  await expect(resourceTitle).toHaveValue("Preserved upload title");

  await page.getByRole("link", { name: "Feedback" }).click();
  await expect(
    page.getByRole("heading", { name: "Feedback & Reports" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Submit Feedback" }).click();
  await expect(
    page.getByRole("heading", { name: "Submit Feedback" }),
  ).toBeVisible();

  const subject = page.getByLabel("Subject");
  const description = page.getByLabel("Description");
  const submitButton = page.getByRole("button", {
    name: "Submit Feedback",
    exact: true,
  });
  await subject.fill("Preview dialog focus regression");
  await description.fill("Keep the entered feedback draft when this is blocked.");
  await submitButton.click();
  await expect(
    page.getByRole("heading", {
      name: "Submission unavailable in preview",
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await expect(submitButton).toBeFocused();
  await expect(subject).toHaveValue("Preview dialog focus regression");
  await expect(description).toHaveValue(
    "Keep the entered feedback draft when this is blocked.",
  );
  expect(mutationRequests).toEqual([]);
});

test("a real admin keeps their session while preview actions remain blocked", async ({
  browser,
}) => {
  test.skip(!phase08Enabled, "Requires the isolated PostgreSQL browser fixture");

  const pool: Pool = createOwnerPool();
  const users = await createUsers(pool, ["admin"]);
  const context = await createUserContext(browser, users[0]);
  const page = await context.newPage();
  const privilegedRequests: string[] = [];

  try {
    await page.goto(`${appBaseURL}/admin`);
    await expect(
      page.getByRole("heading", { name: "Admin Dashboard" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: users[0].name }),
    ).toBeVisible();

    const startStatus = await page.evaluate(async () => {
      const csrfToken = document.cookie
        .split("; ")
        .find((cookie) => cookie.startsWith("csrf_token_value="))
        ?.split("=")[1];
      if (!csrfToken) {
        throw new Error("Missing browser CSRF token.");
      }
      const response = await fetch("/api/preview/start", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": decodeURIComponent(csrfToken),
        },
        body: JSON.stringify({ role: "admin" }),
      });
      return response.status;
    });
    expect(startStatus).toBe(200);

    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/admin/")) {
        privilegedRequests.push(`${request.method()} ${request.url()}`);
      }
    });
    await page.goto(`${appBaseURL}/admin`);
    await expect(page.getByText("Sam Sample", { exact: true })).toBeVisible();

    const suspendButton = page.getByRole("button", {
      name: "Suspend account for Sam Sample",
    });
    await page
      .getByRole("textbox", { name: "Reason for actions on Sam Sample" })
      .fill("Testing session precedence");
    await suspendButton.click();
    await page
      .getByRole("button", { name: "Suspend account", exact: true })
      .click();
    await expect(
      page.getByText(
        "You can review this screen in preview mode. Only authorized staff can make changes.",
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Return to my workspace" }),
    ).toBeVisible();
    expect(privilegedRequests).toEqual([]);
    await page.getByRole("button", { name: "Keep exploring" }).click();

    const deniedMutation = await page.request.put(
      `${appBaseURL}/api/admin/users/44444444-4444-4444-8444-444444444444`,
      {
        data: {
          action: "suspend",
          reason: "Preview direct-call regression",
          actionPassword: "not-a-credential",
        },
      },
    );
    expect([401, 403]).toContain(deniedMutation.status());

    await page.getByTitle("Exit preview").click();
    await expect(page).toHaveURL(/\/dashboard$/);
    const cookies = await context.cookies();
    expect(
      cookies.find((cookie) => cookie.name === "campusconnect_preview"),
    ).toBeUndefined();
    expect(
      cookies.find((cookie) => cookie.name === "campusconnect_session")?.value,
    ).toBe(users[0].token);
    await page.goto(`${appBaseURL}/admin`);
    await expect(
      page.getByRole("heading", { name: "Admin Dashboard" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: users[0].name }),
    ).toBeVisible();
    await expect(page.getByText("Sam Sample", { exact: true })).toHaveCount(0);
    expect(privilegedRequests).toEqual([]);
  } finally {
    await page.close();
    await context.close();
    await deleteUsers(pool, users);
    await pool.end();
  }
});
