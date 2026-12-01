jest.mock("web-vitals", () => ({
  onINP: jest.fn(),
}));

jest.mock("@/lib/performance", () => ({
  reportWebVitals: jest.fn(),
}));

import { onINP, type INPMetric } from "web-vitals";
import { reportWebVitals } from "@/lib/performance";
import { initializeWebVitals } from "@/lib/web-vitals";

const mockOnINP = jest.mocked(onINP);
const mockReportWebVitals = jest.mocked(reportWebVitals);
const observedTypes: string[] = [];

class MockPerformanceObserver {
  constructor(_callback: PerformanceObserverCallback) {}

  observe(options: PerformanceObserverInit) {
    if (options.type) observedTypes.push(options.type);
  }
}

describe("web vitals collection", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    observedTypes.length = 0;
    Object.defineProperty(window, "PerformanceObserver", {
      configurable: true,
      value: MockPerformanceObserver,
    });
    Object.defineProperty(globalThis, "PerformanceObserver", {
      configurable: true,
      value: MockPerformanceObserver,
    });
    Object.defineProperty(performance, "getEntriesByType", {
      configurable: true,
      value: jest.fn().mockReturnValue([]),
    });
    Object.defineProperty(navigator, "sendBeacon", {
      configurable: true,
      value: jest.fn().mockReturnValue(true),
    });
  });

  it("reports the library's INP value instead of a first-input processing duration", () => {
    initializeWebVitals();

    expect(mockOnINP).toHaveBeenCalledTimes(1);
    expect(observedTypes).not.toContain("first-input");

    const metric: INPMetric = {
      name: "INP",
      value: 250,
      rating: "needs-improvement",
      delta: 250,
      id: "inp-test",
      entries: [],
      navigationType: "navigate",
      navigationId: 1,
    };
    mockOnINP.mock.calls[0][0](metric);

    expect(mockReportWebVitals).toHaveBeenCalledWith(
      expect.objectContaining({ name: "INP", value: 250 }),
    );

    const sendBeacon = jest.mocked(navigator.sendBeacon);
    const body = sendBeacon.mock.calls[0][1];
    expect(JSON.parse(body as string)).toEqual(
      expect.objectContaining({
        name: "INP",
        type: "INP",
        value: 250,
        rating: "needs-improvement",
      }),
    );
  });
});
