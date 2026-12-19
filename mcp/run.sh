#!/bin/sh
# Build and (re)start the MMC MCP server.
set -e
cd "$(dirname "$0")"
docker build -t mmc-mcp:1.0 .
docker rm -f mmc-mcp >/dev/null 2>&1 || true
docker run -d --name mmc-mcp --restart unless-stopped --network host \
  --env-file ./.env mmc-mcp:1.0
