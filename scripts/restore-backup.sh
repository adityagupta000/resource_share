#!/bin/bash
# ============================================
# CampusConnect Database Restore Script
# ============================================

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Check if backup file is provided
if [ -z "$1" ]; then
  echo -e "${RED}❌ Error: No backup file specified${NC}"
  echo ""
  echo "Usage: ./scripts/restore-backup.sh <backup_file>"
  echo ""
  echo "Available backups (5 most recent):"
  ls -lht database/backups/backup_*.sql.gz 2>/dev/null | head -5 | awk '{print "  - " $9 " (" $5 ", " $6 " " $7 " " $8 ")"}'
  echo ""
  exit 1
fi

BACKUP_FILE="$1"

# Check if backup file exists
if [ ! -f "$BACKUP_FILE" ]; then
  echo -e "${RED}❌ Error: Backup file not found: $BACKUP_FILE${NC}"
  exit 1
fi

echo "============================================"
echo "  CampusConnect Database Restore"
echo "============================================"
echo ""
echo -e "${YELLOW}⚠️  WARNING: This will replace the current database!${NC}"
echo ""
echo "Backup file: $BACKUP_FILE"
echo "File size: $(du -h "$BACKUP_FILE" | cut -f1)"
echo ""
read -p "Are you sure you want to continue? Type 'yes' to proceed: " confirm

if [ "$confirm" != "yes" ]; then
  echo -e "${YELLOW}Restore cancelled.${NC}"
  exit 0
fi

echo ""
echo "[1/5] Stopping application and cron services..."
docker-compose stop campusconnect-app cron 2>/dev/null || true

echo "[2/5] Creating safety backup of current database..."
SAFETY_BACKUP="database/backups/pre-restore-backup_$(date +%Y%m%d_%H%M%S).sql.gz"
docker exec campusconnect-db pg_dump -U campusconnect -d campusconnect --no-owner --no-acl | gzip > "$SAFETY_BACKUP"
echo -e "${GREEN}✅ Safety backup created: $SAFETY_BACKUP${NC}"

echo "[3/5] Dropping existing database..."
docker exec -i campusconnect-db psql -U campusconnect -d postgres -c "DROP DATABASE IF EXISTS campusconnect;"
docker exec -i campusconnect-db psql -U campusconnect -d postgres -c "CREATE DATABASE campusconnect OWNER campusconnect;"
echo -e "${GREEN}✅ Database recreated${NC}"

echo "[4/5] Restoring backup..."
gunzip -c "$BACKUP_FILE" | docker exec -i campusconnect-db psql -U campusconnect -d campusconnect

if [ $? -eq 0 ]; then
  echo -e "${GREEN}✅ Database restored successfully${NC}"
else
  echo -e "${RED}❌ Restore failed! Attempting to restore from safety backup...${NC}"
  gunzip -c "$SAFETY_BACKUP" | docker exec -i campusconnect-db psql -U campusconnect -d campusconnect
  echo -e "${YELLOW}⚠️  Rolled back to pre-restore state${NC}"
  exit 1
fi

echo "[5/5] Starting services..."
docker-compose start campusconnect-app cron

echo ""
echo "============================================"
echo -e "${GREEN}✅ Restore Complete!${NC}"
echo "============================================"
echo ""
echo "Verify the restore:"
echo "  docker exec -it campusconnect-db psql -U campusconnect -d campusconnect -c 'SELECT COUNT(*) FROM profiles;'"
echo ""
echo "View logs:"
echo "  docker-compose logs -f campusconnect-app"
echo ""
