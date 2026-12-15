# Library (`#/library`)

Shared assets for the whole team. The first tab is **Assets**.

- **Assets → Main 3D Character**: the Channel A male 3D mannequin. 116 approved exercise clips from the Drive folder "Channel A - Male 3D Workout Library / All Exercise", grouped by category (Abs & Core, Cardio, Chest, Biceps, Triceps, Shoulders & Back, Legs, Hips & Glutes, Mobility).
- Each clip shows Google Drive's thumbnail. Click it to play the Drive preview, open it in Drive, download it, or copy the link.
- Filter by category or search by name.
- Owner and manager can add, edit and delete clips and collections. Everyone else can browse.
- Drive files must be shared as "Anyone with the link: Viewer" so the preview plays.

| Piece | Location |
| --- | --- |
| Tables | `public.library_collections`, `public.library_assets` (`supabase/sql/library-assets.sql`) |
| Seed for the main character clips | kept outside this repository (the rows are in the database) |
| UI | `library.js`, styles at the end of `app.css` |
