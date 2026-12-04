#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

SERVER_HOST="${SERVER_HOST:-103.236.92.40}"
SERVER_PORT="${SERVER_PORT:-45117}"
SERVER_USER="${SERVER_USER:-root}"
DEPLOY_DIR="${DEPLOY_DIR:-/opt/drag-visual}"
PLATFORM="${PLATFORM:-linux/amd64}"
TAG="${TAG:-$(git rev-parse --short HEAD 2>/dev/null || date +%Y%m%d%H%M%S)}"

API_IMAGE="drag-visual-api:${TAG}"
WEB_IMAGE="drag-visual-web:${TAG}"

SSH_KEY="${SSH_KEY:-$HOME/.ssh/drag_visual_deploy}"
SSH_OPTS=(-o StrictHostKeyChecking=accept-new -o ConnectTimeout=30)
if [[ -f "$SSH_KEY" ]]; then
  SSH_OPTS+=(-i "$SSH_KEY")
fi

echo "==> [1/4] Building linux/amd64 images (tag: ${TAG})..."
docker buildx build --platform "$PLATFORM" -f apps/api/Dockerfile -t "$API_IMAGE" --load .
docker buildx build --platform "$PLATFORM" -f apps/web/Dockerfile -t "$WEB_IMAGE" --load .

echo "==> [2/4] Uploading compose.prod.yaml to ${SERVER_USER}@${SERVER_HOST}:${DEPLOY_DIR}..."
ssh "${SSH_OPTS[@]}" -p "$SERVER_PORT" "${SERVER_USER}@${SERVER_HOST}" "mkdir -p ${DEPLOY_DIR}"
scp "${SSH_OPTS[@]}" -P "$SERVER_PORT" compose.prod.yaml "${SERVER_USER}@${SERVER_HOST}:${DEPLOY_DIR}/compose.prod.yaml"

echo "==> [3/4] Transferring Docker images to server..."
docker save "$API_IMAGE" "$WEB_IMAGE" | gzip | ssh "${SSH_OPTS[@]}" -p "$SERVER_PORT" "${SERVER_USER}@${SERVER_HOST}" "gunzip | docker load"

if ! ssh "${SSH_OPTS[@]}" -p "$SERVER_PORT" "${SERVER_USER}@${SERVER_HOST}" "docker image inspect postgres:16-alpine >/dev/null 2>&1"; then
  echo "==> [3.5/4] Syncing postgres:16-alpine (${PLATFORM}) to server..."
  docker pull --platform "$PLATFORM" postgres:16-alpine
  docker save postgres:16-alpine | gzip | ssh "${SSH_OPTS[@]}" -p "$SERVER_PORT" "${SERVER_USER}@${SERVER_HOST}" "gunzip | docker load"
fi

echo "==> [4/4] Starting containers on server..."
ssh "${SSH_OPTS[@]}" -p "$SERVER_PORT" "${SERVER_USER}@${SERVER_HOST}" bash -s << EOF
set -euo pipefail
cd "${DEPLOY_DIR}"
API_IMAGE="${API_IMAGE}" WEB_IMAGE="${WEB_IMAGE}" docker compose -f compose.prod.yaml up -d --remove-orphans
docker image prune -f
docker compose -f compose.prod.yaml ps
EOF

echo "==> Deploy complete! Access: http://${SERVER_HOST}:45271"
