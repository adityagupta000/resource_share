# 🚀 CampusConnect - Quick Start Guide

## One-Command Fresh Setup

### Windows (PowerShell/CMD)
```bash
setup.bat
```

### Linux/Mac
```bash
./setup.sh
```

## What It Does

The setup script will:

1. ✅ Stop and remove all existing containers
2. ✅ Remove old Docker volumes (clean slate)
3. ✅ Remove old Docker images
4. ✅ Build fresh images from scratch
5. ✅ Start all services (app, database, backup, cron)
6. ✅ Wait for database to be ready
7. ✅ Verify all tables are created

## After Setup

Once setup completes, you'll see:

```
==========================================
  Setup Complete!
==========================================

🚀 CampusConnect is running at:
   http://localhost:3000

📊 Services:
  campusconnect-app      ✅ healthy
  campusconnect-db       ✅ healthy
  campusconnect-backup   ✅ running
  campus_cron            ✅ running
```

## Test Your Installation

1. **Open the app**: http://localhost:3000
2. **Sign up**: Create a new account at `/auth/sign-up`
3. **Check email**: Look for confirmation email
4. **Confirm**: Click the confirmation link
5. **Auto-login**: You'll be redirected to dashboard

## Troubleshooting

### Tables Not Created?

If you get "relation does not exist" errors:

```bash
# Check if init scripts ran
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

If tables are missing, the volume wasn't properly cleaned. Run:

```bash
# Windows
docker-compose down -v
setup.bat

# Linux/Mac
docker-compose down -v
./setup.sh
```

### Database Connection Issues?

```bash
# Check if database is running
docker logs campusconnect-db --tail 20

# Check if database is healthy
docker exec campusconnect-db pg_isready -U campusconnect
```

### App Not Starting?

```bash
# Check app logs
docker logs campusconnect-app --tail 50

# Restart app only
docker-compose restart campusconnect-app
```

## Manual Commands

If you need more control:

```bash
# Stop everything
docker-compose down -v

# Build without cache
docker-compose build --no-cache

# Start services
docker-compose up -d

# View logs
docker-compose logs -f

# Check status
docker-compose ps

# Execute SQL directly
docker exec -it campusconnect-db psql -U campusconnect -d campusconnect
```

## Environment Setup

Before first run, copy `.env.template` to `.env` and configure:

```bash
# Required
DB_PASSWORD=your_secure_password
JWT_SECRET=your_jwt_secret_min_32_chars
SMTP_USER=your_email@gmail.com
SMTP_PASS=your_app_password

# Optional
APP_URL=http://localhost:3000
ADMIN_EMAIL=admin@example.com
```

Generate secure secrets:

```bash
# Windows (PowerShell)
-join ((65..90) + (97..122) + (48..57) | Get-Random -Count 32 | % {[char]$_})

# Linux/Mac
openssl rand -hex 32
```

## Next Steps

1. **Configure SMTP**: Set up email in `.env` for confirmation emails
2. **Create Admin**: First user with admin email becomes admin
3. **Upload Resources**: Share study materials
4. **Post Lost Items**: Use lost & found feature
5. **Track Assignments**: Never miss a deadline

## Support

- **Issues**: Report at GitHub Issues
- **Logs**: Check `docker logs` for debugging
- **Health**: http://localhost:3000/api/health

---

**Made with ❤️ by CampusConnect Team**
