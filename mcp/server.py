"""MMC MCP server: lets Claude use Mars Media Centre through MMC's own API.

Uses only MMC's public API routes (requests, downloads, dashboard, health,
vpn, calendar), so it holds no MMC admin credential. It can search, request
and report. It cannot delete anything or change settings.
"""
import os
import re

import httpx
from fastmcp import FastMCP

MMC_URL = os.environ.get("MMC_URL", "http://127.0.0.1:3000").rstrip("/")
PLEX_URL = os.environ.get("PLEX_URL", "").rstrip("/")
PLEX_TOKEN = os.environ.get("PLEX_TOKEN", "")
HOST = os.environ.get("MCP_HOST", "127.0.0.1")
PORT = int(os.environ.get("MCP_PORT", "3110"))

SEERR_STATUS = {
    1: "not in library",
    2: "requested (pending)",
    3: "requested (processing)",
    4: "partially available",
    5: "available",
    6: "deleted",
}
BLOCKING = {2, 3, 5}

mcp = FastMCP(
    "Mars Media Centre",
    instructions=(
        "Tools for Jim's Mars Media Centre (MMC). Make every movie or TV "
        "download request with mmc_request, after mmc_search. mmc_request "
        "refuses titles that are already in Plex or already requested."
    ),
)


async def _mmc(method: str, path: str, **kw):
    async with httpx.AsyncClient(timeout=45) as c:
        r = await c.request(method, f"{MMC_URL}/api/{path}", **kw)
    try:
        body = r.json()
    except ValueError:
        body = {"raw": r.text[:300]}
    if r.status_code >= 400:
        raise RuntimeError(f"MMC returned HTTP {r.status_code} for {path}: {str(body)[:300]}")
    return body


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower())


async def _plex_match(title: str, year, media_type: str):
    """Look for the title in Plex. Returns (checked, match_or_None)."""
    if not (PLEX_URL and PLEX_TOKEN and title):
        return False, None
    want = "movie" if media_type == "movie" else "show"
    try:
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.get(
                f"{PLEX_URL}/hubs/search",
                params={"query": title, "limit": 15},
                headers={"X-Plex-Token": PLEX_TOKEN, "Accept": "application/json"},
            )
        r.raise_for_status()
        hubs = r.json().get("MediaContainer", {}).get("Hub", [])
    except Exception:
        return False, None
    for hub in hubs:
        if hub.get("type") != want:
            continue
        for item in hub.get("Metadata", []) or []:
            if _norm(item.get("title")) != _norm(title):
                continue
            py = item.get("year")
            if year and py and abs(int(py) - int(year)) > 1:
                continue
            found = {"title": item.get("title"), "year": py, "library": item.get("librarySectionTitle")}
            if want == "show":
                found["seasons"] = item.get("childCount")
                found["episodes"] = item.get("leafCount")
            return True, found
    return True, None


def _year(res: dict):
    d = res.get("releaseDate") or res.get("firstAirDate") or ""
    return int(d[:4]) if d[:4].isdigit() else None


def _gb(n) -> float:
    return round((n or 0) / 1e9, 2)


@mcp.tool
async def mmc_status() -> dict:
    """Health of the MMC stack: each service, the VPN, and library counts."""
    out = {}
    for key, path in (("services", "health"), ("vpn", "vpn"), ("library", "dashboard/stats")):
        try:
            data = await _mmc("GET", path)
            out[key] = data.get("services", data) if key == "services" else data
        except Exception as e:  # report the part that failed, keep the rest
            out[key] = {"error": str(e)}
    if isinstance(out.get("services"), list):
        out["services"] = [{k: s.get(k) for k in ("name", "status", "version")} for s in out["services"]]
    return out


@mcp.tool
async def mmc_downloads() -> dict:
    """Active downloads in MMC (usenet and torrents) with progress and speed."""
    data = await _mmc("GET", "downloads")
    items = [
        {
            "name": i.get("name"),
            "source": i.get("source"),
            "category": i.get("category"),
            "status": i.get("status"),
            "progress_pct": round((i.get("progress") or 0) * 100, 1),
            "size_gb": _gb(i.get("sizeBytes")),
            "speed_mb_s": round((i.get("speedBytesPerSecond") or 0) / 1e6, 2),
            "eta_seconds": i.get("etaSeconds"),
            "added": i.get("addedAt"),
        }
        for i in data.get("items", [])
    ]
    return {"count": len(items), "total_size_gb": round(sum(i["size_gb"] for i in items), 1), "items": items}


