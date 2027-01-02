import { randomUUID } from "crypto";
import { expect, test, type BrowserContext } from "@playwright/test";
import type { Pool } from "pg";
import { ADMIN_TABS } from "../../lib/admin-tabs";
import {
  accountReference, adminBoundaryQuery, adminListQuery, adminPageSize,
  encodeAdminCursor, getAdminListQuery, parseAdminCursor, type AdminCursor,
} from "../../lib/admin-pagination";
import {
  appBaseURL,
  createOwnerPool,
  createUserContext,
  createUsers,
  deleteUsers,
  phase08Enabled,
  type Phase08User,
} from "./phase08-fixture";

test.describe("PostgreSQL admin keyset traversal", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(!phase08Enabled, "Requires disposable PostgreSQL");
  const prefix = `pagination-${randomUUID()}`;
  let db: Pool;
  let owner: string;
  const tables = {
    users: ["profiles", "name", "created_at"],
    resources: ["resources", "title", "created_at"],
    "lost-found": ["lost_items", "title", "created_at"],
    feedback: ["feedback", "subject", "created_at"],
    "audit-log": ["security_audit_log", "event_type", "created_at"],
    archive: ["lost_items_archive", "title", "archived_at"],
  } as const;

  test.beforeAll(async () => {
    db = createOwnerPool();
    await db.query(`INSERT INTO auth.users (email, encrypted_password, email_confirmed_at, raw_user_meta_data)
      SELECT $1 || '-' || i || '@example.test', 'disposable-hash', NOW(), jsonb_build_object('name', $1 || '-' || i)
      FROM generate_series(1,10000) i`, [prefix]);
    owner = (await db.query("SELECT id FROM profiles WHERE name = $1", [`${prefix}-1`])).rows[0].id;
    await db.query(`INSERT INTO resources(title, category, subject, file_url, file_name, uploaded_by)
      SELECT $1 || '-' || i, 'notes', 'literal %_\\ fixture', '/api/files/' || gen_random_uuid(), 'fixture.pdf', $2
      FROM generate_series(1,10000) i`, [prefix, owner]);
    await db.query(`INSERT INTO lost_items(user_id,title,description,category,location)
      SELECT $2, $1 || '-' || i, 'fixture', 'other', 'fixture' FROM generate_series(1,10000)i`, [prefix, owner]);
    await db.query(`INSERT INTO feedback(user_id,type,subject,description)
      SELECT $2, 'other', $1 || '-' || i, 'literal %_\\ fixture' FROM generate_series(1,10000)i`, [prefix, owner]);
    await db.query(`INSERT INTO security_audit_log(event_type,severity,user_id)
      SELECT $1 || '-' || i,'low',$2 FROM generate_series(1,10000)i`, [prefix, owner]);
    await db.query(`INSERT INTO lost_items_archive(id,user_id,title,description,category,location,status)
      SELECT gen_random_uuid(),$2,$1 || '-' || i,'fixture','other','fixture','lost' FROM generate_series(1,10000)i`, [prefix, owner]);
    for (const [table, field, timestamp] of Object.values(tables)) {
      await db.query(`UPDATE ${table} SET ${timestamp} = CASE
        WHEN split_part(${field}, $1, 2)::int <= 53 THEN NULL
        WHEN split_part(${field}, $1, 2)::int <= 110 THEN '2026-01-01 00:00:00.123456+00'::timestamptz
        ELSE '2026-01-01'::timestamptz + split_part(${field}, $1, 2)::int * interval '1 microsecond' END
        WHERE ${field} LIKE $2`, [`${prefix}-`, `${prefix}-%`]);
    }
  });

  test.afterAll(async () => {
    if (!db) return;
    try {
      for (const [table, field] of Object.values(tables).reverse()) {
        if (table !== "profiles") await db.query(`DELETE FROM ${table} WHERE ${field} LIKE $1`, [`${prefix}-%`]);
      }
      await db.query("DELETE FROM auth.users WHERE email LIKE $1", [`${prefix}-%`]);
    } finally { await db.end(); }
  });

  for (const tab of ADMIN_TABS) {
    for (const isAdmin of [true, false]) {
      test(`${tab} ${isAdmin ? "admin" : "moderator"} traverses 10000 nullable rows in both directions`, async () => {
        const [table, field, timestamp] = tables[tab];
        const expected = (await db.query(`SELECT id FROM ${table} WHERE ${field} LIKE $1 ORDER BY ${timestamp} DESC NULLS FIRST, id DESC`, [`${prefix}-%`])).rows.map(row => row.id);
        expect(expected).toHaveLength(10000);
        const seen: string[] = [];
        const pages: string[][] = [];
        let cursor: AdminCursor | null = null;
        let lastRows: Array<{ id: string; cursor_time: string | null }> = [];
        const fetchPage = async (value: AdminCursor | null) => {
          let internal = value;
          if (value && tab === "users" && !isAdmin) {
            const boundary = adminBoundaryQuery(value, prefix);
            const resolved = await db.query(boundary.text, boundary.values);
            expect(resolved.rows).toHaveLength(1);
            internal = { ...value, id: resolved.rows[0].id };
          }
          const sql = adminListQuery(getAdminListQuery(tab, isAdmin), tab, isAdmin, prefix, internal);
          const result = await db.query(sql.text, sql.values);
          expect(result.rows.length).toBeLessThanOrEqual(adminPageSize(tab) + 1);
          const rows = result.rows.slice(0, adminPageSize(tab));
          if (value?.direction === "previous") rows.reverse();
          return { rows, more: result.rows.length > adminPageSize(tab) };
        };
        const boundaryCursor = (row: { id: string; cursor_time: string | null }, direction: "next" | "previous"): AdminCursor => {
          const value = { tab, direction, timestamp: row.cursor_time, id: tab === "users" && !isAdmin ? accountReference(row.id) : row.id };
          const encoded = encodeAdminCursor(value);
          expect(parseAdminCursor(encoded, tab, isAdmin)).toEqual(value);
          if (tab === "users" && !isAdmin) expect(Buffer.from(encoded, "base64url").toString()).not.toContain(row.id);
          return value;
        };
        for (;;) {
          const page = await fetchPage(cursor);
          const ids = page.rows.map(row => row.id);
          expect(ids).toEqual(expected.slice(seen.length, seen.length + ids.length));
          seen.push(...ids);
          pages.push(ids);
          lastRows = page.rows;
          if (!page.more) break;
          cursor = boundaryCursor(page.rows[page.rows.length - 1], "next");
        }
        expect(seen).toEqual(expected);
        expect(new Set(seen).size).toBe(expected.length);
        const reversed = [...lastRows.map(row => row.id)].reverse();
        for (let i = pages.length - 2; i >= 0; i--) {
          const page = await fetchPage(boundaryCursor(lastRows[0], "previous"));
          expect(page.rows.map(row => row.id)).toEqual(pages[i]);
          lastRows = page.rows;
          reversed.push(...page.rows.map(row => row.id).reverse());
        }
        expect(reversed).toEqual([...expected].reverse());
      });
    }
  }

  for (const tab of ADMIN_TABS) {
    test(`${tab} handles empty, exact and nullable partition boundaries`, async () => {
      const client = await db.connect();
      const [table, field, timestamp] = tables[tab];
      const size = adminPageSize(tab);
      const marker = `${prefix}-partition`;
      try {
        for (const distribution of ["null", "nonnull", "mixed"]) {
          for (const count of [0, 1, size - 1, size, size + 1, size * 2]) {
            await client.query("BEGIN");
            await client.query(`UPDATE ${table} SET ${field} = $1,
              ${timestamp} = CASE WHEN $3 = 'null' OR ($3 = 'mixed' AND id IN
                (SELECT id FROM ${table} WHERE ${field} LIKE $2 ORDER BY id LIMIT $4)) THEN NULL
                ELSE '2026-01-01'::timestamptz END
              WHERE id IN (SELECT id FROM ${table} WHERE ${field} LIKE $2 ORDER BY id LIMIT $5)`,
            [marker, `${prefix}-%`, distribution, size, count]);
            const expected = (await client.query(`SELECT id FROM ${table} WHERE ${field} = $1
              ORDER BY ${timestamp} DESC NULLS FIRST, id DESC`, [marker])).rows.map(row => row.id);
            expect(expected).toHaveLength(count);
            const pages: Array<Array<{ id: string; cursor_time: string | null }>> = [];
            let cursor: AdminCursor | null = null;
            for (;;) {
              const sql = adminListQuery(getAdminListQuery(tab, true), tab, true, marker, cursor);
              const result = await client.query(sql.text, sql.values);
              expect(result.rows.length).toBeLessThanOrEqual(size + 1);
              const rows = result.rows.slice(0, size);
              pages.push(rows);
              if (result.rows.length <= size) break;
              const last = rows[rows.length - 1];
              cursor = { tab, direction: "next", timestamp: last.cursor_time, id: last.id };
            }
            expect(pages.flat().map(row => row.id)).toEqual(expected);
            for (let i = pages.length - 1; i > 0; i--) {
              const first = pages[i][0];
              const sql = adminListQuery(getAdminListQuery(tab, true), tab, true, marker,
                { tab, direction: "previous", timestamp: first.cursor_time, id: first.id });
              const result = await client.query(sql.text, sql.values);
              expect(result.rows.slice(0, size).reverse().map(row => row.id)).toEqual(pages[i - 1].map(row => row.id));
            }
            await client.query("ROLLBACK");
          }
        }
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    });
  }

  test("moderator stale boundaries recover without substituting another account", async () => {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const row = (await client.query("SELECT id, created_at::text AS stamp FROM profiles WHERE name = $1", [`${prefix}-1`])).rows[0];
      const cursor: AdminCursor = { tab: "users", direction: "next", timestamp: row.stamp, id: accountReference(row.id) };
      const resolve = async (search = prefix) => {
        const sql = adminBoundaryQuery(cursor, search);
        return (await client.query(sql.text, sql.values)).rows;
      };
      expect(await resolve()).toEqual([{ id: row.id }]);
      expect(await resolve("no matching permitted name")).toEqual([]);
      await client.query("UPDATE profiles SET created_at = NOW() WHERE id = $1", [row.id]);
      expect(await resolve()).toEqual([]);
      await client.query("UPDATE profiles SET created_at = NULL, name = 'changed fixture' WHERE id = $1", [row.id]);
      expect(await resolve()).toEqual([]);
      await client.query("DELETE FROM auth.users WHERE id = $1", [row.id]);
      expect(await resolve()).toEqual([]);
      const unknown = adminBoundaryQuery({ ...cursor, id: "acct-000000000000000000000000" }, prefix);
      expect((await client.query(unknown.text, unknown.values)).rows).toEqual([]);
    } finally { await client.query("ROLLBACK"); client.release(); }
  });

  test("newer insertions appear after refresh without omitting existing traversal rows", async () => {
    const id = "ffffffff-ffff-ffff-ffff-ffffffffffff";
    const expected = (await db.query("SELECT id FROM resources WHERE title LIKE $1 ORDER BY created_at DESC NULLS FIRST,id DESC", [`${prefix}-%`])).rows.map(row => row.id);
    let cursor: AdminCursor | null = null;
    const seen: string[] = [];
    try {
      for (;;) {
        const sql = adminListQuery(getAdminListQuery("resources", true), "resources", true, prefix, cursor);
        const result = await db.query(sql.text, sql.values);
        const page = result.rows.slice(0, 50);
        seen.push(...page.map(row => row.id));
        if (cursor === null) {
          await db.query(`INSERT INTO resources(id,title,category,subject,file_url,file_name,uploaded_by,created_at)
            VALUES($1,$2,'notes','new fixture','https://example.test/new.pdf','new.pdf',$3,NULL)`, [id, `${prefix}-new`, owner]);
          const refresh = await db.query(sql.text, sql.values);
          expect(refresh.rows[0].id).toBe(id);
        }
        if (result.rows.length <= 50) break;
        const last = page.at(-1)!;
        cursor = { tab: "resources", direction: "next", timestamp: last.cursor_time, id: last.id };
      }
      expect(seen).toEqual(expected);
      for (const query of ["%_\\", "%_\\ not present"]) {
        const sql = adminListQuery(getAdminListQuery("resources", false), "resources", false, query, null);
        const result = await db.query(sql.text, sql.values);
        expect(result.rows.length).toBe(query === "%_\\" ? 51 : 0);
      }
    } finally { await db.query("DELETE FROM resources WHERE id = $1 AND title = $2", [id, `${prefix}-new`]); }
  });

  test("searches permitted account references across audit and archive pages", async () => {
    for (const tab of ["audit-log", "archive"] as const) {
      const [table, , timestamp] = tables[tab];
      const expected = (await db.query(`SELECT id FROM ${table} WHERE user_id = $1 ORDER BY ${timestamp} DESC NULLS FIRST,id DESC`, [owner])).rows.map(row => row.id);
      let cursor: AdminCursor | null = null;
      const seen: string[] = [];
      for (;;) {
        const sql = adminListQuery(getAdminListQuery(tab, false), tab, false, accountReference(owner), cursor);
        const result = await db.query(sql.text, sql.values);
        const page = result.rows.slice(0, adminPageSize(tab));
        seen.push(...page.map(row => row.id));
        if (result.rows.length <= adminPageSize(tab)) break;
        const last = page.at(-1)!;
        cursor = { tab, direction: "next", timestamp: last.cursor_time, id: last.id };
      }
      expect(seen).toEqual(expected);
      expect(seen).toHaveLength(10000);
      const forbidden = adminListQuery(getAdminListQuery(tab, false), tab, false, owner, null);
      expect((await db.query(forbidden.text, forbidden.values)).rows).toEqual([]);
    }
  });

  test("records read-only query plans and moderator lookup cost on the 10000-row fixture", async () => {
    console.log("P03_POSTGRES", (await db.query("SELECT version() AS version")).rows[0].version);
    for (const tab of ADMIN_TABS) {
      const [table, field, timestamp] = tables[tab];
      const row = (await db.query(`SELECT id, ${timestamp}::text AS stamp FROM ${table}
        WHERE ${field} LIKE $1 ORDER BY ${timestamp} DESC NULLS FIRST, id DESC OFFSET 9000 LIMIT 1`, [`${prefix}-%`])).rows[0];
      const cursor: AdminCursor = { tab, direction: "next", timestamp: row.stamp, id: row.id };
      const cases = [
        { label: "original-capped", text: getAdminListQuery(tab, false), values: [] as (string | number | null)[] },
        { label: "first-unfiltered", ...adminListQuery(getAdminListQuery(tab, false), tab, false, "", null) },
        { label: "deep-unfiltered", ...adminListQuery(getAdminListQuery(tab, false), tab, false, "", cursor) },
        { label: "first", ...adminListQuery(getAdminListQuery(tab, false), tab, false, prefix, null) },
        { label: "deep", ...adminListQuery(getAdminListQuery(tab, false), tab, false, prefix, cursor) },
      ];
      if (tab === "users") cases.push({ label: "reference-lookup", ...adminBoundaryQuery({ ...cursor, id: accountReference(row.id) }, prefix) });
      for (const query of cases) {
        const plan = await db.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query.text}`, query.values);
        console.log("P03_QUERY_PLAN", JSON.stringify({ tab, label: query.label, fixtureRows: 10000,
          pageSize: adminPageSize(tab), text: query.text, parameters: query.values, plan: plan.rows[0]["QUERY PLAN"] }));
      }
    }
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      await client.query("UPDATE profiles SET created_at = NULL WHERE name LIKE $1", [`${prefix}-%`]);
      const row = (await client.query("SELECT id FROM profiles WHERE name LIKE $1 ORDER BY id DESC OFFSET 9000 LIMIT 1", [`${prefix}-%`])).rows[0];
      const cursor: AdminCursor = { tab: "users", direction: "next", timestamp: null, id: accountReference(row.id) };
      const lookup = adminBoundaryQuery(cursor, prefix);
      const page = adminListQuery(getAdminListQuery("users", false), "users", false, prefix, { ...cursor, id: row.id });
      const plans = [];
      for (const query of [lookup, page]) {
        plans.push((await client.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query.text}`, query.values)).rows[0]["QUERY PLAN"]);
      }
      const started = performance.now();
      const resolved = await client.query(lookup.text, lookup.values);
      expect(resolved.rows).toEqual([{ id: row.id }]);
      const result = await client.query(page.text, page.values);
      console.log("P03_LOOKUP_COST", JSON.stringify({ distribution: "10000 null timestamps", statements: 2,
        returnedRows: result.rows.length, elapsedMs: performance.now() - started, lookup, page, plans }));
    } finally { await client.query("ROLLBACK"); client.release(); }
  });
});

