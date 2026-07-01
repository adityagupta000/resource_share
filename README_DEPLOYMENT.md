# CampusConnect - On-Premises Deployment Guide

**Enterprise-grade, self-hosted college management system**

[![Docker](https://img.shields.io/badge/Docker-Ready-blue)](https://www.docker.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-blue)](https://www.postgresql.org/)
[![Next.js](https://img.shields.io/badge/Next.js-15-black)](https://nextjs.org/)
[![License](https://img.shields.io/badge/License-Proprietary-red)]()

---

## 🎯 What is CampusConnect?

CampusConnect is a complete college management platform designed for **on-premises deployment** at educational institutions. Each college gets a fully isolated instance with zero external dependencies.

### Key Features

- 📚 **Resource Library** - Study materials, notes, PYQs
- 📝 **Assignment Tracker** - Personal task management
- 🔍 **Lost & Found** - Campus-wide lost item marketplace  
- 💬 **Feedback System** - Bug reports and feature requests
- ⭐ **Ratings & Reviews** - Community-driven quality control
- 👥 **User Management** - Role-based access control
- 🔐 **Self-hosted Auth** - No external authentication dependencies
- 💾 **Automated Backups** - Daily database backups with retention
- 🔒 **SSL/TLS Support** - Built-in HTTPS with Let's Encrypt
- 📊 **Admin Dashboard** - Complete system monitoring and configuration

---

## 🏗️ Architecture

```
┌─────────────────────────────────────────┐
│         Nginx Reverse Proxy              │
│         (SSL/TLS Termination)            │
└────────────┬────────────────────────────┘
             │
┌────────────▼────────────────────────────┐
│     CampusConnect Application            │
│       (Next.js + Node.js)                │
└────────────┬────────────────────────────┘
             │
┌────────────▼────────────────────────────┐
│      PostgreSQL Database                 │
│    (Persistent Volume Storage)           │
└──────────────────────────────────────────┘

Background Services:
- Cron Service (Lost & Found cleanup)
- Backup Service (Automated backups)
- Certbot (SSL certificate renewal)
```

---

## 📋 System Requirements

### Minimum Requirements (Small College < 1000 users)
- **CPU**: 2 cores
- **RAM**: 4 GB
- **Disk**: 50 GB SSD
- **OS**: Ubuntu 20.04+ / Debian 11+ / RHEL 8+ / Windows Server 2019+
- **Network**: Static IP or domain name

### Recommended Requirements (Medium College 1000-5000 users)
- **CPU**: 4 cores
- **RAM**: 8 GB
- **Disk**: 100 GB SSD
- **OS**: Ubuntu 22.04 LTS
- **Network**: Static IP with dedicated domain

### Large Deployment (5000+ users)
- **CPU**: 8+ cores
- **RAM**: 16+ GB
- **Disk**: 200+ GB NVMe SSD
- **OS**: Ubuntu 22.04 LTS
- **Network**: Load balancer + multiple app instances

### Software Dependencies
- Docker Engine 20.10+
- Docker Compose 2.0+
- Git (for updates)
- OpenSSL (for certificate generation)

---

## 🚀 Quick Start (One-Command Installation)

### 1. Clone the Repository
```bash
git clone https://github.com/yourorg/campusconnect.git
cd campusconnect
```

### 2. Run the Installer
```bash
./install.sh
```

The installer will:
- ✅ Check prerequisites (Docker, Docker Compose)
- ✅ Generate secure random secrets
- ✅ Prompt for college information
- ✅ Configure SMTP for email
- ✅ Set up SSL/TLS certificates
- ✅ Build and start all services
- ✅ Create admin user

### 3. Access the Application
```
https://your-college-domain.edu

Admin Login:
Email: (from installation)
Password: (check .env file for ADMIN_PASSWORD)
```

⚠️ **IMPORTANT**: Change the admin password immediately after first login!

---

## 🔧 Manual Installation

If the automated installer doesn't work, follow these steps:

### Step 1: Install Docker & Docker Compose

**Ubuntu/Debian:**
```bash
curl -fsSL https://get.docker.com -o get-docker.sh
sudo sh get-docker.sh
sudo apt-get install docker-compose-plugin
```

**RHEL/CentOS:**
```bash
sudo yum install -y yum-utils
sudo yum-config-manager --add-repo https://download.docker.com/linux/centos/docker-ce.repo
sudo yum install docker-ce docker-ce-cli containerd.io docker-compose-plugin
sudo systemctl start docker
```

### Step 2: Generate Secrets
```bash
./scripts/generate-secrets.sh
# Copy the output to a secure location
```

### Step 3: Create Configuration File
```bash
cp .env.template .env
nano .env  # Edit with your values
```

**Required Changes in .env:**
- `DB_PASSWORD` - Database password (from generate-secrets.sh)
- `JWT_SECRET` - JWT signing secret (from generate-secrets.sh)
- `ADMIN_PASSWORD` - Initial admin password
- `ADMIN_EMAIL` - Admin email address
- `COLLEGE_NAME` - Your college name
- `COLLEGE_DOMAIN` - Your domain (e.g., campus.college.edu)
- `SMTP_*` - Email server configuration

### Step 4: Set Up SSL Certificate

**Option A: Let's Encrypt (Recommended for production)**
```bash
./scripts/setup-ssl.sh your-domain.edu admin@college.edu
```

**Option B: Self-Signed (For testing only)**
```bash
./scripts/setup-ssl.sh localhost
```

### Step 5: Build and Start Services
```bash
docker-compose build
docker-compose up -d
```

### Step 6: Verify Installation
```bash
# Check services are running
docker-compose ps

# View logs
docker-compose logs -f

# Test database connection
docker exec -it campusconnect-db psql -U campusconnect -d campusconnect -c "SELECT COUNT(*) FROM profiles;"
```

---

## 📧 SMTP Configuration

CampusConnect requires SMTP for:
- Email confirmation during signup
- Password reset emails
- Admin notifications

### Gmail Setup (Easiest)
1. Enable 2-Factor Authentication on your Google account
2. Go to https://myaccount.google.com/apppasswords
3. Create an app password for "Mail"
4. Use these settings in `.env`:
   ```bash
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_USER=your-email@gmail.com
   SMTP_PASS=<16-character-app-password>
   ```

### Office 365 Setup
```bash
SMTP_HOST=smtp.office365.com
SMTP_PORT=587
SMTP_USER=notifications@college.edu
SMTP_PASS=<your-password>
```

### SendGrid Setup (Recommended for high volume)
```bash
SMTP_HOST=smtp.sendgrid.net
SMTP_PORT=587
SMTP_USER=apikey
SMTP_PASS=<your-sendgrid-api-key>
```

### Test SMTP Configuration
```bash
docker exec -it campusconnect-app node -e "
const nodemailer = require('nodemailer');
const transport = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: process.env.SMTP_PORT,
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
});
transport.verify().then(() => console.log('✅ SMTP working')).catch(console.error);
"
```

---

## 🔐 Security Best Practices

### 1. Change Default Passwords
```bash
# Generate new secure passwords
./scripts/generate-secrets.sh

# Update .env file with new values
nano .env

# Restart services
docker-compose restart
```

### 2. Enable Firewall
```bash
# Ubuntu/Debian
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 22/tcp  # SSH only from trusted IPs
sudo ufw enable

# RHEL/CentOS
sudo firewall-cmd --permanent --add-service=http
sudo firewall-cmd --permanent --add-service=https
sudo firewall-cmd --reload
```

### 3. Restrict Database Access
Edit `docker-compose.yml`:
```yaml
postgres:
  ports:
    # - "5432:5432"  # Comment this out - no external access
```

### 4. Regular Backups
Backups run automatically at 3 AM daily. To verify:
```bash
# Check backup service logs
docker logs campusconnect-backup -f

# List backups
ls -lh database/backups/

# Test restore
./scripts/restore-backup.sh database/backups/backup_<latest>.sql.gz
```

### 5. Keep Updated
```bash
# Pull latest changes
git pull origin main

# Run update script
./update.sh
```

---

## 🛠️ Operations

### Daily Operations

**View Logs:**
```bash
docker-compose logs -f               # All services
docker logs campusconnect-app -f     # Application only
docker logs campusconnect-db -f      # Database only
docker logs campusconnect-backup -f  # Backup service
```

**Check Service Status:**
```bash
docker-compose ps
docker stats                         # Resource usage
```

**Database Operations:**
```bash
# Connect to database
docker exec -it campusconnect-db psql -U campusconnect -d campusconnect

# View active users
docker exec -it campusconnect-db psql -U campusconnect -d campusconnect -c "SELECT COUNT(*) FROM profiles;"

# Check database size
docker exec -it campusconnect-db psql -U campusconnect -d campusconnect -c "SELECT pg_size_pretty(pg_database_size('campusconnect'));"
```

### Backup & Restore

**Manual Backup:**
```bash
./scripts/manual-backup.sh
```

**Restore from Backup:**
```bash
# List available backups
ls -lh database/backups/

# Restore specific backup
./scripts/restore-backup.sh database/backups/backup_YYYYMMDD_HHMMSS.sql.gz
```

**Copy Backup to Remote Server:**
```bash
# Using SCP
scp database/backups/backup_latest.sql.gz user@backup-server:/backups/

# Using rsync
rsync -avz database/backups/ user@backup-server:/backups/campusconnect/
```

### Starting & Stopping

```bash
# Start all services
docker-compose up -d

# Stop all services
docker-compose down

# Restart specific service
docker-compose restart campusconnect-app

# Rebuild after code changes
docker-compose build campusconnect-app
docker-compose up -d campusconnect-app
```

---

## 🐛 Troubleshooting

### Service Won't Start

```bash
# Check logs
docker-compose logs

# Rebuild from scratch
docker-compose down -v
docker-compose build --no-cache
docker-compose up -d
```

### Database Connection Errors

```bash
# Check database is healthy
docker exec -it campusconnect-db pg_isready -U campusconnect

# Check environment variables
docker exec campusconnect-app env | grep DB_

# Restart database
docker-compose restart postgres
```

### Email Not Sending

```bash
# Test SMTP connection
docker exec -it campusconnect-app node -e "console.log(process.env.SMTP_HOST, process.env.SMTP_PORT)"

# Check SMTP logs
docker logs campusconnect-app | grep -i smtp
```

### SSL Certificate Issues

```bash
# Check certificate validity
openssl s_client -connect your-domain.edu:443 -servername your-domain.edu

# Renew Let's Encrypt certificate
docker-compose run --rm certbot renew

# Restart nginx
docker-compose restart nginx
```

### High Memory Usage

```bash
# Check resource usage
docker stats

# Adjust limits in docker-compose.yml
# Then restart:
docker-compose down
docker-compose up -d
```

---

## 📊 Monitoring

### Built-in Health Check
```bash
curl https://your-domain.edu/api/health
```

Expected output:
```json
{
  "status": "healthy",
  "timestamp": "2026-07-01T12:00:00.000Z",
  "services": {
    "database": {
      "status": "healthy",
      "latency_ms": 5
    },
    "memory": {
      "status": "healthy",
      "usage_mb": 512
    }
  }
}
```

### Admin Dashboard
Access at: `https://your-domain.edu/admin/monitoring`

Features:
- Real-time service status
- Resource usage graphs
- Active user count
- Database size and growth
- Recent errors log
- Backup status

---

## 🔄 Updating

### Minor Updates (Security patches, bug fixes)
```bash
./update.sh
```

### Major Updates (New features, breaking changes)
1. **Backup first:** `./scripts/manual-backup.sh`
2. **Read changelog:** `cat CHANGELOG.md`
3. **Pull changes:** `git pull origin main`
4. **Run migrations:** Handled automatically on restart
5. **Update:** `docker-compose build && docker-compose up -d`
6. **Verify:** Check `/api/health` and test key features

---

## 📞 Support

### Getting Help
- **Documentation:** See `docs/` folder
- **GitHub Issues:** https://github.com/yourorg/campusconnect/issues
- **Email Support:** support@campusconnect.com

### Reporting Bugs
Include:
1. Docker and OS versions
2. Relevant logs (`docker-compose logs`)
3. Steps to reproduce
4. Expected vs actual behavior

---

## 📄 License

**Proprietary Software - All Rights Reserved**

This software is licensed for on-premises deployment at educational institutions only. Contact us for licensing terms.

---

## 🎓 For College IT Teams

Need help with deployment? We offer:
- ✅ **Installation Support** - We'll help you get started
- ✅ **Training** - Training sessions for IT staff
- ✅ **Custom Configuration** - Tailored to your needs
- ✅ **Priority Support** - 24/7 assistance for critical issues

Contact: sales@campusconnect.com

---

**Made with ❤️ for educational institutions**