@mcp.tool
async def mmc_history(limit: int = 20) -> dict:
    """Recent imports and failed downloads, newest first."""
    data = await _mmc("GET", "dashboard/history")
    recent = [
        {
            "title": r.get("title"),
            "type": r.get("type"),
            "event": r.get("eventType"),
            "quality": r.get("quality"),
            "date": r.get("date"),
            "size_gb": _gb(int(r["size"])) if r.get("size") else None,
        }
        for r in data.get("recent", [])[: max(1, min(limit, 100))]
    ]
    return {"stats": data.get("stats"), "recent": recent}


@mcp.tool
async def mmc_calendar() -> list:
    """Upcoming episodes and movie releases that MMC is tracking."""
    data = await _mmc("GET", "calendar")
    keys = ("type", "title", "subtitle", "seasonNumber", "episodeNumber", "airDate", "monitored", "hasFile")
    return [{k: e.get(k) for k in keys} for e in data]


@mcp.tool
async def mmc_search(query: str) -> dict:
    """Search for a movie or TV show to request. Returns each match's tmdb_id,
    its status in MMC, and whether it is already in Plex."""
    data = await _mmc("GET", "requests/search", params={"query": query})
    results = []
    for res in data.get("results", [])[:10]:
        mt = res.get("mediaType")
        if mt not in ("movie", "tv"):
            continue
        title = res.get("title") or res.get("name")
        year = _year(res)
        status = (res.get("mediaInfo") or {}).get("status", 1)
        checked, match = await _plex_match(title, year, mt)
        results.append(
            {
                "tmdb_id": res.get("id"),
                "media_type": mt,
                "title": title,
                "year": year,
                "mmc_status": SEERR_STATUS.get(status, f"status {status}"),
                "in_plex": match if checked else "not checked (Plex unreachable)",
                "overview": (res.get("overview") or "")[:200],
            }
        )
    return {"count": len(results), "results": results}


@mcp.tool
async def mmc_list_requests() -> dict:
    """Requests already made through MMC, with their status."""
    data = await _mmc("GET", "requests")
    out = []
    for r in data.get("results", []):
        media = r.get("media") or {}
        out.append(
            {
                "request_id": r.get("id"),
                "type": r.get("type"),
                "title": media.get("title") or media.get("name"),
                "tmdb_id": media.get("tmdbId"),
                "status": SEERR_STATUS.get(media.get("status"), f"status {media.get('status')}"),
                "created": r.get("createdAt"),
            }
        )
    return {"count": len(out), "requests": out}


@mcp.tool
async def mmc_request(media_type: str, tmdb_id: int, title: str, force: bool = False) -> dict:
    """Request a movie or TV show through MMC (TV requests cover all seasons).

    media_type is "movie" or "tv". tmdb_id and title come from mmc_search.
    Refuses if the title is already in Plex, already available or already
    requested. Set force=True only when the user has asked for it anyway.
    """
    if media_type not in ("movie", "tv"):
        return {"requested": False, "reason": 'media_type must be "movie" or "tv"'}
    data = await _mmc("GET", "requests/search", params={"query": title})
    res = next(
        (x for x in data.get("results", []) if x.get("id") == tmdb_id and x.get("mediaType") == media_type),
        None,
    )
    if res is None:
        return {
            "requested": False,
            "reason": f"No {media_type} with tmdb_id {tmdb_id} matches the title '{title}'. Run mmc_search first.",
        }
    real_title = res.get("title") or res.get("name")
    year = _year(res)
    status = (res.get("mediaInfo") or {}).get("status", 1)
    checked, match = await _plex_match(real_title, year, media_type)
    info = {
        "title": real_title,
        "year": year,
        "mmc_status": SEERR_STATUS.get(status, f"status {status}"),
        "in_plex": match if checked else "not checked (Plex unreachable)",
    }
    try:
        dl = await _mmc("GET", "downloads")
        active = [i.get("name") for i in dl.get("items", []) if _norm(real_title) in _norm(i.get("name"))]
    except Exception:
        active = []
    info["active_downloads"] = len(active)
    if not force:
        if match:
            return {"requested": False, "reason": "Already in Plex.", **info}
        if active:
            return {"requested": False, "reason": f"Already downloading ({len(active)} items in the queue).", **info}
        if status in BLOCKING:
            return {"requested": False, "reason": f"MMC already has this as: {info['mmc_status']}.", **info}
        if not checked:
            return {
                "requested": False,
                "reason": "Could not reach Plex to check whether this is already owned. Not requested.",
                **info,
            }
    result = await _mmc("POST", "requests", json={"mediaType": media_type, "mediaId": tmdb_id})
    return {"requested": True, "request_id": result.get("id"), **info}


if __name__ == "__main__":
    mcp.run(transport="http", host=HOST, port=PORT)
