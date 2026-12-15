-- Applied 2026-12-15 (migration profiles_guard_role).
-- Before this, any signed-in user could change the role on their own profile row (the update policy only
-- checks auth.uid() = id), so a manager could make themselves owner and read Finance.
-- Trigger profiles_guard_role: a signed-in user who is not the owner cannot change a role, and can only
-- insert a profile with the default role 'employee'. The owner and server-side work (service role, SQL
-- editor, the sign-up trigger) are not limited. Name and email changes on your own row still work.

create or replace function public.profiles_guard_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '');
begin
  if caller not in ('anon', 'authenticated') then
    return new;
  end if;
  if (select public.is_owner()) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.role is distinct from 'employee' then
      raise exception 'Only the owner can set a role.' using errcode = '42501';
    end if;
  elsif new.role is distinct from old.role then
    raise exception 'Only the owner can change a role.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.profiles_guard_role() from public, anon, authenticated;

create trigger profiles_guard_role
  before insert or update on public.profiles
  for each row execute function public.profiles_guard_role();

-- 2026-12-15 (migration profiles_read_signed_in_only): the read policy applied to everyone, so team names and emails
-- could be read with the public key and no login. Limited to signed-in users.
alter policy "authenticated users can view profiles" on public.profiles to authenticated;
