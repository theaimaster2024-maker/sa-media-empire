# Competitor Radar

Page: `#/competitors` (owner and managers). Files: `competitors.js`, `competitors.css`.

## Where the data comes from
- Supabase edge function `competitor-sync` (YouTube Data API v3, secret `YOUTUBE_API_KEY`; Gemini keys from `hisab_secrets`).
- Tables: `ca_niches`, `ca_channels`, `ca_videos`, `ca_video_stats` (one view snapshot per video per day; older than 60 days kept on Sundays only), `ca_comment_reports`, `ca_topic_reports`.
- The page reads everything with `rpc('ca_dashboard', {p_niche})` and sends team actions with `rpc('ca_team_action', {body})` (`add`, `remove`, `sync`, `comments`, `topics`).
- The three video tabs (New hits, Old videos rising, All-time outliers) load from `rpc('ca_radar', {p_niche, p})`: one filtered, paged list from the database, 40 at a time. `ca_dashboard` still supplies the header numbers, the channel table, comment insights and the topic report.

## Schedules (pg_cron, Dhaka time)
- 02:00–03:55 every 5 min: refresh 3 channels per run.
- 04:00–05:50 every 10 min: AI comment summaries, 4 videos per run.
- Monday 06:40: weekly AI topic report.
- 06:10 every day: language check for new videos (edge function `competitor-lang`, cron `competitor-lang-nightly`).

## Numbers
- Long videos only: Shorts are not tracked or shown.
- Outlier = video views ÷ the channel's median views (last 30 long videos).
- 7-day gain = today's views − the earliest snapshot within the last 7 days.

## Filters (added 18 Dec 2026)
- Video tabs: upload period (New hits only: 7 / 30 / 90 days / 1 year), channel, title search, video length, channel size (subscribers), language, country, minimum outlier score, minimum views, source (added by us / found by AI) and sort order (outlier, most viewed, views per hour, 7-day gain, newest). All of them are applied in the database by `ca_radar`, so a narrow filter still searches every tracked video.
- Channels tab: channel size, language, country and source narrow the table; it also shows each channel's country and language.
- Filters are remembered in the browser (`localStorage cr_filters`). **Clear filters** resets them.
- Language: `ca_videos.lang` is filled by `competitor-lang` from YouTube's `defaultAudioLanguage` / `defaultLanguage` (1 quota unit per 50 videos); when YouTube has neither, the title's script and common words decide, and `und` means it could not tell. `ca_channels.lang` is the most common language of the channel's long videos; a video with no language of its own uses its channel's.
- Country is the channel's own setting on YouTube; many channels leave it empty ("Country not set").
- AI-found channels (`discovered = true`) are part of Competitor Radar, the same as in Video Feed. Use the source filter to hide them.
- SQL for all of this: `supabase/sql/competitor-radar-filters.sql`.

## Waiting list (added 18 Dec 2026)
- AI discovery no longer adds channels by itself. A channel that passes the Gemini check gets status `review` in `ca_discovery` and shows on the **Waiting list** tab (count badge on the tab).
- **Track** adds it to `ca_channels` (`discovered = true`) and starts a refresh; **Not a competitor** sets `rejected`, so discovery never offers it again. Both go through `rpc('ca_discovery_decide', {p_channel, p_track})`; the list is `rpc('ca_discovery_list', {p_niche})`.
- How it is enforced: the edge function `competitor-sync` is unchanged. Two triggers (`ca_channels_review_gate`, `ca_discovery_review_gate`, function `ca_discovery_gate`) stop its automatic insert and turn its `added` into `review`. `ca_discovery_decide` sets `ca.approve` for its own transaction to pass them.
- Channels added by hand (Add channels, Track this channel on a watch page) are not affected.
- SQL: `supabase/sql/competitor-waiting-list.sql`.
