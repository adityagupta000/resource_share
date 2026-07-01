#!/bin/bash
# Delete all data from database (keeps schema)

echo "⚠️  WARNING: This will delete ALL data from the database!"
echo "Schema will be preserved, but all data will be lost."
echo ""
read -p "Are you sure? Type 'DELETE ALL DATA' to confirm: " confirm

if [ "$confirm" != "DELETE ALL DATA" ]; then
  echo "Aborted. No data was deleted."
  exit 0
fi

echo ""
echo "Deleting all data..."

docker exec -i campusconnect-db psql -U campusconnect -d campusconnect < scripts/delete-all-data.sql

echo ""
echo "✅ All data deleted successfully!"
echo ""
echo "Tables and schema are still intact."
echo "You can now create new users and data."
