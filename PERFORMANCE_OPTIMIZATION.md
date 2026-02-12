# CampusConnect Performance Optimization Guide

## Core Web Vitals Targets

### LCP (Largest Contentful Paint) - Target: < 2.5s

**What it measures:** Time for the largest visible element to render

**Optimizations implemented:**

- ✅ Font loading with `display: swap` to prevent blocking
- ✅ Image optimization with Next.js Image component
- ✅ Critical data cached aggressively (10 min for profiles)
- ✅ Code splitting for vendor libraries (Supabase, UI libs)
- ✅ Preconnect to Supabase and Google Fonts
- ✅ Logo marked as priority image (eager loading)

### CLS (Cumulative Layout Shift) - Target: < 0.1

**What it measures:** Visual stability - unexpected layout changes

**Optimizations implemented:**

- ✅ Fixed dimensions on all images (width/height required)
- ✅ Reserved space for dynamic content using skeletons
- ✅ Fixed sidebar dimensions (md:w-16 / md:w-64)
- ✅ Container max-width prevents layout shifts on larger screens
- ✅ Removed `auto` width/height on responsive images
- ✅ Proper CSS custom properties for colors (no theme flashing)

### INP (Interaction to Next Paint) - Target: < 200ms

**What it measures:** Responsiveness to user interactions

**Optimizations implemented:**

- ✅ Code splitting reduces JavaScript bundle size
- ✅ Debounced search and filter operations (300ms)
- ✅ Lazy-loaded non-critical components
- ✅ Smooth transitions (300ms) prevent janky animations
- ✅ Event handler optimization with memoization
- ✅ Web Worker setup for heavy computations (future)

## Performance Configuration

### 1. Next.js Configuration (next.config.mjs)

```
✅ Image optimization with remote patterns
✅ Webpack bundle splitting for vendors
✅ Compression enabled
✅ SWC minification
✅ Package import optimization
```

### 2. Font Optimization (app/layout.tsx)

```
✅ Font display: swap - show fallback while loading
✅ Preload: true - begin loading immediately
✅ Weights 400-700 - include only needed variants
✅ Preconnect to Google Fonts
```

### 3. Data Fetching Optimization (app/(dashboard)/layout.tsx)

```
✅ Revalidate: 300 (5 min) - cache layout data
✅ Promise.all() - parallel queries instead of sequential
✅ Select specific fields - only fetch needed data
```

### 4. Caching Strategy (lib/cache.ts)

```
CRITICAL (600s):   User profiles, main content
HIGH (300s):       Stats, resources, assignments
MEDIUM (120s):     Lists, secondary content
LOW (60s):         Search results, frequently changing
VERY_LOW (10s):    Real-time notifications
```

## Implementation Patterns

### ✅ LCP Images

```tsx
import Image from "next/image";

// Mark logo as priority for LCP
<Image
  src="/cam_logo.png"
  alt="Logo"
  width={36}
  height={36}
  priority // Eager load + high quality
/>;
```

### ✅ CLS Prevention with Reserved Heights

```tsx
{
  /* Reserve space during loading */
}
<div className="h-32">
  {" "}
  {/* Fixed height */}
  <Suspense fallback={<SKeletonCard />}>
    <StatsCard />
  </Suspense>
</div>;
```

### ✅ INP Optimization with Debouncing

```tsx
import { useCallback } from "react";
import { useRef } from "react";

const [searchTerm, setSearchTerm] = useState("");
const debounceTimeout = useRef<NodeJS.Timeout>();

const handleSearch = useCallback((query: string) => {
  clearTimeout(debounceTimeout.current);
  debounceTimeout.current = setTimeout(() => {
    setSearchTerm(query);
  }, 300); // INP: 300ms debounce
}, []);
```

### ✅ Parallel Data Fetching

```tsx
// Bad: Sequential queries
const profile = await getCachedProfile(supabase, userId);
const stats = await getCachedDashboardStats(supabase, userId);

// Good: Parallel queries (faster)
const [profile, stats] = await Promise.all([
  getCachedProfile(supabase, userId),
  getCachedDashboardStats(supabase, userId),
]);
```

## Monitoring & Analytics

### Web Vitals Collection

- **Endpoint:** `POST /api/analytics/vitals`
- **Metrics collected:** LCP, CLS, INP, FID, FCP, TTFB
- **Automatic reporting:** Logs to console in dev, sends to analytics in prod

### Performance Thresholds

```
LCP:  Good < 2.5s,  Improvement < 4s
CLS:  Good < 0.1,   Improvement < 0.25
INP:  Good < 200ms, Improvement < 500ms
FID:  Good < 100ms, Improvement < 300ms
```

## Best Practices for Contributors

### When Adding New Features:

1. **Images:**
   - Always use `width` and `height` on `<Image />`
   - Use `priority` only for above-fold images
   - Lazy load below-fold images

2. **Data Fetching:**
   - Use `Promise.all()` for independent queries
   - Cache with appropriate duration based on update frequency
   - Prefetch critical navigation paths

3. **Components:**
   - Provide skeleton/fallback with fixed dimensions
   - Use `Suspense` for deferred content
   - Avoid layout shifts in interactive areas

4. **Code Splitting:**
   - Lazy load modals, dialogs, heavy components
   - Import heavy libraries dynamically if not in critical path
   - Example: `const HeavyComponent = dynamic(() => import("..."))`

5. **Interactions:**
   - Debounce search/filter inputs (300ms)
   - Provide immediate visual feedback (< 100ms)
   - Avoid blocking scripts on main thread

## Deployment Checklist

Before deploying to production:

- [ ] Run `npm run build` - no errors
- [ ] Test on 4G connection (Chrome DevTools)
- [ ] Check Lighthouse scores (aim for 90+)
- [ ] Monitor Web Vitals in production (first week)
- [ ] Review bundle size with `npm run bundle-analyze`
- [ ] Test on mobile devices (real hardware if possible)
- [ ] Verify caching strategy working (test in incognito)

## Useful Commands

```bash
# Build and check sizes
npm run build

# Analyze bundle (if configured)
npm run bundle-analyze

# Run in production mode locally
npm start

# Check performance metrics
npm run lighthouse
```

## Resources

- [Web Vitals Guide](https://web.dev/vitals/)
- [Next.js Performance](https://nextjs.org/docs/advanced-features/measuring-performance)
- [Image Optimization](https://nextjs.org/docs/basic-features/image-optimization)
- [Font Optimization](https://nextjs.org/docs/basic-features/font-optimization)
- [Code Splitting](https://nextjs.org/docs/advanced-features/dynamic-import)

## Performance Budget

Recommended limits per page:

- **JavaScript:** < 170KB (gzipped)
- **CSS:** < 50KB (gzipped)
- **Images:** < 200KB (total, optimized)
- **Fonts:** < 50KB (total, subsetted)

**Total target:** < 500KB initial load (all assets combined, gzipped)

---

**Last Updated:** February 2026
**Maintained By:** Development Team
