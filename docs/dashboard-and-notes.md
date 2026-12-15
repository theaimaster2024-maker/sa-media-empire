# Dashboard and workspace navigation

Home is now the single Dashboard. The previous expense-only Dashboard page and
loader have been removed; old dashboard routes resolve to Home. Sidebar order:
Dashboard, Editors, Video Upload, Scriptbook, Notes, Finance, Team Members.
Existing role visibility remains, except Notes now supports owners and managers.
Editors still see Editors and shared Scriptbook boards only.

Dashboard CSS is isolated in dashboard.css. Live project data drives active counts,
review queue, overdue deadlines, pipeline and team workload. Completed means
is_completed, not merely Done. Finance snapshot is owner-only and uses received
income/paid expenses from Finance, with legacy Expense Tracker records preserved as a Finance archive.
Dates use Asia/Dhaka. No sample records are inserted into the database.

Notes uses the existing first private_notes record as the shared staff workspace.
Existing content is preserved; the former shared_notes data remains stored and
unchanged, but its separate navigation entry is removed. RLS allows owner/manager
read and update, staff-owned inserts, and owner-only deletion. Editors have no
access. Saves compare updated_at to reject stale overwrites and retain pending text.

Validation: JS syntax; DOM tests for navigation, completion counts, empty states and
manager finance isolation; rolled-back RLS tests for manager read/update and editor
denial. Existing security advisor findings are unchanged.

## Names stay out of the code (15 Dec 2026)

- No channel name is written in this repository. Notes and SQL records use "Channel A", "Channel B" and so on.
- The finance page's own-channel profile (its key and display name) is read after login from `app_settings`, key
  `hisab_own_profile` (owner only). If that row is missing, the key is taken from the rows already loaded.
- The source of the `hisab-ai` server function is not kept here; it lives in Supabase with the deployed function.
