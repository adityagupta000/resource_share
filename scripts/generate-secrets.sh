#!/bin/bash
# ============================================
# CampusConnect Secrets Generator
# Generates secure random secrets for deployment
# ============================================

set -e

# Colors for output
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m' # No Color

echo ""
echo "============================================"
echo "  CampusConnect Secrets Generator"
echo "============================================"
echo ""

# Check if openssl is available
if ! command -v openssl &> /dev/null; then
  echo -e "${YELLOW}⚠️  Warning: openssl not found. Using fallback method.${NC}"
  USE_FALLBACK=true
else
  USE_FALLBACK=false
fi

# Generate secrets
if [ "$USE_FALLBACK" = true ]; then
  # Fallback using /dev/urandom
  JWT_SECRET=$(cat /dev/urandom | tr -dc 'a-zA-Z0-9' | fold -w 64 | head -n 1)
  DB_PASSWORD=$(cat /dev/urandom | tr -dc 'a-zA-Z0-9!@#$%^&*' | fold -w 25 | head -n 1)
  ADMIN_PASSWORD=$(cat /dev/urandom | tr -dc 'a-zA-Z0-9!@#$%' | fold -w 16 | head -n 1)
  CRON_SECRET=$(cat /dev/urandom | tr -dc 'a-zA-Z0-9' | fold -w 32 | head -n 1)
else
  # Use openssl for better entropy
  JWT_SECRET=$(openssl rand -hex 32)
  DB_PASSWORD=$(openssl rand -base64 32 | tr -d "=+/" | cut -c1-25)
  ADMIN_PASSWORD=$(openssl rand -base64 16 | tr -d "=+/" | cut -c1-16)
  CRON_SECRET=$(openssl rand -hex 16)
fi

echo -e "${CYAN}Generated secure secrets:${NC}"
echo ""
echo "# ============================================"
echo "# CampusConnect Secrets - Generated $(date)"
echo "# ⚠️  KEEP THESE SECURE! DO NOT COMMIT TO GIT!"
echo "# ============================================"
echo ""
echo "JWT_SECRET=$JWT_SECRET"
echo "DB_PASSWORD=$DB_PASSWORD"
echo "ADMIN_PASSWORD=$ADMIN_PASSWORD"
echo "CRON_SECRET=$CRON_SECRET"
echo ""
echo -e "${GREEN}✅ Secrets generated successfully${NC}"
echo ""
echo -e "${YELLOW}⚠️  IMPORTANT:${NC}"
echo "1. Copy these values to your .env file"
echo "2. Save them in a secure password manager"
echo "3. Delete this output after copying"
echo "4. Never commit .env file to version control"
echo ""
echo "To add to .env file automatically:"
echo "  ./scripts/generate-secrets.sh >> .secrets.tmp"
echo "  # Then manually copy values from .secrets.tmp to .env"
echo "  # Finally: rm .secrets.tmp"
echo ""
