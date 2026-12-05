import { randomUUID } from "crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { Pool } from "pg";
import {
  appBaseURL,
  createOwnerPool,
  createUserContext,
  createUsers,
  deleteUsers,
  phase08Enabled,
  type Phase08User,
} from "./phase08-fixture";

interface ResourceFixture {
  id: string;
  title: string;
  description: string;
  subject: string;
  category: "notes" | "books";
}

interface LostItemFixture {
  id: string;
  title: string;
  description: string;
  category: "other" | "wallet";
  status: "lost" | "found";
}

const pageSizes = {
  normal: 2,
  literal: 1,
};

async function visibleIds(
  page: Page,
  route: string,
  expectedIds: string[],
): Promise<string[]> {
  const hrefs = await page
    .locator(`a[href^="${route}/"]`)
    .evaluateAll((links) =>
      links.map((link) => link.getAttribute("href") ?? ""),
    );
  return [
    ...new Set(
      hrefs
        .map((href) => href.slice(route.length + 1))
        .filter((id) => expectedIds.includes(id)),
    ),
  ];
}

async function assertSearchPages(
  page: Page,
  route: "/resources" | "/lost-and-found",
  filters: Record<string, string>,
  expectedIds: string[],
  pageSize: number,
  noun: "resources" | "items",
) {
  const totalPages = Math.ceil(expectedIds.length / pageSize);

  for (let currentPage = 1; currentPage <= totalPages; currentPage += 1) {
    const params = new URLSearchParams(filters);
    params.set("page", String(currentPage));
    params.set("pageSize", String(pageSize));
    await page.goto(`${appBaseURL}${route}?${params.toString()}`);

    const start = (currentPage - 1) * pageSize;
    const pageIds = expectedIds.slice(start, start + pageSize);
    expect(await visibleIds(page, route, expectedIds)).toEqual(pageIds);

    if (totalPages > 1) {
      const end = Math.min(currentPage * pageSize, expectedIds.length);
      await expect(
        page.getByText(`Showing ${start + 1} to ${end} of ${expectedIds.length} ${noun}`),
      ).toBeVisible();
    } else {
      await expect(page.getByRole("link", { name: "Next" })).toHaveCount(0);
    }
  }
}

