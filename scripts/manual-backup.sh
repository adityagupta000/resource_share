#!/bin/bash
# ============================================
# CampusConnect Manual Backup Script
# ============================================

set -e

# Colors for output
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo "============================================"
echo "  CampusConnect Manual Backup"
echo "============================================"
echo ""

# Create backup directory if it doesn't exist
mkdir -p database/backups

# Generate backup filename
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="database/backups/manual-backup_${TIMESTAMP}.sql.gz"

echo "Creating backup..."
echo "Target: $BACKUP_FILE"
echo ""

# Check if database is running
if ! docker ps | grep -q campusconnect-db; then
  echo -e "${YELLOW}⚠️  Warning: Database container is not running${NC}"
  echo "Start it with: docker-compose up -d postgres"
  exit 1
fi

# Create backup
docker exec campusconnect-db pg_dump -U campusconnect -d campusconnect --no-owner --no-acl | gzip > "$BACKUP_FILE"

if [ $? -eq 0 ]; then
  FILE_SIZE=$(du -h "$BACKUP_FILE" | cut -f1)
  echo -e "${GREEN}✅ Backup created successfully${NC}"
  echo ""
  echo "Backup details:"
  echo "  File: $BACKUP_FILE"
  echo "  Size: $FILE_SIZE"
  echo "  Created: $(date)"
  echo ""
  echo "To restore this backup:"
  echo "  ./scripts/restore-backup.sh $BACKUP_FILE"
  echo ""
else
  echo -e "${RED}❌ Backup failed${NC}"
  exit 1
fi

# List recent backups
echo "Recent backups (5 most recent):"
ls -lht database/backups/*.sql.gz 2>/dev/null | head -5 | awk '{print "  - " $9 " (" $5 ", " $6 " " $7 " " $8 ")"}'
echo ""
