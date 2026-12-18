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
- Long tabs: long videos only. Shorts tabs: Shorts only (see "Shorts tabs" below).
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

## Shorts tabs (added 18 Dec 2026)
- A tab (`ca_niches` row) now has a **format**: `long` (default; the workout tabs, long videos only, as before) or `short` (Shorts only). `ca_niches.brief` tells the AI what the tab is about.
- First Shorts tab: **Animal Facts Shorts** (id `3d-animated-shorts`, rule `animal`; renamed from 3D Animal Shorts on 18 Dec) for PeppyWild's new 3D-animation Shorts (Blender) about animals: weird animal facts, "what if you built an animal", survival, anatomy, evolution, dinosaurs, sea creatures, insects and myth creatures, like Jufox3D, HisClips, Genzo and StickMania. Zack D. Films and ZipStories stay in as the big mixed-topic benchmarks.
- Sync: a Shorts tab reads each channel's Shorts playlist (`UUSH…`, first run up to 300 Shorts) and saves them with `is_short = true`; long tabs still read `UULF…`. Outlier = views ÷ the median of the channel's last 50 Shorts (`median_short`).
- Every list, number and channel table follows the tab's format (`ca_niche_short()` in `ca_radar`, `ca_feed`, `ca_dashboard`, `ca_channel`, `ca_video`, `ca_niche_list`). In a Shorts tab the length filter is in seconds, video cards are tall 9:16 (YouTube's vertical `oar2.jpg` thumbnail, falling back to the normal one) in a denser grid, Up next lists the tab's own Shorts, and the watch page shows a vertical player. Video Feed hides "All YouTube" in Shorts tabs (it only finds long videos).
- AI discovery for a Shorts tab searches Shorts only (`videoDuration=short`, last 90 days, best Short ≥ 50K views) and Gemini checks the channel's latest Shorts thumbnails: rule `animal` takes any animal-facts channel, 3D, 2D or real footage (kids' cartoons without facts are rejected) and stores its style in `ca_channels.style` (3d / 2d / real / mixed); rule `animal_3d` (3D only) is still available; rule `explainer_3d` (any 3D explainer) is also available. Found channels still wait on the **Waiting list** for a person's Track.
- Comment summaries now cover Shorts tabs too (Shorts with 30+ comments), alternating with long videos. The Monday topic report now runs for **every** tab (before, only Female 3D Workout got one); each report uses its tab's format and brief.
- New tab dialog in Video Feed asks for the format. Team action `add_niche` takes `format` and `brief`.
- Team-only edge actions for choosing competitors by hand: `stats` (size and latest 15 Shorts of up to 100 channel ids) and `classify` (Gemini thumbnail check, `short: true` for Shorts).
- SQL: `supabase/sql/competitor-shorts-radar.sql`. Edge functions: `supabase/functions/competitor-sync` (now in the repo) and `competitor-lang` (languages for Shorts too).

### Style and the Shorts player (18 Dec)
- `ca_channels.style` says how a channel makes its videos. Shorts tabs show a **Style** filter (also passed to `ca_radar` as `style`) and a 3D / 2D / Real pill in the Channels table. PeppyWild makes 3D, so 3D channels come first, but every animal-facts channel is a competitor.
- Clicking a Short card in a radar list or a Shorts feed tab opens the **Shorts player** (`fdReelOpen` in feed.js): one tall video, scroll / swipe / ↑ ↓ moves through the list in its order (ranking #1 down), more pages load as you go, Up next shows the following ranked Shorts, *Full analytics* opens the normal watch page. Pages register their list with `fdReelSource(selector, { list, more })`.
