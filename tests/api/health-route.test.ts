/** @jest-environment node */

const mockQuery = jest.fn();
const mockTransaction = jest.fn();
const mockGetSafeErrorCategory = jest.fn();
const mockLogSafeError = jest.fn();

jest.mock("@/lib/database/client", () => ({
  transaction: (...args: unknown[]) => mockTransaction(...args),
}));
jest.mock("@/lib/logger", () => ({
  getSafeErrorCategory: (...args: unknown[]) =>
    mockGetSafeErrorCategory(...args),
  logSafeError: (...args: unknown[]) => mockLogSafeError(...args),
}));

import { GET as getLiveness } from "@/app/api/health/route";
import { GET as getReadiness } from "@/app/api/health/ready/route";

describe("health endpoints", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTransaction.mockImplementation(
      async (callback: (client: { query: typeof mockQuery }) => unknown) =>
        callback({ query: mockQuery }),
    );
    mockGetSafeErrorCategory.mockReturnValue("database_error");
  });

  it("serves liveness without querying the database", async () => {
    const response = await getLiveness();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "ok" });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("reports ready only when the migration state is true", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ ready: true }] });

    const response = await getReadiness();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "ready" });
    expect(mockQuery).toHaveBeenNthCalledWith(
      1,
      "SET LOCAL statement_timeout = '1500ms'",
    );
    expect(mockQuery).toHaveBeenNthCalledWith(
      2,
      "SELECT ready FROM public.campusconnect_migration_state WHERE id = TRUE",
    );
  });

  it("returns not ready while migrations are incomplete", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ ready: false }] });

    const response = await getReadiness();

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ status: "not_ready" });
    expect(mockLogSafeError).not.toHaveBeenCalled();
  });

  it("returns a safe not-ready response when the database is unavailable", async () => {
    const privateMarker = "synthetic-database-endpoint-marker";
    mockQuery.mockRejectedValueOnce(
      Object.assign(new Error(privateMarker), { code: "ECONNREFUSED" }),
    );

    const response = await getReadiness();
    const body = await response.text();

    expect(response.status).toBe(503);
    expect(body).toBe('{"status":"not_ready"}');
    expect(body).not.toContain(privateMarker);
    expect(mockLogSafeError).toHaveBeenCalledWith(
      "health.readiness_check.failed",
      expect.objectContaining({ code: "ECONNREFUSED" }),
      expect.objectContaining({ stage: "migration_state_read" }),
    );
  });

  it("returns not ready when the runtime role cannot read migration state", async () => {
    const permissionError = Object.assign(
      new Error("permission denied for synthetic readiness table"),
      { code: "42501" },
    );
    mockQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce(permissionError);

    const response = await getReadiness();
    const body = await response.text();

    expect(response.status).toBe(503);
    expect(body).toBe('{"status":"not_ready"}');
    expect(body).not.toContain("permission denied");
    expect(mockLogSafeError).toHaveBeenCalledWith(
      "health.readiness_check.failed",
      permissionError,
      expect.objectContaining({ stage: "migration_state_read" }),
    );
  });
});
