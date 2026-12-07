# Video Feed

Page: `#/feed` (owner and managers). Files: `feed.js`, `feed.css`. `fdCard()` in feed.js is the shared YouTube-style card, also used by Competitor Radar.

- One tab per niche (`ca_niches`). A tab only shows long videos (Shorts are never tracked) from that niche's active channels in `ca_channels`.
- **New tab** creates a niche (`ca_team_action {action:'add_niche', name}`); **Add channels** adds channels to the open tab and starts a refresh.
- Feed: `rpc('ca_feed', {p_niche, p_sort, p_q, p_channel, p_offset, p_limit})`, 24 at a time with infinite scroll. Sorts: for_you (outlier fading with age, light daily shuffle), latest, popular, outliers, rising (7-day gain).
- Watch page `#/feed/watch=<videoId>`: embedded YouTube player (youtube-nocookie), `rpc('ca_video')` for analytics (VPH, outlier vs channel median, views per day / month, 7-day gain, engagement, rank in channel, daily views chart from `ca_video_stats`) and the AI comment summary, plus "Up next" from the same tab.
- VPH uses the last 24 hours when a daily snapshot exists, otherwise the lifetime average.

## Channel pages and auto-discovery
- Click a channel's avatar or name (cards, watch page, Up next) to open `#/feed/channel=<id>`: header stats from `rpc ca_channel`, then its long videos via `ca_feed` with `p_channel`.
- Auto-discovery (`competitor-sync` action `explore`, cron `competitor-explore-daily` 00:00–01:50 UTC): each niche's search phrases (`ca_niches.queries`, 6 a day) find long videos from the last 180 days; channels with a 5K+ view video go to `ca_discovery`; Gemini checks each channel's latest thumbnails against the niche `rule` (`female_3d` / `male_3d`) and adds matches to `ca_channels` with `discovered = true` (newest 100 long videos). "New find" badge and the **New finds** sort show them.
- There is no channel cap; the limits are the free YouTube quota (10K units/day) and the 500 MB database.

## All YouTube (live, unlimited)
- Chip **All YouTube** and every watch page's **Up next** come from the edge function `yt-live`. It reads YouTube's own web endpoints (youtubei/v1 — the same approach as the FreeTube app), so it uses **no API quota**. It is unofficial and can break if YouTube changes its pages; the tracked feed keeps working either way (Up next falls back to tracked videos).
- Topic filter: long videos only (> 3 min), title keywords, then a channel verdict: tracked channel of this tab → yes; other tab → no; else Gemini looks at one thumbnail per new channel (batched) and caches the verdict in `ca_yt_verdicts`. New channels that fit (5K+ views) are queued in `ca_discovery`, so the nightly explorer starts tracking them.
- Untracked videos open a live watch page (views, VPH/day/month averages, like rate) with a **Track this channel** button.
