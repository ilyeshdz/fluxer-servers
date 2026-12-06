#!/usr/bin/env python3
"""Fetch public Fluxer metadata for the static directory during its build."""

import json
import os
import subprocess
import sys
import tomllib
from pathlib import Path
from urllib.parse import quote, unquote, urlencode, urlsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
LISTINGS = ROOT / "content/servers"
OUTPUT = ROOT / "static/servers.json"
CATEGORIES = {
    0: "Gaming", 1: "Music", 2: "Entertainment", 3: "Education",
    4: "Science & Technology", 5: "Content Creator", 6: "Anime & Manga",
    7: "Movies & TV", 8: "Other",
}


def get_json(url):
    headers = {"Accept": "application/json", "User-Agent": "FluxerServersDirectory/1.0"}
    if os.getenv("FLUXER_BOT_TOKEN"):
        headers["Authorization"] = f"Bot {os.environ['FLUXER_BOT_TOKEN']}"
    request = Request(url, headers=headers)
    with urlopen(request, timeout=20) as response:
        return json.load(response)


def discover(origin):
    data = get_json(f"{origin}/.well-known/fluxer")
    endpoints = data.get("endpoints", {})
    api = endpoints.get("api_public", "").rstrip("/")
    media = endpoints.get("media", "").rstrip("/")
    if not api.startswith("https://"):
        raise ValueError(f"{origin} did not publish an HTTPS public API endpoint")
    return api, media


def input_for(path):
    text = path.read_text(encoding="utf-8")
    if not text.startswith("+++\n") or "+++" not in text[4:]:
        raise ValueError("expected TOML front matter between +++ lines")
    entry = tomllib.loads(text.split("+++", 2)[1])
    extra = entry.get("extra", {})
    allowed = {"invite_url", "guild_id", "short_description", "website", "official", "badges", "category", "language", "topics"}
    if set(entry) != {"extra"} or not isinstance(extra, dict) or set(extra) - allowed:
        raise ValueError("[extra] contains an unsupported field")
    invite = extra.get("invite_url")
    guild_id = extra.get("guild_id")
    if "official" in extra and not isinstance(extra["official"], bool):
        raise ValueError("official must be true or false")
    if "badges" in extra and not isinstance(extra["badges"], bool):
        raise ValueError("badges must be true or false")
    for field in ("short_description", "category", "language"):
        if field in extra and (not isinstance(extra[field], str) or not extra[field].strip()):
            raise ValueError(f"{field} must be a non-empty string")
    if "topics" in extra and (not isinstance(extra["topics"], list) or not all(isinstance(item, str) and item.strip() for item in extra["topics"])):
        raise ValueError("topics must be a list of non-empty strings")
    for field in ("website",):
        if field in extra:
            value = extra[field]
            url = urlsplit(value) if isinstance(value, str) else None
            if not url or url.scheme != "https" or not url.netloc:
                raise ValueError(f"{field} must be an HTTPS URL")
    if bool(invite) == bool(guild_id):
        raise ValueError("provide exactly one of [extra].invite_url or [extra].guild_id")
    if invite:
        parsed = urlsplit(invite)
        if parsed.scheme != "https" or parsed.hostname not in {"fluxer.gg", "www.fluxer.gg", "fluxer.com", "www.fluxer.com"}:
            raise ValueError("invite_url must use fluxer.gg or fluxer.com over HTTPS")
        origin = "https://fluxer.com"
        code = unquote(parsed.path.rstrip("/").split("/")[-1])
        if not code:
            raise ValueError("invite_url must include an invite code")
        return origin, invite, None, code, extra
    guild_id = str(guild_id)
    if not guild_id.isdecimal():
        raise ValueError("guild_id must contain only digits")
    return "https://fluxer.com", None, guild_id, None, extra


