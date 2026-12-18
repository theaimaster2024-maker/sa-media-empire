# Trending Niches

Two feeds in the app (Long videos, Shorts) with the best videos from **new faceless channels**: started in the last 12 months (or restarted: an old account whose first video is recent), English, doing well with a US audience. Clicking a video opens the player with a "Go to channel" button.

## How videos are found (edge function `niche-radar`)
- **discover**: 3 runs a day (02:05, 02:25, 02:45 UTC). Each run searches YouTube with the next 4 of ~54 faceless-style phrases (US region, English, last 14 days, most viewed; rotating short / 4–20 min / 20+ min) and once a day reads the US trending charts. New channels with ≥200K views (or a found video ≥100K) wait for the AI check.
- **check**: every 5 min, 03:00–04:55 UTC, 8 channels at once. Gemini looks at the latest thumbnails and titles: faceless? English? niche, category, style. Faceless + English channels are tracked.
- **sync**: 05:00–05:55 UTC. Stats and the latest 30 uploads of each tracked channel, one snapshot a day (for views-per-hour).
- YouTube quota: about 1,300 units for searches, plus about 3 units per tracked channel each day. Uses the YOUTUBE_API_KEY that Competitor Radar also uses.

## Ranking (rpc `tn_feed`)
score = views per hour (last 24 h when a snapshot exists) × √(how many times the video beats its channel's typical video, capped at 25) × freshness fade. A channel's 2nd video is divided by 2.5, its 3rd and later by n², so the feed stays varied. Shorts: last 21 days, 20K+ views. Long: last 45 days, over 60 s, 5K+ views.

## Tables
`tn_channels` (status candidate / tracked / not_faceless / too_old / small / error), `tn_videos`, `tn_video_days`, `tn_channel_days`, `tn_state` (run log). All behind RLS; the app reads through `tn_feed` (team only). Cron calls go through `tn_call()`.
