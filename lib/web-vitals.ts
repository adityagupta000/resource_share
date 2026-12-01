/**
 * Web Vitals Monitoring
 * Tracks Core Web Vitals (LCP, CLS, INP) for performance optimization
 * Uses browser Performance APIs and the web-vitals library.
 */

import { reportWebVitals } from "./performance";
import { onINP } from "web-vitals";

// ✅ PERFORMANCE: Send metrics to analytics
async function sendToAnalytics(metric: {
  type: string;
  name?: string;
  value: number;
  rating?: string;
  timestamp: number;
}) {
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
            name: "LCP" as const,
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
      } catch {
        console.log("LCP not supported");
      }
    }

    try {
      onINP((inp) => {
        const metric = {
          name: inp.name,
          type: inp.name,
          value: inp.value,
          rating: inp.rating,
          timestamp: Date.now(),
        };
        reportWebVitals(metric);
        sendToAnalytics(metric);
      });
    } catch {
      console.log("INP not supported");
    }

    // ✅ CLS - Cumulative Layout Shift
    let clsValue = 0;
    const clsObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if ((entry as any).hadRecentInput) continue; // Ignore entries with recent input
        clsValue += (entry as any).value;
        const metric = {
          name: "CLS" as const,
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

    console.log("Web Vitals monitoring initialized");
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