test.describe("Admin dashboard tab behavior", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(!phase08Enabled, "Requires the isolated Phase 08 PostgreSQL fixture");

  let pool: Pool;
  let users: Phase08User[] = [];
  let adminContext: BrowserContext;
  let moderatorContext: BrowserContext;
  let studentContext: BrowserContext;
  const fixturePrefix = `admin-tabs-${randomUUID()}`;

  test.beforeAll(async ({ browser }) => {
    pool = createOwnerPool();
    users = await createUsers(pool, ["admin", "student", "moderator"]);
    adminContext = await createUserContext(browser, users[0]);
    studentContext = await createUserContext(browser, users[1]);
    moderatorContext = await createUserContext(browser, users[2]);

    await pool.query(
      `INSERT INTO public.resources
       (title, description, category, subject, file_url, file_name, uploaded_by)
       VALUES ($1, 'Synthetic admin tab fixture', 'notes', $3,
               'https://example.test/admin-tabs.pdf', 'admin-tabs.pdf', $2)`,
      [`${fixturePrefix} resource`, users[0].id, "Admin tabs %_\\"],
    );
    await pool.query(
      `INSERT INTO public.security_audit_log
       (event_type, severity, user_id, ip_address, message)
       VALUES ('admin_tabs_test', 'low', $1, '198.51.100.18', $2)`,
      [users[0].id, `${fixturePrefix} audit message`],
    );
  });

  test.afterAll(async () => {
    await adminContext?.close();
    await moderatorContext?.close();
    await studentContext?.close();
    if (pool) {
      try {
        await pool.query("DELETE FROM public.resources WHERE title = $1", [
          `${fixturePrefix} resource`,
        ]);
        await pool.query(
          "DELETE FROM public.security_audit_log WHERE message = $1",
          [`${fixturePrefix} audit message`],
        );
        await deleteUsers(pool, users);
      } finally {
        await pool.end();
      }
    }
  });

  test("loads the selected tab and enforces role-specific access", async () => {
    const adminPage = await adminContext.newPage();
    const moderatorPage = await moderatorContext.newPage();
    const studentPage = await studentContext.newPage();

    try {
      const usersResponse = await adminPage.goto(`${appBaseURL}/admin`);
      expect(usersResponse?.status()).toBe(200);
      await expect(adminPage.getByRole("tab", { name: "Users" })).toHaveAttribute(
        "data-state",
        "active",
      );
      await adminPage.getByRole("tab", { name: "Resources" }).click();
      await expect(adminPage).toHaveURL(/\/admin\?tab=resources$/);
      await expect(
        adminPage.getByText(`${fixturePrefix} resource`, { exact: true }),
      ).toBeVisible();

      await moderatorPage.goto(`${appBaseURL}/admin?tab=audit-log`);
      await expect(
        moderatorPage.getByText("admin_tabs_test", { exact: true }),
      ).toBeVisible();
      await expect(moderatorPage.locator("body")).not.toContainText(
        "198.51.100.18",
      );
      await expect(moderatorPage.locator("body")).not.toContainText(
        `${fixturePrefix} audit message`,
      );

      await moderatorPage.getByLabel("Search all records in this tab").fill(`${fixturePrefix} audit message`);
      await expect(moderatorPage.getByLabel("Search all records in this tab")).toHaveValue(`${fixturePrefix} audit message`);
      await moderatorPage.getByLabel("Search all records in this tab").press("Enter");
      await expect(moderatorPage).toHaveURL(new RegExp(`q=${fixturePrefix}\\+audit\\+message$`));
      await expect(moderatorPage.getByRole("status")).toHaveText("No matching records.");

      await adminPage.getByLabel("Search all records in this tab").fill("%_\\");
      await adminPage.getByLabel("Search all records in this tab").press("Enter");
      await expect(adminPage.getByText(`${fixturePrefix} resource`, { exact: true })).toBeVisible();
      await adminPage.getByLabel("Search all records in this tab").fill("%_\\ missing");
      await adminPage.getByLabel("Search all records in this tab").press("Enter");
      await expect(adminPage.getByRole("status")).toHaveText("No matching records.");

      await studentPage.goto(`${appBaseURL}/admin?tab=resources`);
      await expect(studentPage).toHaveURL(/\/dashboard$/);
      await expect(
        studentPage.getByRole("heading", { name: "Admin Dashboard" }),
      ).toHaveCount(0);
    } finally {
      await adminPage.close();
      await moderatorPage.close();
      await studentPage.close();
    }
  });

  for (const tab of ADMIN_TABS) {
    test(`${tab} navigation reaches beyond its old cap and dataset search resets navigation`, async () => {
      const marker = `${fixturePrefix}-${tab}`;
      const count = tab === "audit-log" ? 201 : tab === "archive" || tab === "feedback" ? 101 : tab === "resources" ? 201 : 51;
      const definitions = {
        users: { table: "auth.users", field: "email", insert: `INSERT INTO auth.users(email,encrypted_password,email_confirmed_at,raw_user_meta_data)
          SELECT $1 || '-' || lpad(i::text,4,'0') || '@example.test','disposable-hash',NOW(),jsonb_build_object('name',$1 || '-' || lpad(i::text,4,'0')) FROM generate_series(1,$2::int)i`, values: [marker, count] },
        resources: { table: "resources", field: "title", insert: `INSERT INTO resources(title,category,subject,file_url,file_name,uploaded_by)
          SELECT $1 || '-' || lpad(i::text,4,'0'),'notes','fixture','https://example.test/fixture.pdf','fixture.pdf',$3 FROM generate_series(1,$2::int)i`, values: [marker, count, users[0].id] },
        "lost-found": { table: "lost_items", field: "title", insert: `INSERT INTO lost_items(title,description,category,location,user_id)
          SELECT $1 || '-' || lpad(i::text,4,'0'),'fixture','other','fixture',$3 FROM generate_series(1,$2::int)i`, values: [marker, count, users[0].id] },
        feedback: { table: "feedback", field: "subject", insert: `INSERT INTO feedback(subject,description,type,user_id)
          SELECT $1 || '-' || lpad(i::text,4,'0'),'fixture','other',$3 FROM generate_series(1,$2::int)i`, values: [marker, count, users[0].id] },
        "audit-log": { table: "security_audit_log", field: "event_type", insert: `INSERT INTO security_audit_log(event_type,severity,user_id)
          SELECT $1 || '-' || lpad(i::text,4,'0'),'low',$3 FROM generate_series(1,$2::int)i`, values: [marker, count, users[0].id] },
        archive: { table: "lost_items_archive", field: "title", insert: `INSERT INTO lost_items_archive(title,description,category,location,status,user_id)
          SELECT $1 || '-' || lpad(i::text,4,'0'),'fixture','other','fixture','lost',$3 FROM generate_series(1,$2::int)i`, values: [marker, count, users[0].id] },
      };
      const fixture = definitions[tab];
      const page = await (tab === "users" ? moderatorContext : adminContext).newPage();
      try {
        await pool.query(fixture.insert, fixture.values);
        const source = tab === "users" ? "profiles" : fixture.table;
        const field = tab === "users" ? "name" : fixture.field;
        const stamp = tab === "archive" ? "archived_at" : "created_at";
        const expected = (await pool.query(`SELECT id, ${field} AS label FROM ${source} WHERE ${field} LIKE $1
          ORDER BY ${stamp} DESC NULLS FIRST,id DESC`, [`${marker}-%`])).rows;
        await page.goto(`${appBaseURL}/admin?${new URLSearchParams({ tab, q: marker })}`);
        const searchInput = page.getByLabel("Search all records in this tab");
        await expect(page.locator('input[placeholder^="Search"]')).toHaveCount(1);
        await expect(searchInput).toHaveAttribute("name", "q");
        await expect(page.getByRole("button", { name: "Search records", exact: true })).toHaveCount(0);
        for (const width of [390, 768, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await expect(searchInput).toBeVisible();
          let layout = { width: 0, top: 0, panelTop: 0, fits: false };
          await expect.poll(async () => {
            layout = await searchInput.evaluate((input) => {
              const panel = input.closest('[role="tabpanel"]')!;
              const box = input.getBoundingClientRect();
              return { width: box.width, top: box.top, panelTop: panel.getBoundingClientRect().top,
                fits: document.documentElement.scrollWidth <= window.innerWidth };
            });
            return { fits: layout.fits, usableWidth: layout.width > 150, originalTop: layout.top - layout.panelTop < 100 };
          }).toEqual({ fits: true, usableWidth: true, originalTop: true });
          expect(layout.fits).toBe(true);
          expect(layout.width).toBeGreaterThan(150);
          expect(layout.top - layout.panelTop).toBeLessThan(100);
          await expect(page.getByRole("link", { name: "Clear search", exact: true })).toBeVisible();
          console.log("ADMIN_SEARCH_LAYOUT", JSON.stringify({ tab, viewportWidth: width, ...layout }));
        }
        const nav = page.getByRole("navigation", { name: "Admin list pagination" });
        await expect(page.getByText(expected[0].label, { exact: true })).toBeVisible();
        await expect(page.getByText(expected.at(-1)!.label, { exact: true })).toHaveCount(0);
        const next = nav.getByRole("link", { name: "Next page", exact: true });
        const href = await next.getAttribute("href");
        expect(new URL(href!, appBaseURL).searchParams.get("q")).toBe(marker);
        const cursor = new URL(href!, appBaseURL).searchParams.get("cursor")!;
        const decoded = JSON.parse(Buffer.from(cursor, "base64url").toString());
        if (tab === "users") {
          expect(decoded.id).toBe(accountReference(expected[49].id));
          for (const row of expected) expect(JSON.stringify(decoded)).not.toContain(row.id);
        }
        await next.click();
        await expect(page.getByText(expected[adminPageSize(tab)].label, { exact: true })).toBeVisible();
        const previousHref = await nav.getByRole("link", { name: "Previous page", exact: true }).getAttribute("href");
        expect(new URL(previousHref!, appBaseURL).searchParams.get("q")).toBe(marker);
        if (tab === "users") {
          const reverse = JSON.parse(Buffer.from(new URL(previousHref!, appBaseURL).searchParams.get("cursor")!, "base64url").toString());
          expect(reverse.id).toBe(accountReference(expected[50].id));
          for (const row of expected) expect(JSON.stringify(reverse)).not.toContain(row.id);
        }
        await nav.getByRole("link", { name: "Previous page", exact: true }).click();
        await expect(page.getByText(expected[0].label, { exact: true })).toBeVisible();
        await nav.getByRole("link", { name: "Next page", exact: true }).click();
        await expect(page.getByText(expected[adminPageSize(tab)].label, { exact: true })).toBeVisible();
        if (count === adminPageSize(tab) + 1) {
          await expect(nav.getByRole("link", { name: "Next page", exact: true })).toHaveCount(0);
        }
        await page.getByRole("link", { name: "Clear search", exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`/admin\\?tab=${tab}$`));
        await expect(searchInput).toHaveValue("");
        await expect(nav.getByRole("link", { name: "Next page", exact: true })).toBeVisible();
        await searchInput.fill(expected.at(-1)!.label);
        expect(new URL(page.url()).searchParams.has("q")).toBe(false);
        await page.goto(`${appBaseURL}/admin?${new URLSearchParams({ tab, q: marker, cursor })}`);
        await searchInput.fill(expected.at(-1)!.label);
        expect(new URL(page.url()).searchParams.get("q")).toBe(marker);
        expect(new URL(page.url()).searchParams.get("cursor")).toBe(cursor);
        await page.getByLabel("Search all records in this tab").press("Enter");
        await expect(page.getByText(expected.at(-1)!.label, { exact: true })).toBeVisible();
        expect(new URL(page.url()).searchParams.has("cursor")).toBe(false);
        await expect(nav.getByRole("link", { name: "Next page", exact: true })).toHaveCount(0);
        await pool.query(`DELETE FROM ${fixture.table} WHERE id = $1`, [expected.at(-1)!.id]);
        await page.reload();
        await expect(nav.getByRole("status")).toHaveText("No matching records.");
        await page.getByLabel("Search all records in this tab").fill(`${marker}-missing`);
        await page.getByLabel("Search all records in this tab").press("Enter");
        await expect(nav.getByRole("status")).toHaveText("No matching records.");
        await expect(nav.getByRole("link", { name: "First page", exact: true })).toBeVisible();
        await page.goto(`${appBaseURL}/admin?${new URLSearchParams({ tab, q: marker, cursor })}`);
        await expect(searchInput).toHaveValue(marker);
        await page.getByRole("tab", { name: tab === "resources" ? "Users" : "Resources", exact: true }).click();
        await expect(page).toHaveURL(tab === "resources" ? /\/admin$/ : /\/admin\?tab=resources$/);
        expect(new URL(page.url()).searchParams.has("q")).toBe(false);
        expect(new URL(page.url()).searchParams.has("cursor")).toBe(false);
      } finally {
        await page.close();
        await pool.query(`DELETE FROM ${fixture.table} WHERE ${fixture.field} LIKE $1`, [`${marker}-%`]);
      }
    });
  }
});
