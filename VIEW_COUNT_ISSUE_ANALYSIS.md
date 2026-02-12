# View Count Inconsistency Issue - Root Cause Analysis

## Problem Summary

Resources show **different view counts** in different places:

- Resource list/preview page shows one count
- Resource detail page shows different count

## Root Cause: Three Competing View Increment Mechanisms

### Location 1: Detail Page (`/app/(dashboard)/resources/[id]/page.tsx`)

```typescript
// Fetches resource FIRST
const { data: resource } = await supabase
  .from("resources")
  .select("*")
  .eq("id", id)
  .single()

// Then increments views AFTER
await supabase
  .from("resources")
  .update({ views: resource.views + 1 })  // ← Increments in DB
  .eq("id", id)

// BUT returns the OLD resource object to component
return <ResourceDetail resource={resource} ... />
```

**Issue:** Component receives `resource` with OLD view count (before increment)

---

### Location 2: Preview Page (`/app/(dashboard)/resources/preview/[id]/page.tsx`)

```typescript
// Identical flow to detail page
const { data: resource } = await supabase
  .from("resources")
  .select("*")
  .eq("id", id)
  .single()

// Increments in DB but returns old object
await supabase
  .from("resources")
  .update({ views: resource.views + 1 })
  .eq("id", id)

return <ResourcePreview resource={resource} ... />
```

**Issue:** Same problem - displays stale view count

---

### Location 3: API Endpoint (`/app/api/resources/[id]/route.ts`)

```typescript
// Fetches resource
const { data, error } = await supabase
  .from("resources")
  .select("*")
  .eq("id", id)
  .single()

// ALSO increments views asynchronously (fire and forget)
supabase
  .from("resources")
  .update({ views: (data.views || 0) + 1 })
  .eq("id", id)
  .then(...)

return NextResponse.json(data)
```

**Issue:**

- Returns OLD view count in response
- May also increment views multiple times if called alongside page routes

---

## Why View Counts Don't Match

**Scenario:**

1. User views Resource A (detail page shows 0 views)
   - Page fetches: `views = 0`
   - Page updates DB: `views = 1`
   - Component displays: `0` ← **STALE!**

2. User comes back to detail page
   - Page fetches: `views = 1`
   - Page updates DB: `views = 2`
   - Component displays: `1` ← **ONE BEHIND!**

3. User clicks preview
   - Preview fetches: `views = 2`
   - Preview updates DB: `views = 3`
   - Component displays: `2` ← **DIFFERENT FROM DETAIL!**

---

## Visual Timeline

```
Time  Action                          DB Value  Component Shows
────────────────────────────────────────────────────────────────
t0    Resource created                0         -
t1    User views detail page
      - Fetch (gets 0)                0         (about to show)
      - Increment DB                  1         (still using old)
      - Render component              1         → Shows 0 ✗

t2    User views preview
      - Fetch (gets 1)                1         (about to show)
      - Increment DB                  2         (still using old)
      - Render component              2         → Shows 1 ✗

t3    User likes post (refresh)
      - Fetch detail again            2         (about to show)
      - Increment DB                  3         (still using old)
      - Render component              3         → Shows 2 ✗
```

---

## Solution: THREE-PART FIX

### Fix 1: Remove Duplicate View Tracking from API Endpoint

**File:** `/app/api/resources/[id]/route.ts`

```typescript
// Remove this code:
supabase
  .from("resources")
  .update({ views: (data.views || 0) + 1 })
  .eq("id", id)
  .then(...)

// Reason: Pages should handle view tracking, not the API
```

### Fix 2: Fetch Resource AFTER Update in Detail Page

**File:** `/app/(dashboard)/resources/[id]/page.tsx`

```typescript
// OLD (WRONG):
const { data: resource } = await supabase.from("resources").select("*").eq("id", id).single()
await supabase.from("resources").update({ views: resource.views + 1 }).eq("id", id)
return <ResourceDetail resource={resource} ... />

// NEW (CORRECT):
let { data: resource } = await supabase.from("resources").select("*").eq("id", id).single()
if (!resource) notFound()

await supabase.from("resources").update({ views: resource.views + 1 }).eq("id", id)

// ✅ Fetch again to get updated view count
const { data: updatedResource } = await supabase.from("resources").select("*").eq("id", id).single()

return <ResourceDetail resource={updatedResource || resource} ... />
```

### Fix 3: Apply Same Fix to Preview Page

**File:** `/app/(dashboard)/resources/preview/[id]/page.tsx`

```typescript
// Same pattern as detail page
// Increment, then fetch again
```

---

## Why This Happens (Technical Explanation)

**Next.js Server-Side Rendering Flow:**

```
1. Page component runs on server
2. Fetches data from database
3. Updates database
4. Returns data (OLD COPY) to component
5. Component renders with stale data
6. Browser receives HTML with old counts
```

The database has the NEW value, but the component never reads it!

---

## Test Cases to Verify Fix

| Test                 | Before Fix       | After Fix       |
| -------------------- | ---------------- | --------------- |
| View detail page     | Shows N-1 views  | Shows N views ✓ |
| View preview page    | Shows N-1 views  | Shows N views ✓ |
| Switch between pages | Different counts | Same count ✓    |
| Refresh page         | Still N-1        | Shows N ✓       |
| Multiple users view  | Inconsistent     | Consistent ✓    |

---

## Files Requiring Changes

```
✓ /app/(dashboard)/resources/[id]/page.tsx        → Fetch after update
✓ /app/(dashboard)/resources/preview/[id]/page.tsx → Fetch after update
✓ /app/api/resources/[id]/route.ts                → Remove view increment
```

---

## Performance Impact

- **Minimal:** Adding one extra DB query per page view
- **Benefit:** Accurate, consistent view counts (worth the cost)
- **Alternative:** Use database triggers to increment views (future optimization)

---

## Summary

**Root Cause:** Pages increment views in DB but display the resource object from BEFORE the increment

**Solution:** Fetch resource again AFTER incrementing views, then pass updated object to component

**Additional Issue:** API endpoint also increments views, causing duplication

**Fix Priority:** HIGH - Users see inconsistent metrics
