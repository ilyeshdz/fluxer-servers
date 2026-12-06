# Contributing a server

Add one Markdown file under `content/servers/` and open a pull request. The filename becomes the listing URL, so use a short lowercase slug. The build looks up the invite, refreshes the name, logo, banner, counts, and other public fields, then Zola renders the page.

## Required input

Provide exactly one of these values:

- `invite_url` (recommended): lets the build retrieve public invite metadata and gives visitors a direct Join link.
- `guild_id`: works only if the community is publicly listed in Fluxer Discovery and the repository has a `FLUXER_BOT_TOKEN` secret. A server ID alone cannot retrieve private server details or provide an invite link.

```toml
+++
[extra]
invite_url = "https://fluxer.gg/example"
short_description = "A short summary shown on the directory card."
category = "Technology"
language = "English"
topics = ["Development", "Open source"]
website = "https://example.org"
+++
```

Only `invite_url` is required. `short_description`, `category`, `language`, `topics`, and `website` are optional. Maintainers can set `official = true` for Fluxer-owned communities after verifying their status. The small `Verified` badge is generated when Fluxer reports a community as discoverable. Set `badges = false` to hide all badges on a listing.

Text after the closing `+++` is the long description. Write it in Markdown; Zola renders it on the community's individual page:

```markdown
## About this community

Describe what people can do there and who it is for.

- Mention the main activities
- Keep claims factual and current
```

Do not include private information. Maintainers may update or remove listings that are inactive, misleading, or unsafe. The build checks that invite URLs resolve to a community and rejects duplicate communities.

## Using a guild ID

```toml
+++
[extra]
guild_id = "1489002177550843904"
+++
```

A guild ID is useful when there is no invite link to submit, but only Discovery-listed communities can be found this way. For most submissions, use an invite URL.
