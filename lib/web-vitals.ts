/**
 * Web Vitals Monitoring
 * Tracks Core Web Vitals (LCP, CLS, INP) for performance optimization
 * Uses native Web Vitals API available in modern browsers
 */

import { WEB_VITALS_THRESHOLDS, reportWebVitals } from "./performance";

// ✅ PERFORMANCE: Send metrics to analytics
async function sendToAnalytics(metric: any) {
  const body = JSON.stringify(metric);

  // Use `navigator.sendBeacon()` if available, falling back to `fetch()`
  if (navigator.sendBeacon) {
    navigator.sendBeacon("/api/analytics/vitals", body);
  } else {
    fetch("/api/analytics/vitals", {
      body,
      method: "POST",
      keepalive: true,
    }).catch((err) => {
      console.error("Failed to send vitals:", err);
    });
  }
}

// ✅ PERFORMANCE: Initialize web vitals collection using PerformanceObserver
export function initializeWebVitals() {
  if (typeof window === "undefined" || !("PerformanceObserver" in window))
    return;

  try {
    // ✅ LCP - Largest Contentful Paint
    if ("PerformanceObserver" in window) {
      try {
        const lcpObserver = new PerformanceObserver((list) => {
          const entries = list.getEntries();
          const lastEntry = entries[entries.length - 1];
          const metric = {
            type: "LCP",
            value: lastEntry.startTime,
            rating:
              lastEntry.startTime <= 2500
                ? "good"
                : lastEntry.startTime <= 4000
                  ? "needs-improvement"
                  : "poor",
            timestamp: Date.now(),
          };
          reportWebVitals(metric);
          sendToAnalytics(metric);
        });
        lcpObserver.observe({
          type: "largest-contentful-paint",
          buffered: true,
        });
      } catch (e) {
        console.log("LCP not supported");
      }
    }

    // ✅ FID/INP - First Input Delay / Interaction to Next Paint
    if ("PerformanceObserver" in window) {
      try {
        const inpObserver = new PerformanceObserver((list) => {
          const entries = list.getEntries();
          entries.forEach((entry) => {
            const processingDuration = (entry as any).processingDuration || 0;
            const metric = {
              type: "INP",
              value: processingDuration,
              rating:
                processingDuration <= 200
                  ? "good"
                  : processingDuration <= 500
                    ? "needs-improvement"
                    : "poor",
              timestamp: Date.now(),
            };
            reportWebVitals(metric);
            sendToAnalytics(metric);
          });
        });
        inpObserver.observe({ type: "first-input", buffered: true });
      } catch (e) {
        console.log("INP not supported");
      }
    }

    // ✅ CLS - Cumulative Layout Shift
    let clsValue = 0;
    const clsObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if ((entry as any).hadRecentInput) continue; // Ignore entries with recent input
        clsValue += (entry as any).value;
        const metric = {
          type: "CLS",
          value: clsValue,
          rating:
            clsValue <= 0.1
              ? "good"
              : clsValue <= 0.25
                ? "needs-improvement"
                : "poor",
          timestamp: Date.now(),
        };
        reportWebVitals(metric);
        // Only send CLS occasionally to avoid spam
        if (clsValue > 0.1) {
          sendToAnalytics(metric);
        }
      }
    });
    clsObserver.observe({ type: "layout-shift", buffered: true });

    // ✅ CWV (Core Web Vitals) - Send initial metrics
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => {
        sendCoreMetrics();
      });
    } else {
      sendCoreMetrics();
    }

    console.log("✅ Web Vitals monitoring initialized");
  } catch (error) {
    console.error("Failed to initialize web vitals:", error);
  }
}

// ✅ PERFORMANCE: Send core metrics
function sendCoreMetrics() {
  const navigation = performance.getEntriesByType(
    "navigation",
  )[0] as PerformanceNavigationTiming;
  if (!navigation) return;

  const metric = {
    type: "TTFB",
    value: navigation.responseStart - navigation.requestStart,
    timestamp: Date.now(),
  };
  sendToAnalytics(metric);
}

// ✅ PERFORMANCE: Format metric value for display
export function formatMetricValue(name: string, value: number): string {
  if (name === "CLS") {
    return value.toFixed(2);
  }
  return `${Math.round(value)}ms`;
}

// ✅ PERFORMANCE: Get performance status
export function getPerformanceStatus(
  name: string,
  value: number,
): "good" | "needs-improvement" | "poor" {
  const thresholds =
    WEB_VITALS_THRESHOLDS[name as keyof typeof WEB_VITALS_THRESHOLDS];

  if (!thresholds) return "needs-improvement";

  if (value <= thresholds.GOOD) return "good";
  if (value <= thresholds.NEEDS_IMPROVEMENT) return "needs-improvement";
  return "poor";
}
