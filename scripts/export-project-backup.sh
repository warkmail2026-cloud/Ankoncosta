#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-/tmp}"
TIMESTAMP="$(date -u +%Y%m%d-%H%M%S)"
ARCHIVE_PATH="${1:-${BACKUP_DIR}/nexus-chat-pro-backup-${TIMESTAMP}.tar.gz}"

mkdir -p "$(dirname "${ARCHIVE_PATH}")"

tar -czf "${ARCHIVE_PATH}" \
  -C "${ROOT_DIR}" \
  --exclude='node_modules' \
  --exclude='dist' \
  --exclude='.git' \
  --exclude='.env' \
  --exclude='.env.local' \
  --exclude='.env.*.local' \
  --exclude='.ai-master-key' \
  --exclude='.push-vapid-keys.json' \
  --exclude='.push-subscriptions.json' \
  --exclude='.push-preferences.json' \
  --exclude='.push-update-history.json' \
  --exclude='android/.gradle' \
  --exclude='android/app/build' \
  .

echo "Backup created: ${ARCHIVE_PATH}"
ls -lh "${ARCHIVE_PATH}"
