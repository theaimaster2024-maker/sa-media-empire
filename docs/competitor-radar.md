# Competitor Radar

Page: `#/competitors` (owner and managers). Files: `competitors.js`, `competitors.css`.

## Where the data comes from
- Supabase edge function `competitor-sync` (YouTube Data API v3, secret `YOUTUBE_API_KEY`; Gemini keys from `hisab_secrets`).
- Tables: `ca_niches`, `ca_channels`, `ca_videos`, `ca_video_stats` (one view snapshot per video per day; older than 60 days kept on Sundays only), `ca_comment_reports`, `ca_topic_reports`.
- The page reads everything with `rpc('ca_dashboard', {p_niche})` and sends team actions with `rpc('ca_team_action', {body})` (`add`, `remove`, `sync`, `comments`, `topics`).

## Schedules (pg_cron, Dhaka time)
- 02:00–03:55 every 5 min: refresh 3 channels per run.
- 04:00–05:50 every 10 min: AI comment summaries, 4 videos per run.
- Monday 06:40: weekly AI topic report.

## Numbers
- Long videos only: Shorts are not tracked or shown.
- Outlier = video views ÷ the channel's median views (last 30 long videos).
- 7-day gain = today's views − the earliest snapshot within the last 7 days.
