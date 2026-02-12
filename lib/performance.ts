/**
 * Performance Optimization Utilities
 * Implements strategies for fast LCP, low CLS, and low INP
 */

import { unstable_cache as cache } from "next/cache";

// ✅ PERFORMANCE: Cache durations optimized for Core Web Vitals
export const CACHE_DURATIONS = {
  // LCP - Largest Contentful Paint: Cache critical data aggressively
  CRITICAL: 600, // 10 minutes - User profiles, main content
  HIGH: 300, // 5 minutes - Stats, resources, assignments
  MEDIUM: 120, // 2 minutes - Lists, secondary content
  LOW: 60, // 1 minute - Search results, frequently changing data
  VERY_LOW: 10, // 10 seconds - Real-time notifications
};

// ✅ PERFORMANCE: Batch queries to reduce round trips
export async function batchQueries<T extends readonly unknown[]>(
  queries: T,
): Promise<Awaited<T>> {
  return Promise.all(queries) as Promise<Awaited<T>>;
}

// ✅ PERFORMANCE: Prefetch strategy for INP (Interaction to Next Paint)
export const PREFETCH_STRATEGY = {
  // Routes that should be prefetched on page load
  AUTO_PREFETCH: ["/dashboard", "/resources", "/assignments"],

  // Routes that should be prefetched on hover
  HOVER_PREFETCH: ["/profile", "/feedback", "/lost-and-found"],
};

// ✅ PERFORMANCE: Image optimization config
export const IMAGE_CONFIG = {
  // Responsive breakpoints for images
  BREAKPOINTS: {
    mobile: 640,
    tablet: 1024,
    desktop: 1280,
  },

  // Sizes string for responsive images
  RESPONSIVE_SIZES:
    "(min-width: 1280px) 1280px, (min-width: 1024px) 1024px, (min-width: 640px) 640px, 100vw",

  // Quality settings for image optimization
  QUALITY: {
    LCP: 90, // High quality for LCP images (logo, hero)
    CONTENT: 85, // Medium quality for content images
    THUMBNAIL: 75, // Lower quality for thumbnails
  },

  // Image loading priorities
  LOADING_PRIORITY: {
    EAGER: "eager", // For above-fold images (LCP optimization)
    LAZY: "lazy", // For below-fold images
  },
};

// ✅ PERFORMANCE: CLS Prevention - Reserved heights for dynamic content
export const RESERVED_HEIGHTS = {
  // Layout shift prevention - reserve space for dynamic content
  HEADER: "h-16", // Navigation header
  STAT_CARD: "h-32", // Stat cards during loading
  LIST_ITEM: "h-20", // List item skeleton
  BUTTON: "h-10", // Button height
  INPUT: "h-11", // Input field height
  SKELETON: "space-y-4", // Default skeleton spacing
};

// ✅ PERFORMANCE: INP Optimization - Interaction response times
export const INTERACTION_CONFIG = {
  // Debounce delays for input interactions
  SEARCH_DEBOUNCE: 300, // ms - Reduce API calls
  FILTER_DEBOUNCE: 200, // ms - Quick filter updates
  SCROLL_DEBOUNCE: 100, // ms - Scroll event handling

  // Timeouts for critical operations
  CRITICAL_TIMEOUT: 5000, // ms - User actions like submit
  QUICK_FEEDBACK_TIME: 100, // ms - Visual feedback time
};

// ✅ PERFORMANCE: Font optimization
export const FONT_CONFIG = {
  // Font display strategy
  DISPLAY: "swap", // Show fallback immediately, swap when loaded

  // Font weights to include (reduce bundle size)
  WEIGHTS: ["400", "500", "600", "700"],

  // Preload critical fonts
  PRELOAD: true,
};

// ✅ PERFORMANCE: Bundle optimization
export const BUNDLE_CONFIG = {
  // Code splitting - separate vendor bundles for better caching
  SPLIT_CHUNKS: {
    SUPABASE: {
      // Supabase rarely updates, good for long-term caching
      test: /[\\/]node_modules[\\/](@supabase|supabase-js)[\\/]/,
      name: "supabase",
      priority: 10,
    },
    UI: {
      // UI libraries are stable, cache them separately
      test: /[\\/]node_modules[\\/](lucide-react|radix-ui)[\\/]/,
      name: "ui-libs",
      priority: 9,
    },
    REACT: {
      // React core - rarely changes
      test: /[\\/]node_modules[\\/]react[-/]?/,
      name: "react-libs",
      priority: 8,
    },
  },
};

// ✅ PERFORMANCE: Web Vitals thresholds
export const WEB_VITALS_THRESHOLDS = {
  LCP: {
    GOOD: 2500, // ms - Aim for 2.5s or less
    NEEDS_IMPROVEMENT: 4000, // ms
    POOR: Infinity,
  },
  CLS: {
    GOOD: 0.1, // Avoid shifts > 0.1
    NEEDS_IMPROVEMENT: 0.25,
    POOR: Infinity,
  },
  INP: {
    GOOD: 200, // ms - Respond within 200ms
    NEEDS_IMPROVEMENT: 500, // ms
    POOR: Infinity,
  },
  FID: {
    GOOD: 100, // ms - First Input Delay
    NEEDS_IMPROVEMENT: 300, // ms
    POOR: Infinity,
  },
};

// ✅ PERFORMANCE: Monitor Core Web Vitals
export function reportWebVitals(metric: any) {
  const { name, value } = metric;

  const thresholds =
    WEB_VITALS_THRESHOLDS[name as keyof typeof WEB_VITALS_THRESHOLDS];

  if (!thresholds) return;

  if (value <= thresholds.GOOD) {
    console.log(`✅ ${name}: ${value.toFixed(2)} (Good)`);
  } else if (value <= thresholds.NEEDS_IMPROVEMENT) {
    console.warn(`⚠️ ${name}: ${value.toFixed(2)} (Needs Improvement)`);
  } else {
    console.error(`❌ ${name}: ${value.toFixed(2)} (Poor)`);
  }
}

// ✅ PERFORMANCE: Optimize class names to reduce CSS size
export const PERFORMANCE_CLASSES = {
  // CLS prevention - fixed dimensions
  FIXED_HEIGHT: "h-16 md:h-20",
  FIXED_WIDTH: "w-full max-w-7xl",

  // Smooth transitions to prevent jank
  SMOOTH: "transition-all duration-300 ease-in-out",

  // Contain layout to prevent recalculation
  LAYOUT_CONTAIN: "[contain:layout]",
};

/**
 * ✅ PERFORMANCE: Get optimized cache function
 * Combines Next.js cache with custom duration
 */
export function createCrossComponentCache<T>(
  fn: () => Promise<T>,
  keys: string[],
  duration: number = CACHE_DURATIONS.HIGH,
) {
  return cache(fn, keys, { revalidate: duration });
}
