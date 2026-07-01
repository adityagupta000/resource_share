#!/bin/bash
set -e

echo "=========================================="
echo "  CampusConnect - Fresh Setup Script"
echo "=========================================="
echo ""

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo -e "${YELLOW}[1/6]${NC} Stopping and removing existing containers..."
docker-compose down -v --remove-orphans 2>/dev/null || true

echo -e "${YELLOW}[2/6]${NC} Removing old images..."
docker rmi -f campusconnect:latest campus-cron:latest campus-backup:latest 2>/dev/null || true

echo -e "${YELLOW}[3/6]${NC} Building fresh images..."
docker-compose build --no-cache

echo -e "${YELLOW}[4/6]${NC} Starting services..."
docker-compose up -d

echo -e "${YELLOW}[5/6]${NC} Waiting for database to be ready..."
for i in {1..30}; do
  if docker exec campusconnect-db pg_isready -U campusconnect -d campusconnect > /dev/null 2>&1; then
    echo -e "${GREEN}✓${NC} Database is ready!"
    break
  fi
  echo -n "."
  sleep 1
done

echo ""
echo -e "${YELLOW}[6/6]${NC} Verifying tables were created..."
sleep 3

TABLE_COUNT=$(docker exec campusconnect-db psql -U campusconnect -d campusconnect -t -c "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public';" 2>/dev/null | tr -d ' ' || echo "0")

if [ "$TABLE_COUNT" -ge "8" ]; then
  echo -e "${GREEN}✓${NC} Success! $TABLE_COUNT tables created"

  echo ""
  echo "=========================================="
  echo -e "  ${GREEN}Setup Complete!${NC}"
  echo "=========================================="
  echo ""
  echo "🚀 CampusConnect is running at:"
  echo "   http://localhost:3000"
  echo ""
  echo "📊 Services:"
  docker-compose ps
else
  echo -e "${RED}✗${NC} Error: Tables not created (found: $TABLE_COUNT)"
  echo ""
  echo "Checking database logs:"
  docker logs campusconnect-db --tail 20
  exit 1
fi
