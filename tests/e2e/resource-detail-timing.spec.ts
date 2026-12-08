import { randomUUID } from "crypto";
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

test.describe("Resource detail timing sample", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(
    !phase08Enabled,
    "Requires the isolated Phase 08 PostgreSQL and production app fixture",
  );

  let pool: Pool;
  let users: Phase08User[] = [];
  let uploader: Phase08User;
  let viewer: Phase08User;
  let reviewer: Phase08User;
  let context: BrowserContext;
  let resourceId = "";
  const resourceIds: string[] = [];
  let resourceTitle = "";

  const readViews = async () => {
    const result = await pool.query<{ views: number }>(
      "SELECT views FROM public.resources WHERE id = $1",
      [resourceId],
    );
    return result.rows[0]?.views;
  };

  test.beforeAll(async ({ browser }) => {
    pool = createOwnerPool();
    users = await createUsers(pool, ["student", "student", "student"]);
    [uploader, viewer, reviewer] = users;
    context = await createUserContext(browser, viewer);
    resourceTitle = `Synthetic detail timing ${randomUUID()}`;
    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO public.resources
       (title, description, category, subject, file_url, file_name,
        file_size, file_type, uploaded_by, downloads, views)
       VALUES ($1, 'Synthetic detail response fixture', 'notes',
               'Timing subject', 'https://example.test/timing.txt',
               'timing.txt', 128, 'text/plain', $2, 0, 0)
       RETURNING id`,
      [resourceTitle, uploader.id],
    );
    resourceId = inserted.rows[0].id;
    resourceIds.push(resourceId);
    const fillerResources = await pool.query<{ id: string }>(
      `INSERT INTO public.resources
       (title, description, category, subject, file_url, file_name,
        file_size, file_type, uploaded_by, downloads, views)
       SELECT 'Synthetic detail filler ' || seq,
              'Synthetic timing dataset filler',
              'notes',
              'Timing subject',
              'https://example.test/timing-filler.txt',
              'timing-filler.txt',
              128,
              'text/plain',
              $1,
              0,
              0
       FROM generate_series(1, 11) AS series(seq)
       RETURNING id`,
      [uploader.id],
    );
    resourceIds.push(...fillerResources.rows.map((row) => row.id));
    await pool.query(
      `INSERT INTO public.assignments (user_id, title, due_date)
       SELECT ($1::uuid[])[((seq - 1) % 3) + 1],
              'Synthetic detail timing assignment ' || seq,
              NOW() + (seq * INTERVAL '1 day')
       FROM generate_series(1, 7) AS series(seq)`,
      [users.map((user) => user.id)],
    );
    await pool.query(
      `INSERT INTO public.ratings (resource_id, user_id, rating, comment)
       VALUES ($1, $2, 4, 'Synthetic visible rating')`,
      [resourceId, reviewer.id],
    );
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

  test("records detail response shape, view increments, and warm browser timings", async () => {
    const page = await context.newPage();
    const url = `${appBaseURL}/resources/${resourceId}`;
    const samples: Array<{
      pageRequestId: string | null;
      viewRequestId: string | null;
      detailContentMs: number;
      viewCountReadyMs: number;
      ttfbMs: number;
      responseDownloadMs: number;
      encodedBodyBytes: number;
    }> = [];
    let responseShape:
      | {
          title: string;
          subject: string;
          averageRating: string;
          reviewCount: string;
          downloads: string;
          views: number;
          uploader: string;
          fileTypeVisible: boolean;
        }
      | undefined;

    try {
      for (let index = 0; index < warmupCount + sampleCount; index += 1) {
        const startedAt = performance.now();
        const viewResponsePromise = page.waitForResponse(
          (response) =>
            response.url().includes(`/api/resources/${resourceId}/view`) &&
            response.request().method() === "POST",
        );
        const response = await page.goto(url, { waitUntil: "domcontentloaded" });
        expect(response?.status()).toBe(200);
        await expect(page.getByRole("heading", { name: resourceTitle })).toBeVisible();
        await expect(page.getByText("Timing subject", { exact: true })).toBeVisible();
        await expect(page.getByText("4.0", { exact: true })).toBeVisible();
        await expect(page.getByText("(1 reviews)", { exact: true })).toBeVisible();
        await expect(page.getByText("0 downloads", { exact: true })).toBeVisible();
        await expect(page.getByText(uploader.name, { exact: true })).toBeVisible();
        await expect(page.getByText("File type: text/plain", { exact: true })).toBeVisible();
        const detailContentMs = performance.now() - startedAt;

        const viewResponse = await viewResponsePromise;
        expect(viewResponse.status()).toBe(200);
        await expect.poll(readViews).toBe(1);
        await expect(page.getByText(/^\d+ views$/)).toHaveCount(0);
        const viewCountReadyMs = performance.now() - startedAt;
        const navigation = await page.evaluate(() => {
          const entry = performance.getEntriesByType(
            "navigation",
          )[0] as PerformanceNavigationTiming;
          return {
            responseStart: entry.responseStart,
            responseEnd: entry.responseEnd,
            encodedBodySize: entry.encodedBodySize,
          };
        });

        if (index >= warmupCount) {
          const pageRequestId = response!.headers()["x-request-id"] ?? null;
          const viewRequestId =
            viewResponse.headers()["x-request-id"] ?? null;
          expect(pageRequestId).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
          );
          expect(viewRequestId).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
          );
          samples.push({
            pageRequestId,
            viewRequestId,
            detailContentMs,
            viewCountReadyMs,
            ttfbMs: navigation.responseStart,
            responseDownloadMs: navigation.responseEnd - navigation.responseStart,
            encodedBodyBytes: navigation.encodedBodySize,
          });
        }

        responseShape = {
          title: await page.getByRole("heading", { name: resourceTitle }).textContent() ?? "",
          subject: await page.getByText("Timing subject", { exact: true }).textContent() ?? "",
          averageRating: await page.getByText("4.0", { exact: true }).textContent() ?? "",
          reviewCount: await page.getByText("(1 reviews)", { exact: true }).textContent() ?? "",
          downloads: await page.getByText("0 downloads", { exact: true }).textContent() ?? "",
          views: 1,
          uploader: await page.getByText(uploader.name, { exact: true }).textContent() ?? "",
          fileTypeVisible: await page.getByText("File type: text/plain", { exact: true }).isVisible(),
        };
      }

      console.log(
        "RESOURCE_DETAIL_TIMING_SAMPLES",
        JSON.stringify({
          role: "student",
          route: "/resources/[id]",
          dataset: { profiles: 3, resources: 12, assignments: 7, ratings: 1 },
          rule: "once per resource and signed-in session; preview, prefetch, and failed loads excluded",
          warmupCount,
          samples: sampleCount,
          responseShape,
          p50: {
            detailContentMs: percentile(
              samples.map((sample) => sample.detailContentMs),
              0.5,
            ),
            viewCountReadyMs: percentile(
              samples.map((sample) => sample.viewCountReadyMs),
              0.5,
            ),
            ttfbMs: percentile(samples.map((sample) => sample.ttfbMs), 0.5),
            responseDownloadMs: percentile(
              samples.map((sample) => sample.responseDownloadMs),
              0.5,
            ),
            encodedBodyBytes: percentile(
              samples.map((sample) => sample.encodedBodyBytes),
              0.5,
            ),
          },
          p95: {
            detailContentMs: percentile(
              samples.map((sample) => sample.detailContentMs),
              0.95,
            ),
            viewCountReadyMs: percentile(
              samples.map((sample) => sample.viewCountReadyMs),
              0.95,
            ),
            ttfbMs: percentile(samples.map((sample) => sample.ttfbMs), 0.95),
            responseDownloadMs: percentile(
              samples.map((sample) => sample.responseDownloadMs),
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

      await pool.query("DELETE FROM auth.users WHERE id = $1", [uploader.id]);
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await expect(
        page.getByRole("heading", { name: resourceTitle }),
      ).toBeVisible();
      await expect(page.getByText("Past user", { exact: true })).toHaveCount(2);
    } finally {
      await page.close();
    }
  });
});
