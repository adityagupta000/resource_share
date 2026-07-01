# 🔧 Troubleshooting Guide

## Common Issues and Solutions

### 1. ❌ "POST /auth/login 405 Method Not Allowed"

**Symptom:** Browser console shows `POST http://localhost:3000/auth/login 405`

**Cause:** Cached JavaScript bundle from before route fixes

**Solution:**
```bash
# Option 1: Hard refresh browser
Windows: Ctrl + Shift + R
Mac: Cmd + Shift + R

# Option 2: Clear browser cache
Chrome: Settings → Privacy → Clear browsing data → Cached images and files

# Option 3: Open incognito/private window
Chrome: Ctrl + Shift + N
Firefox: Ctrl + Shift + P

# Option 4: Rebuild Docker image (if above don't work)
docker-compose down
docker-compose build --no-cache campusconnect-app
docker-compose up -d
```

**Verify it's fixed:**
```bash
# The API should work:
curl -X POST http://localhost:3000/api/auth/signin \
  -H "Content-Type: application/json" \
  -d '{"email":"test@example.com","password":"Test123!@#"}'

# Should return: {"success":true, ...}
```

---

### 2. ❌ "relation 'public.profiles' does not exist"

**Symptom:** Signup fails with database table not found error

**Cause:** Database init scripts didn't run (volume wasn't empty)

**Solution:**
```bash
# Quick fix: Manually run init scripts
docker exec campusconnect-db psql -U campusconnect -d campusconnect -c \
  "CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID AS \$\$ BEGIN RETURN NULL; END; \$\$ LANGUAGE plpgsql SECURITY DEFINER;"

docker exec -i campusconnect-db psql -U campusconnect -d campusconnect < database/init/03_initial_schema.sql

# OR use the automated setup script:
.\setup.bat  # Windows
./setup.sh   # Linux/Mac
```

**Verify tables exist:**
```bash
docker exec campusconnect-db psql -U campusconnect -d campusconnect -c "\dt"

# Should show 8 tables:
# - profiles
# - resources  
# - assignments
# - feedback
# - lost_items
# - claims
# - ratings
# - item_messages
```

---

### 3. ❌ "404 Not Found" on /auth/signin

**Symptom:** Browser shows 404 when navigating to `/auth/signin`

**Cause:** The route is `/auth/login` not `/auth/signin`

**Solution:** Use the correct URL:
- ✅ http://localhost:3000/auth/login (correct)
- ❌ http://localhost:3000/auth/signin (doesn't exist)

All redirects have been fixed to use `/auth/login`

---

### 4. ❌ Email not sending

**Symptom:** No confirmation emails received

**Cause:** SMTP not configured in `.env`

**Solution:**
```bash
# Edit .env file and add SMTP settings:
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your_email@gmail.com
SMTP_PASS=your_app_password  # NOT your regular password!
SMTP_FROM="CampusConnect <your_email@gmail.com>"

# For Gmail, generate an App Password:
# 1. Go to Google Account → Security
# 2. Enable 2-Step Verification
# 3. Generate App Password for "Mail"
# 4. Use that 16-character password in SMTP_PASS

# Restart the app
docker-compose restart campusconnect-app
```

**Test email:**
```bash
# Check logs for email sending
docker logs campusconnect-app --tail 50 | grep -i email

# Should see: "✅ Email sent to: user@example.com"
```

---

### 5. ❌ Database connection failed

**Symptom:** App can't connect to database

**Cause:** Database not ready or wrong credentials

**Solution:**
```bash
# Check database status
docker-compose ps

# Should show campusconnect-db as "healthy"

# Check database logs
docker logs campusconnect-db --tail 20

# Test connection manually
docker exec campusconnect-db pg_isready -U campusconnect

# Verify credentials in .env match docker-compose.yml
DB_HOST=postgres  # NOT localhost!
DB_PORT=5432
DB_NAME=campusconnect
DB_USER=campusconnect
DB_PASSWORD=changeme_in_production  # Match docker-compose.yml
```

---

### 6. ❌ "SMTP_FROM variable not set" warning

**Symptom:** Warning in docker logs: `The "SMTP_FROM" variable is not set`

**Cause:** Missing SMTP_FROM in `.env`

**Solution:**
```bash
# Add to .env file:
SMTP_FROM="CampusConnect <notifications@example.com>"

# Restart services
docker-compose restart
```

---

### 7. ❌ Port 3000 already in use

**Symptom:** `Error: bind: address already in use`

**Cause:** Another service using port 3000

**Solution:**
```bash
# Option 1: Stop the other service
# Windows: 
netstat -ano | findstr :3000
taskkill /PID <PID> /F

# Linux/Mac:
lsof -ti:3000 | xargs kill -9

# Option 2: Change port in docker-compose.yml
# Change "3000:3000" to "3001:3000"
# Then access at http://localhost:3001
```

---

### 8. ❌ Docker build fails

**Symptom:** Build errors during `docker-compose build`

**Cause:** Various (network issues, cache corruption, etc.)

**Solution:**
```bash
# Clean build (removes all cache)
docker-compose build --no-cache

# If still fails, clean everything:
docker system prune -a -f
docker-compose build --no-cache

# Check Docker disk space:
docker system df
```

---

## Debugging Commands

### Check Service Status
```bash
docker-compose ps
docker-compose logs -f  # Follow logs
docker logs campusconnect-app --tail 50
docker logs campusconnect-db --tail 50
```

### Database Inspection
```bash
# Connect to database
docker exec -it campusconnect-db psql -U campusconnect -d campusconnect

# List tables
\dt

# Check table contents
SELECT * FROM profiles LIMIT 5;

# Check indexes
\di

# Exit
\q
```

### API Testing
```bash
# Health check
curl http://localhost:3000/api/health

# Test signup
curl -X POST http://localhost:3000/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"email":"test@test.com","password":"Test123!@#","name":"Test","roll_number":"T001","semester":1,"branch":"CSE"}'

# Test signin
curl -X POST http://localhost:3000/api/auth/signin \
  -H "Content-Type: application/json" \
  -d '{"email":"test@test.com","password":"Test123!@#"}'
```

### Fresh Start
```bash
# Complete reset (deletes all data!)
docker-compose down -v
docker rmi -f campusconnect:latest campus-cron:latest campus-backup:latest
docker-compose build --no-cache
docker-compose up -d
```

---

## Still Having Issues?

1. **Check logs first:**
   ```bash
   docker-compose logs -f
   ```

2. **Verify environment:**
   ```bash
   docker-compose config  # Shows resolved config
   ```

3. **Test components individually:**
   - Database: `docker exec campusconnect-db pg_isready -U campusconnect`
   - App: `curl http://localhost:3000/api/health`
   - SMTP: Check logs after signup for email sending

4. **Report issue on GitHub** with:
   - Error message (full stack trace)
   - Docker logs
   - Steps to reproduce
   - Your environment (OS, Docker version)

---

**Made with ❤️ by CampusConnect Team**
