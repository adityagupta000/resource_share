# Quick Fix - Database Initialization Issue

## Problem
The database init script (`database/init/03_initial_schema.sql`) has this line that causes issues:
```sql
DROP SCHEMA IF EXISTS public;
```

This conflicts with auth schema that was created first.

## Quick Fix Option 1: Remove Problematic Line

```bash
# Edit the file and comment out line 165
sed -i '165s/DROP SCHEMA IF EXISTS public;/-- DROP SCHEMA IF EXISTS public;/' database/init/03_initial_schema.sql

# Or manually edit and comment it out:
nano database/init/03_initial_schema.sql
# Find line 165: DROP SCHEMA IF EXISTS public;
# Change to: -- DROP SCHEMA IF EXISTS public;
```

## Quick Fix Option 2: Use the Original Migration Files

Instead of using the exported schema, use the original Supabase migrations:

```bash
# Replace 03_initial_schema.sql with the original migrations
cp supabase/migrations/20250101000000_initial_schema.sql database/init/03_initial_schema.sql
```

## Quick Fix Option 3: Manual Database Setup (FASTEST)

Skip the problematic init script and set up manually:

```bash
# 1. Start just the database
docker-compose up -d postgres

# 2. Wait for it to be healthy
sleep 10

# 3. Run migrations manually (one at a time)
docker exec campusconnect-db psql -U campusconnect -d campusconnect -f /docker-entrypoint-initdb.d/01_create_extensions.sql
docker exec campusconnect-db psql -U campusconnect -d campusconnect -f /docker-entrypoint-initdb.d/02_create_auth_schema.sql

# 4. Copy the schema SQL without the DROP commands
cat > /tmp/schema_fixed.sql << 'EOF'
# (paste the schema content without DROP SCHEMA)
EOF

# 5. Run it
docker exec -i campusconnect-db psql -U campusconnect -d campusconnect < /tmp/schema_fixed.sql

# 6. Start other services
docker-compose up -d
```

## Recommended: Start Fresh with Fixed Init Script

The EASIEST solution:

```bash
# 1. Stop and clean everything
docker-compose down -v

# 2. Use the original Supabase migration (already in your project)
rm database/init/03_initial_schema.sql
cp supabase/migrations/20250101000000_initial_schema.sql database/init/03_initial_schema.sql

# 3. Restart
docker-compose up -d

# 4. Check logs
docker logs campusconnect-db
docker logs campus_cron
```

## Alternative: Skip Cron Cleanup (Temporary)

If you want to test quickly without the cron service:

```bash
# Edit docker-compose.yml and comment out cron service temporarily
# Or just don't worry about the cron error - it's not critical for testing

# The cron error won't prevent the app from working
# It just means automatic cleanup won't run until the function is created
```

## Verify Database is Working

```bash
# Check tables exist
docker exec campusconnect-db psql -U campusconnect -d campusconnect -c "\dt"

# Check auth schema
docker exec campusconnect-db psql -U campusconnect -d campusconnect -c "\dt auth.*"

# Check functions
docker exec campusconnect-db psql -U campusconnect -d campusconnect -c "\df"
```

## If All Else Fails: Use Supabase Locally

Your original Supabase setup still works:

```bash
# Start Supabase locally
npx supabase start

# Use it instead of self-hosted database
# Update .env to point to local Supabase:
NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<from supabase start output>
```

---

**RECOMMENDED NEXT STEP:**

```bash
docker-compose down -v
rm database/init/03_initial_schema.sql
cp supabase/migrations/20250101000000_initial_schema.sql database/init/03_initial_schema.sql
docker-compose up -d
```

This uses your original, working migration file instead of the exported dump.
