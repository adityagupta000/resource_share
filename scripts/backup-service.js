#!/usr/bin/env node

/**
 * CampusConnect Automated Backup Service
 *
 * Features:
 * - Daily automated backups at configurable time (default: 3 AM)
 * - Runs backup on startup
 * - Automatic cleanup of old backups (keeps last N backups)
 * - Compressed backups (gzip)
 * - Health logging
 */

const cron = require('node-cron');
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');

// Configuration
const config = {
  backupTime: process.env.BACKUP_TIME || '0 3 * * *', // 3 AM daily
  backupDir: '/backups',
  retentionDays: parseInt(process.env.BACKUP_RETENTION_DAYS) || 30,
  dbHost: process.env.DB_HOST || 'postgres',
  dbUser: process.env.DB_USER || 'campusconnect',
  dbName: process.env.DB_NAME || 'campusconnect',
  dbPassword: process.env.DB_PASSWORD,
};

// Ensure backup directory exists
if (!fs.existsSync(config.backupDir)) {
  fs.mkdirSync(config.backupDir, { recursive: true });
}

/**
 * Create a database backup
 */
function createBackup() {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `backup_${timestamp}.sql.gz`;
  const filepath = path.join(config.backupDir, filename);

  console.log(`[${new Date().toISOString()}] Starting backup...`);

  const cmd = `PGPASSWORD="${config.dbPassword}" pg_dump -h ${config.dbHost} -U ${config.dbUser} -d ${config.dbName} --no-owner --no-acl | gzip > ${filepath}`;

  exec(cmd, (error, stdout, stderr) => {
    if (error) {
      console.error(`[${new Date().toISOString()}] ❌ Backup failed: ${error.message}`);
      console.error(stderr);
      return;
    }

    // Get file size
    const stats = fs.statSync(filepath);
    const fileSizeMB = (stats.size / (1024 * 1024)).toFixed(2);

    console.log(`[${new Date().toISOString()}] ✅ Backup created: ${filename} (${fileSizeMB} MB)`);

    // Cleanup old backups
    cleanupOldBackups();
  });
}

/**
 * Remove old backups beyond retention period
 */
function cleanupOldBackups() {
  try {
    const files = fs.readdirSync(config.backupDir)
      .filter(f => f.startsWith('backup_') && f.endsWith('.sql.gz'))
      .map(f => ({
        name: f,
        path: path.join(config.backupDir, f),
        time: fs.statSync(path.join(config.backupDir, f)).mtime.getTime()
      }))
      .sort((a, b) => b.time - a.time); // Sort newest first

    if (files.length > config.retentionDays) {
      const toDelete = files.slice(config.retentionDays);
      toDelete.forEach(f => {
        fs.unlinkSync(f.path);
        console.log(`[${new Date().toISOString()}] 🗑️  Deleted old backup: ${f.name}`);
      });

      console.log(`[${new Date().toISOString()}] Cleaned up ${toDelete.length} old backup(s), kept ${config.retentionDays}`);
    }
  } catch (error) {
    console.error(`[${new Date().toISOString()}] ⚠️  Cleanup error: ${error.message}`);
  }
}

/**
 * List all backups
 */
function listBackups() {
  try {
    const files = fs.readdirSync(config.backupDir)
      .filter(f => f.startsWith('backup_') && f.endsWith('.sql.gz'))
      .map(f => {
        const stats = fs.statSync(path.join(config.backupDir, f));
        return {
          name: f,
          size: `${(stats.size / (1024 * 1024)).toFixed(2)} MB`,
          created: stats.mtime.toISOString()
        };
      })
      .sort((a, b) => new Date(b.created) - new Date(a.created));

    console.log(`[${new Date().toISOString()}] 📦 Available backups: ${files.length}`);
    files.slice(0, 5).forEach(f => {
      console.log(`  - ${f.name} (${f.size}, ${f.created})`);
    });
  } catch (error) {
    console.error(`[${new Date().toISOString()}] ⚠️  List error: ${error.message}`);
  }
}

// ============================================
// Main Service
// ============================================

console.log('============================================');
console.log('CampusConnect Backup Service');
console.log('============================================');
console.log(`Database: ${config.dbHost}:5432/${config.dbName}`);
console.log(`Backup directory: ${config.backupDir}`);
console.log(`Schedule: ${config.backupTime}`);
console.log(`Retention: ${config.retentionDays} days`);
console.log('============================================');

// Run initial backup on startup
console.log(`[${new Date().toISOString()}] Running initial backup...`);
setTimeout(() => {
  createBackup();
  listBackups();
}, 5000); // Wait 5 seconds for database to be ready

// Schedule daily backups
cron.schedule(config.backupTime, () => {
  console.log(`[${new Date().toISOString()}] Scheduled backup triggered`);
  createBackup();
}, {
  timezone: process.env.TZ || 'UTC'
});

console.log(`[${new Date().toISOString()}] ✅ Backup service started successfully`);
console.log(`[${new Date().toISOString()}] Next backup: ${config.backupTime} (${process.env.TZ || 'UTC'})`);

// Health check logging every hour
setInterval(() => {
  console.log(`[${new Date().toISOString()}] ❤️  Backup service is running`);
  listBackups();
}, 60 * 60 * 1000);

// Handle graceful shutdown
process.on('SIGTERM', () => {
  console.log(`[${new Date().toISOString()}] ⚠️  Received SIGTERM, shutting down gracefully...`);
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log(`[${new Date().toISOString()}] ⚠️  Received SIGINT, shutting down gracefully...`);
  process.exit(0);
});
