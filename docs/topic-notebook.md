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
- Read before a session: `select public.ca_notebook_list('<channel id>')`.
- Write a new week: `select public.ca_notebook_save('{"channel_id":"UC…","kind":"week","title":…,"summary":…,"picks":[…]}'::jsonb)`.
- Fill in results on last week's entry: `ca_notebook_save` with `id` and the full `picks` list (each pick with its `result`).
- Update the brief: `ca_notebook_save` with `kind: 'brief'` (one per channel; it replaces the old one).

## Weekly rhythm (G-Fitness)
Monday: read the notebook, check last week's videos in YouTube Studio, write their results, read Competitor Radar, choose the week's three videos, write the new entry. Uploads: Tuesday, Thursday, Saturday.
