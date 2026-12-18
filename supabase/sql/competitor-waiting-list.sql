-- Competitor Radar waiting list (18 Dec 2026). See docs/competitor-radar.md.
-- Channels that AI discovery approves are no longer tracked straight away. They wait with status 'review'
-- in ca_discovery until the owner or a manager presses Track (or Not a competitor) on the Waiting list tab.
--
-- The edge function competitor-sync (action explore) is unchanged: it still tries to insert the channel into
-- ca_channels with discovered = true and to mark ca_discovery as 'added'. The two triggers below turn that
-- into "wait for review". ca_discovery_decide() sets ca.approve for its own transaction to get past them.

create or replace function public.ca_discovery_gate() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('ca.approve', true), '') = '1' then return new; end if;
  if tg_table_name = 'ca_channels' then
    if coalesce(new.discovered, false) then return null; end if; -- AI-found channel: not tracked until a person approves it
    return new;
  end if;
  if new.status = 'added' and old.status is distinct from 'added' then new.status := 'review'; end if;
  return new;
end $$;

drop trigger if exists ca_channels_review_gate on public.ca_channels;
create trigger ca_channels_review_gate before insert on public.ca_channels for each row execute function public.ca_discovery_gate();
drop trigger if exists ca_discovery_review_gate on public.ca_discovery;
create trigger ca_discovery_review_gate before update on public.ca_discovery for each row execute function public.ca_discovery_gate();

create or replace function public.ca_discovery_list(p_niche text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.role() = 'anon' or (auth.uid() is not null and not public.ca_is_team()) then raise exception 'Team only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.channel_id, 'title', d.title, 'subscribers', d.subscribers, 'best_views', d.best_views,
      'sample', d.sample, 'note', d.verdict->>'note', 'confidence', d.verdict->'confidence', 'found_at', d.found_at, 'checked_at', d.checked_at)
      order by d.best_views desc nulls last)
    from ca_discovery d where d.niche_id = p_niche and d.status = 'review'), '[]'::jsonb);
end $$;

create or replace function public.ca_discovery_decide(p_channel text, p_track boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare nid text;
begin
  if auth.role() = 'anon' or (auth.uid() is not null and not public.ca_is_team()) then raise exception 'Team only'; end if;
  select niche_id into nid from ca_discovery where channel_id = p_channel and status = 'review';
  if nid is null then raise exception 'This channel is not on the waiting list'; end if;
  if p_track then
    perform set_config('ca.approve', '1', true);
    insert into ca_channels (id, niche_id, discovered, active) values (p_channel, nid, true, true)
      on conflict (id) do update set active = true;
    update ca_discovery set status = 'added' where channel_id = p_channel;
    perform set_config('ca.approve', '', true);
    perform public.ca_call('{"action":"sync","limit":3}'::jsonb); -- load its videos now
  else
    update ca_discovery set status = 'rejected' where channel_id = p_channel;
  end if;
  return jsonb_build_object('ok', true, 'tracked', p_track);
end $$;

revoke all on function public.ca_discovery_list(text) from public, anon;
revoke all on function public.ca_discovery_decide(text, boolean) from public, anon;
grant execute on function public.ca_discovery_list(text) to authenticated, service_role;
grant execute on function public.ca_discovery_decide(text, boolean) to authenticated, service_role;
