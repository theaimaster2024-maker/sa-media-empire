# Video Feed

Page: `#/feed` (owner and managers). Files: `feed.js`, `feed.css`. `fdCard()` in feed.js is the shared YouTube-style card, also used by Competitor Radar.

- One tab per niche (`ca_niches`). A tab only shows long videos (Shorts are never tracked) from that niche's active channels in `ca_channels`.
- **New tab** creates a niche (`ca_team_action {action:'add_niche', name}`); **Add channels** adds channels to the open tab and starts a refresh.
- Feed: `rpc('ca_feed', {p_niche, p_sort, p_q, p_channel, p_offset, p_limit})`, 24 at a time with infinite scroll. Sorts: for_you (outlier fading with age, light daily shuffle), latest, popular, outliers, rising (7-day gain).
- Watch page `#/feed/watch=<videoId>`: embedded YouTube player (youtube-nocookie), `rpc('ca_video')` for analytics (VPH, outlier vs channel median, views per day / month, 7-day gain, engagement, rank in channel, daily views chart from `ca_video_stats`) and the AI comment summary, plus "Up next" from the same tab.
- VPH uses the last 24 hours when a daily snapshot exists, otherwise the lifetime average.