def fetch_listing(path, old, discovery_cache):
    origin, invite_url, guild_id, code, extra = input_for(path)
    api, media = discover(origin)
    invite = get_json(f"{api}/v1/invites/{quote(code, safe='')}") if code else None
    guild = (invite or {}).get("guild", {})
    guild_id = str(guild.get("id") or guild_id or "")
    if not guild_id:
        raise ValueError("invite response did not contain a guild")

    details = guild
    if guild_id not in discovery_cache:
        if not os.getenv("FLUXER_BOT_TOKEN"):
            discovery_cache[guild_id] = {}
        else:
            try:
                query = urlencode({"query": guild_id, "limit": 48})
                results = get_json(f"{api}/v1/discovery/guilds?{query}")
                discovery_cache[guild_id] = next(
                    (item for item in results.get("guilds", []) if str(item.get("id")) == guild_id), {}
                )
            except Exception as error:
                print(f"Discovery details unavailable for {guild_id}: {error}", file=sys.stderr)
                discovery_cache[guild_id] = {}
    details = {**guild, **discovery_cache[guild_id]}
    if not invite and not details.get("name"):
        raise ValueError("guild_id could not be resolved; it must be listed in Fluxer Discovery and FLUXER_BOT_TOKEN must be available")

    icon = details.get("icon") or guild.get("icon")
    banner = details.get("banner") or guild.get("banner") or guild.get("splash")
    banner_route = "banners" if details.get("banner") or guild.get("banner") else "splashes"
    member_count = (invite or {}).get("member_count")
    approximate = False
    if not isinstance(member_count, int):
        member_count = details.get("member_count")
        approximate = member_count is not None
    previous = old.get("servers", {}).get(path.stem, {})
    relative_path = path.relative_to(ROOT).as_posix()
    created_at = git_listing_date(relative_path, added=True)
    updated_at = git_listing_date(relative_path)
    features = details.get("features", [])
    topics = list(dict.fromkeys([*details.get("custom_tags", []), *extra.get("topics", [])]))
    return {
        "slug": path.stem,
        "created_at": created_at,
        "updated_at": updated_at,
        "id": guild_id,
        "name": details.get("name") or previous.get("name") or path.stem.replace("-", " ").title(),
        "description": extra.get("short_description") or details.get("description") or previous.get("description") or "",
        "invite_url": invite_url or previous.get("invite_url"),
        "icon": f"{media}/icons/{guild_id}/{icon}.webp?size=256" if media and icon else None,
        "banner": f"{media}/{banner_route}/{guild_id}/{banner}.webp?size=1024" if media and banner else None,
        "member_count": member_count if isinstance(member_count, int) else previous.get("member_count"),
        "approximate": approximate if isinstance(member_count, int) else previous.get("approximate", False),
        "online_count": (invite or {}).get("presence_count", details.get("online_count")),
        "category": extra.get("category") or CATEGORIES.get(details.get("category_type")),
        "language": extra.get("language") or details.get("primary_language"),
        "topics": topics,
        "features": features,
        "official": extra.get("official", False),
        "badges": extra.get("badges", True),
        "verified": "DISCOVERABLE" in features,
        "website": extra.get("website"),
        "invite_expires_at": (invite or {}).get("expires_at"),
    }


def git_listing_date(path, added=False):
    """Return the commit date when this listing was added or last edited."""
    args = ["git", "log", "--format=%cI", "-1"]
    if added:
        args.extend(["--follow", "--diff-filter=A"])
    args.extend(["--", path])
    try:
        result = subprocess.run(args, cwd=ROOT, check=True, capture_output=True, text=True)
    except (OSError, subprocess.CalledProcessError):
        return None
    return result.stdout.strip() or None


def main():
    try:
        old = json.loads(OUTPUT.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        old = {}
    listings = sorted(path for path in LISTINGS.glob("*.md") if path.name != "_index.md")
    servers, discovery_cache, seen = {}, {}, set()
    for path in listings:
        try:
            server = fetch_listing(path, old, discovery_cache)
            key = server["id"]
            if key in seen:
                raise ValueError("invite or guild ID is already listed")
            seen.add(key)
            servers[path.stem] = server
            print(f"Updated {path.stem}: {server['name']}")
        except Exception as error:
            print(f"{path.relative_to(ROOT)}: {error}", file=sys.stderr)
            previous = old.get("servers", {}).get(path.stem)
            if previous:
                servers[path.stem] = previous
    OUTPUT.write_text(json.dumps({"servers": servers}, indent=2) + "\n", encoding="utf-8")
    if len(servers) != len(listings):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
