# MMC MCP server

Lets Claude use Mars Media Centre (MMC) through MMC's own API.
Built 2026-12-19. It lives outside the `mmc` project folder, so MMC updates do not touch it.

## What it does
Tools: mmc_status, mmc_downloads, mmc_history, mmc_calendar, mmc_search,
mmc_list_requests, mmc_request.
It uses only MMC's public API routes, so it holds no MMC admin login.
It cannot delete anything or change settings.
mmc_request refuses a title that is already in Plex or already requested.

## How it runs
- Container `mmc-mcp`, image `mmc-mcp:1.0`, host network, listening on 127.0.0.1:3110 only.
- Settings in `.env` (MMC_URL, PLEX_URL, PLEX_TOKEN, MCP_HOST, MCP_PORT).
- Reached from outside through the same Caddy container as the Plex MCP
  (`plex-mcp-auth`, config in /home/mmc/plex-mcp/Caddyfile), under the
  existing secret path with `/mmc` added.

## Rebuild / restart
    cd /home/mmc/mmc-mcp && ./run.sh

## Remove
    docker rm -f mmc-mcp
    cp /home/mmc/plex-mcp/Caddyfile.bak.20261219 /home/mmc/plex-mcp/Caddyfile
    docker restart plex-mcp-auth
