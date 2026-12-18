# Topic Notebook

Page: `#/notebook` (owner and managers). Files: `notebook.js`, `notebook.css`. SQL: `supabase/sql/topic-notebook.sql`.

## What it is for
Claude does not remember earlier chats. The notebook is the written memory of the weekly topic session, one channel at a time. Every Monday session starts by reading it and ends by writing a new entry, so each week builds on the last.

## What is stored (table `ca_notebook`)
- `kind = 'brief'`: one per channel. Standing facts (target viewer, upload rhythm, baseline numbers) and the rules we follow.
- `kind = 'week'`: one per weekly session. `summary`, `discussed`, `decisions`, `picks`, `learnings`, `open_questions`.
- `kind = 'note'`: a short note a team member adds from the page (**Add a note**). Only notes can be deleted from the page.
- `picks` is a list of `{title, day, why, measure, result}`. `result` stays empty until the next session, when the video's numbers are written in.

## How Claude uses it (Supabase connector)
Claude does all the reading and writing; the team does not have to maintain anything.
- Read before a session: `select public.ca_notebook_read('<channel id>')`. This is the compact view and stays small as weeks pile up: the brief with its running list of lessons, the newest two weeks in full, every older week as its `digest` plus picks and results, and team notes from the last 45 days. (`ca_notebook_list` is the full history the page shows; do not read it in a session.)
- Write a new week: `select public.ca_notebook_save('{"channel_id":"UC…","kind":"week","title":…,"summary":…,"picks":[…]}'::jsonb)`.
- Fill in results on last week's entry: `ca_notebook_save` with `id` and the full `picks` list (each pick with its `result`).
- Update the brief: `ca_notebook_save` with `kind: 'brief'` (one per channel; it replaces the old one).

## Weekly rhythm (G-Fitness)
Monday: read the notebook, check last week's videos in YouTube Studio, write their results, read Competitor Radar, choose the week's three videos, write the new entry. Uploads: Tuesday, Thursday, Saturday.

## Writing rules (keeps reading cheap)
- Every week entry gets a `digest`: two or three short lines with the numbers that matter. After two weeks only the digest and the pick results are read back.
- Lessons that should outlive the week go into the brief's `learnings` ("What we know so far"): at most about 15 lines, merged and rewritten, never just appended. Update with `ca_notebook_save({"id": <brief id>, "learnings": [...]})`.
- Per week: up to 3 picks, 5 decisions, 5 learnings, 8 discussed lines, 5 open questions. One fact per line, numbers over adjectives.
- A pick's `result` is one line: views, CTR, average view duration, US share, then a verdict (worked / mixed / did not work).