test.describe("Literal substring search", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(
    !phase08Enabled,
    "Requires the isolated Phase 08 PostgreSQL and production app fixture",
  );

  let pool: Pool;
  let users: Phase08User[] = [];
  let user: Phase08User;
  let context: BrowserContext;
  let resources: ResourceFixture[] = [];
  let lostItems: LostItemFixture[] = [];

  test.beforeAll(async ({ browser }) => {
    pool = createOwnerPool();
    [user] = users = await createUsers(pool);
    context = await createUserContext(browser, user);

    const tag = `literal-search-${randomUUID()}`;
    const createdAt = new Date();
    resources = [
      {
        id: randomUUID(),
        title: `${tag} needle alpha%marker`,
        description: "Synthetic resource result",
        subject: "Search fixture",
        category: "notes",
      },
      {
        id: randomUUID(),
        title: `${tag} needle beta%marker`,
        description: "Synthetic resource result",
        subject: "Search fixture",
        category: "notes",
      },
      {
        id: randomUUID(),
        title: `${tag} needle gamma_under`,
        description: "Synthetic resource result",
        subject: "Search fixture",
        category: "notes",
      },
      {
        id: randomUUID(),
        title: `${tag} needle delta\\path`,
        description: "Synthetic resource result",
        subject: "Search fixture",
        category: "notes",
      },
      {
        id: randomUUID(),
        title: `${tag} needle epsilon%_\\combo`,
        description: "Synthetic resource result",
        subject: "Search fixture",
        category: "notes",
      },
      {
        id: randomUUID(),
        title: `${tag} ordinary resource`,
        description: "Synthetic resource result",
        subject: `${tag} needle subject`,
        category: "notes",
      },
      {
        id: randomUUID(),
        title: `${tag} needle category excluded`,
        description: "Synthetic resource result",
        subject: "Search fixture",
        category: "books",
      },
    ];

    lostItems = [
      {
        id: randomUUID(),
        title: `${tag} needle alpha%marker`,
        description: "Synthetic lost item result",
        category: "other",
        status: "lost",
      },
      {
        id: randomUUID(),
        title: `${tag} needle beta%marker`,
        description: "Synthetic lost item result",
        category: "other",
        status: "lost",
      },
      {
        id: randomUUID(),
        title: `${tag} needle gamma_under`,
        description: "Synthetic lost item result",
        category: "other",
        status: "lost",
      },
      {
        id: randomUUID(),
        title: `${tag} needle delta\\path`,
        description: "Synthetic lost item result",
        category: "other",
        status: "lost",
      },
      {
        id: randomUUID(),
        title: `${tag} needle epsilon%_\\combo`,
        description: "Synthetic lost item result",
        category: "other",
        status: "lost",
      },
      {
        id: randomUUID(),
        title: `${tag} ordinary item`,
        description: `${tag} needle description`,
        category: "other",
        status: "lost",
      },
      {
        id: randomUUID(),
        title: `${tag} needle category excluded`,
        description: "Synthetic lost item result",
        category: "wallet",
        status: "lost",
      },
      {
        id: randomUUID(),
        title: `${tag} needle status excluded`,
        description: "Synthetic lost item result",
        category: "other",
        status: "found",
      },
    ];

    for (const resource of resources) {
      await pool.query(
        `INSERT INTO public.resources
         (id, title, description, category, subject, file_url, file_name,
          file_size, file_type, uploaded_by, created_at)
         VALUES ($1, $2, $3, $4, $5, 'https://example.test/search.txt',
                 'search.txt', 10, 'text/plain', $6, $7)`,
        [
          resource.id,
          resource.title,
          resource.description,
          resource.category,
          resource.subject,
          user.id,
          createdAt,
        ],
      );
    }

    for (const item of lostItems) {
      await pool.query(
        `INSERT INTO public.lost_items
         (id, user_id, title, description, category, location, status, created_at)
         VALUES ($1, $2, $3, $4, $5, 'Test campus', $6, $7)`,
        [
          item.id,
          user.id,
          item.title,
          item.description,
          item.category,
          item.status,
          createdAt,
        ],
      );
    }
  });

  test.afterAll(async () => {
    await context?.close();
    if (!pool) return;
    try {
      await pool.query("DELETE FROM public.resources WHERE id = ANY($1::uuid[])", [
        resources.map((resource) => resource.id),
      ]);
      await pool.query("DELETE FROM public.lost_items WHERE id = ANY($1::uuid[])", [
        lostItems.map((item) => item.id),
      ]);
      await deleteUsers(pool, users);
    } finally {
      await pool.end();
    }
  });

  test("resource search keeps literal matching, filters, count, and stable pages", async () => {
    const page = await context.newPage();
    try {
      const eligible = resources.filter((resource) => resource.category === "notes");
      const normalExpected = eligible.map((resource) => resource.id).sort();
      await assertSearchPages(
        page,
        "/resources",
        { search: "eedl", category: "notes" },
        normalExpected,
        pageSizes.normal,
        "resources",
      );

      const punctuationCases = [
        {
          search: "%",
          rows: eligible.filter((resource) => resource.title.includes("%")),
        },
        {
          search: "_",
          rows: eligible.filter((resource) => resource.title.includes("_")),
        },
        {
          search: "\\",
          rows: eligible.filter((resource) => resource.title.includes("\\")),
        },
        {
          search: "%_\\",
          rows: eligible.filter((resource) =>
            resource.title.includes("%_\\"),
          ),
        },
      ];

      for (const { search, rows } of punctuationCases) {
        await assertSearchPages(
          page,
          "/resources",
          { search, category: "notes" },
          rows.map((row) => row.id).sort(),
          pageSizes.literal,
          "resources",
        );
      }
    } finally {
      await page.close();
    }
  });

  test("lost-item search keeps literal matching, active filters, count, and stable pages", async () => {
    const page = await context.newPage();
    try {
      const eligible = lostItems.filter(
        (item) => item.category === "other" && item.status === "lost",
      );
      const normalExpected = eligible.map((item) => item.id).sort();
      await assertSearchPages(
        page,
        "/lost-and-found",
        { search: "eedl", category: "other", status: "lost" },
        normalExpected,
        pageSizes.normal,
        "items",
      );

      const punctuationCases = [
        {
          search: "%",
          rows: eligible.filter((item) => item.title.includes("%")),
        },
        {
          search: "_",
          rows: eligible.filter((item) => item.title.includes("_")),
        },
        {
          search: "\\",
          rows: eligible.filter((item) => item.title.includes("\\")),
        },
        {
          search: "%_\\",
          rows: eligible.filter((item) => item.title.includes("%_\\")),
        },
      ];

      for (const { search, rows } of punctuationCases) {
        await assertSearchPages(
          page,
          "/lost-and-found",
          { search, category: "other", status: "lost" },
          rows.map((row) => row.id).sort(),
          pageSizes.literal,
          "items",
        );
      }
    } finally {
      await page.close();
    }
  });
});
