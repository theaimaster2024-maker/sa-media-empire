-- Applied 2026-12-04 (migrations upload_channel_members_and_assets, channel_assets_storage_safe_path,
-- upload_channels_owner_creates_deletes).
-- upload_channel_members(channel_id, user_id): which staff member works on which upload channel.
-- can_see_upload_channel(cid): owner -> every channel; staff -> only assigned channels.
-- Restrictive policies on upload_channels, upload_videos and upload_video_comments add that limit on top of
-- the team policies. Only the owner can delete a channel; new channels need an assignment (owner adds them).
-- channel_assets + private bucket "channel-assets" (<channel id>/<file>, 50 MB per file): logos, banners,
-- character images and other files per channel, visible to the owner and that channel's staff.
-- Starting assignments: Sadik -> RenderFit, HomeFit; Konik -> DailyRep, Neat Workouts.

-- 2026-12-04 (migration upload_videos_owner_approves): trigger upload_videos_guard_approval.
-- Managers: insert only as 'draft'; status changes allowed only not_approved->draft, ready->uploaded, uploaded->ready.
-- Only the owner approves (draft->ready) or rejects (->not_approved). Server-side jobs (no auth user) are not limited.

-- 2026-12-04 (migration channel_assets_members_can_delete): anyone who can see a channel can delete its assets
-- (policies channel_assets_remove_members and channel_assets_obj_remove_members).
