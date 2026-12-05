import { expect, test, type BrowserContext } from "@playwright/test";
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

const warmupCount = 3;
const sampleCount = 20;

function percentile(samples: number[], fraction: number): number {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * fraction) - 1] ?? 0;
}

test.describe("Resource search timing sample", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(
    !phase08Enabled,
    "Requires the isolated Phase 08 PostgreSQL and production app fixture",
  );

  let pool: Pool;
  let users: Phase08User[] = [];
  let student: Phase08User;
  let context: BrowserContext;
  let resourceIds: string[] = [];
  const searchTerm = "synt";

  test.beforeAll(async ({ browser }) => {
    pool = createOwnerPool();
    users = await createUsers(pool, ["student", "student", "student"]);
    [student] = users;
    context = await createUserContext(browser, student);

    await pool.query(
      `INSERT INTO public.assignments (user_id, title, due_date)
       SELECT ($1::uuid[])[((seq - 1) % 3) + 1],
              'Synthetic timing assignment ' || seq,
              NOW() + (seq * INTERVAL '1 day')
       FROM generate_series(1, 7) AS series(seq)`,
      [users.map((user) => user.id)],
    );
    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO public.resources
       (title, description, category, subject, file_url, file_name,
        file_size, file_type, uploaded_by, created_at)
       SELECT $1 || ' resource ' || seq,
              'Synthetic timing fixture',
              'notes',
              'Timing subject',
              'https://example.test/timing.pdf',
              'timing.pdf',
              100,
              'application/pdf',
              $2,
              NOW() - (seq * INTERVAL '1 minute')
       FROM generate_series(1, 12) AS series(seq)
       RETURNING id`,
      [searchTerm, student.id],
    );
    resourceIds = inserted.rows.map((row) => row.id);
  });

  test.afterAll(async () => {
    await context?.close();
    if (!pool) return;
    try {
      if (resourceIds.length > 0) {
        await pool.query(
          "DELETE FROM public.resources WHERE id = ANY($1::uuid[])",
          [resourceIds],
        );
      }
      await deleteUsers(pool, users);
    } finally {
      await pool.end();
    }
  });

  test("records warm browser timings for one fixed search", async () => {
    const page = await context.newPage();
    const url = `${appBaseURL}/resources?search=${encodeURIComponent(searchTerm)}&page=1&pageSize=12`;
    const expectedTitle = `${searchTerm} resource 1`;
    const samples: Array<{
      requestId: string | null;
      usefulContentMs: number;
      ttfbMs: number;
      responseDownloadMs: number;
      postResponseReadyMs: number;
      encodedBodyBytes: number;
    }> = [];

    try {
      for (let index = 0; index < warmupCount + sampleCount; index += 1) {
        const startedAt = performance.now();
        const response = await page.goto(url, { waitUntil: "domcontentloaded" });
        expect(response?.status()).toBe(200);
        await expect(
          page.getByRole("heading", { name: expectedTitle, exact: true }),
        ).toBeVisible();
        await expect(page.locator("main h3")).toHaveCount(12);
        await expect(
          page.getByRole("heading", {
            name: `${searchTerm} resource 12`,
            exact: true,
          }),
        ).toBeVisible();
        const usefulContentMs = performance.now() - startedAt;
        const navigation = await page.evaluate(() => {
          const entry = performance.getEntriesByType(
            "navigation",
          )[0] as PerformanceNavigationTiming;
          return {
            responseStart: entry.responseStart,
            responseEnd: entry.responseEnd,
            postResponseReadyMs: performance.now() - entry.responseEnd,
            encodedBodySize: entry.encodedBodySize,
          };
        });

        if (index >= warmupCount) {
          const requestId = response!.headers()["x-request-id"] ?? null;
          expect(requestId).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
          );
          samples.push({
            requestId,
            usefulContentMs,
            ttfbMs: navigation.responseStart,
            responseDownloadMs: navigation.responseEnd - navigation.responseStart,
            postResponseReadyMs: navigation.postResponseReadyMs,
            encodedBodyBytes: navigation.encodedBodySize,
          });
        }
      }

      console.log(
        "RESOURCE_SEARCH_TIMING_SAMPLES",
        JSON.stringify({
          role: "student",
          route: "/resources",
          filters: { search: "synt", page: 1, pageSize: 12 },
          dataset: { resources: 12, profiles: 3, assignments: 7 },
          warmupCount,
          samples: sampleCount,
          p50: {
            usefulContentMs: percentile(
              samples.map((sample) => sample.usefulContentMs),
              0.5,
            ),
            ttfbMs: percentile(samples.map((sample) => sample.ttfbMs), 0.5),
            responseDownloadMs: percentile(
              samples.map((sample) => sample.responseDownloadMs),
              0.5,
            ),
            postResponseReadyMs: percentile(
              samples.map((sample) => sample.postResponseReadyMs),
              0.5,
            ),
            encodedBodyBytes: percentile(
              samples.map((sample) => sample.encodedBodyBytes),
              0.5,
            ),
          },
          p95: {
            usefulContentMs: percentile(
              samples.map((sample) => sample.usefulContentMs),
              0.95,
            ),
            ttfbMs: percentile(samples.map((sample) => sample.ttfbMs), 0.95),
            responseDownloadMs: percentile(
              samples.map((sample) => sample.responseDownloadMs),
              0.95,
            ),
            postResponseReadyMs: percentile(
              samples.map((sample) => sample.postResponseReadyMs),
              0.95,
            ),
            encodedBodyBytes: percentile(
              samples.map((sample) => sample.encodedBodyBytes),
              0.95,
            ),
          },
          sampleDetails: samples,
        }),
      );
    } finally {
      await page.close();
    }
  });
});
