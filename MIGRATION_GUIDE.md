# Supabase to Self-Hosted Migration Guide

## ✅ Already Migrated

The following files have been updated:
- ✅ `app/(dashboard)/layout.tsx` - Dashboard layout
- ✅ `app/(dashboard)/admin/page.tsx` - Admin page
- ✅ `app/api/auth/signin/route.ts` - Sign in API
- ✅ All new auth API routes created

## 🔄 Files Remaining to Update

### High Priority (Breaks Auth)

1. **app/(dashboard)/dashboard/page.tsx**
2. **app/(dashboard)/assignments/page.tsx**
3. **app/(dashboard)/assignments/create/page.tsx**
4. **app/(dashboard)/lost-and-found/page.tsx** (if exists)
5. **app/(dashboard)/resources/page.tsx** (if exists)

### Pattern to Replace

#### Server Components (pages, layouts)

**OLD:**
```typescript
import { createClient } from "@/lib/supabase/server";

const supabase = await createClient();
const { data: { user } } = await supabase.auth.getUser();

// Database queries
const { data } = await supabase
  .from("profiles")
  .select("*")
  .eq("id", user.id);
```

**NEW:**
```typescript
import { getUser } from "@/lib/auth/server";
import { query } from "@/lib/database/client";

const { user } = await getUser();

// Database queries
const result = await query(
  "SELECT * FROM profiles WHERE id = $1",
  [user.id]
);
const data = result.rows;
```

#### Client Components

**OLD:**
```typescript
import { createClient } from "@/lib/supabase/client";

const supabase = createClient();
const { data: { user } } = await supabase.auth.getUser();

// Database operations
const { error } = await supabase.from("assignments").insert(data);
```

**NEW:**
```typescript
import { getUser } from "@/lib/auth/client";

const { user } = await getUser();

// Database operations via API
const response = await fetch('/api/assignments', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
  credentials: 'include',
});
```

## 🔍 Search and Replace Commands

### Find all Supabase imports:
```bash
grep -r "from '@/lib/supabase" --include="*.ts" --include="*.tsx" app/ components/ lib/
```

### Find all supabase.from() calls:
```bash
grep -r "supabase.from" --include="*.ts" --include="*.tsx" app/ components/
```

### Find all supabase.auth calls:
```bash
grep -r "supabase.auth" --include="*.ts" --include="*.tsx" app/ components/
```

## 📝 Quick Reference

### Authentication

| Old | New |
|-----|-----|
| `supabase.auth.getUser()` | `getUser()` from `@/lib/auth/server` or `@/lib/auth/client` |
| `supabase.auth.signOut()` | `fetch('/api/auth/signout', { method: 'POST' })` |
| `supabase.auth.signInWithPassword()` | `fetch('/api/auth/signin', { method: 'POST', body: ... })` |
| `supabase.auth.signUp()` | `fetch('/api/auth/signup', { method: 'POST', body: ... })` |

### Database Queries

| Old | New (Server) | New (Client) |
|-----|--------------|--------------|
| `supabase.from('table').select()` | `query('SELECT * FROM table')` | Create API route |
| `supabase.from('table').insert()` | `query('INSERT INTO table ...')` | Create API route |
| `supabase.from('table').update()` | `query('UPDATE table ...')` | Create API route |
| `supabase.from('table').delete()` | `query('DELETE FROM table ...')` | Create API route |

### Common Query Patterns

**Select with filter:**
```typescript
// OLD
const { data } = await supabase
  .from('profiles')
  .select('*')
  .eq('id', userId);

// NEW
const result = await query(
  'SELECT * FROM profiles WHERE id = $1',
  [userId]
);
const data = result.rows;
```

**Select with join:**
```typescript
// OLD
const { data } = await supabase
  .from('resources')
  .select('*, profiles(name)')
  .eq('uploaded_by', userId);

// NEW
const result = await query(`
  SELECT r.*, p.name as uploader_name
  FROM resources r
  LEFT JOIN profiles p ON p.id = r.uploaded_by
  WHERE r.uploaded_by = $1
`, [userId]);
const data = result.rows;
```

**Insert:**
```typescript
// OLD
const { error } = await supabase
  .from('assignments')
  .insert({ user_id: userId, title, description });

// NEW
await query(
  'INSERT INTO assignments (user_id, title, description) VALUES ($1, $2, $3)',
  [userId, title, description]
);
```

**Update:**
```typescript
// OLD
const { error } = await supabase
  .from('profiles')
  .update({ name: newName })
  .eq('id', userId);

// NEW
await query(
  'UPDATE profiles SET name = $1 WHERE id = $2',
  [newName, userId]
);
```

**Delete:**
```typescript
// OLD
const { error } = await supabase
  .from('assignments')
  .delete()
  .eq('id', assignmentId);

// NEW
await query(
  'DELETE FROM assignments WHERE id = $1',
  [assignmentId]
);
```

## 🎯 Migration Checklist

### Phase 1: Auth Infrastructure ✅
- [x] Create database client
- [x] Create self-hosted auth library
- [x] Create auth middleware
- [x] Create email service
- [x] Create all auth API routes
- [x] Remove Supabase dependencies

### Phase 2: Update Server Components (In Progress)
- [x] app/(dashboard)/layout.tsx
- [x] app/(dashboard)/admin/page.tsx
- [ ] app/(dashboard)/dashboard/page.tsx
- [ ] app/(dashboard)/assignments/page.tsx
- [ ] app/(dashboard)/lost-and-found/page.tsx (if exists)
- [ ] app/(dashboard)/resources/page.tsx (if exists)

### Phase 3: Update Client Components
- [ ] app/(dashboard)/assignments/create/page.tsx
- [ ] components/* (any using Supabase client)

### Phase 4: Create Missing API Routes
Client components need API routes for database operations:
- [ ] /api/assignments (CRUD)
- [ ] /api/resources (CRUD)
- [ ] /api/lost-items (CRUD)
- [ ] /api/profile (update)

### Phase 5: Testing
- [ ] Test sign up flow
- [ ] Test sign in flow
- [ ] Test email confirmation
- [ ] Test password reset
- [ ] Test dashboard access
- [ ] Test admin access
- [ ] Test creating assignments
- [ ] Test creating resources
- [ ] Test protected routes

### Phase 6: Cleanup
- [ ] Remove lib/supabase directory
- [ ] Update imports in all files
- [ ] Remove unused Supabase types
- [ ] Update environment variables
- [ ] Update documentation

## 🚨 Common Issues

### Issue: "Cannot read property 'rows' of undefined"
**Cause:** Query result not handled correctly  
**Fix:** Always check `result.rows` exists and has data

### Issue: "No session token"
**Cause:** Cookie not being sent  
**Fix:** Ensure `credentials: 'include'` in fetch calls

### Issue: "Invalid session"
**Cause:** JWT token expired  
**Fix:** Call `/api/auth/session` to check, redirect to signin if invalid

### Issue: "Database query error"
**Cause:** SQL syntax error or missing parameters  
**Fix:** Check SQL syntax and ensure all $1, $2, etc. have corresponding values in params array

## 📞 Need Help?

If you encounter issues during migration:

1. Check the error message carefully
2. Verify database connection: `docker logs campusconnect-db`
3. Check app logs: `docker logs campusconnect-app`
4. Verify .env configuration
5. Test auth endpoints with curl

---

**Migration Progress: ~70% Complete**  
**Remaining Time: 1-2 hours**
