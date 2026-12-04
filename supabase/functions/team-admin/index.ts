// Owner-only team management for the dashboard: add a manager, or set a new password for one.
// The owner types the password in the app; it goes straight to Supabase Auth and is never stored here.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };

Deno.serve(async req => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') || '';
  const { data: auth } = await db.auth.getUser(token);
  if (!auth?.user) return reply({ error: 'Please sign in again' }, 401);
  const { data: me } = await db.from('profiles').select('role').eq('id', auth.user.id).maybeSingle();
  if (me?.role !== 'owner') return reply({ error: 'Only the owner can manage the team' }, 403);

  const body = await req.json().catch(() => ({}));
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 8 || password.length > 72) return reply({ error: 'The password needs 8 to 72 characters' }, 400);

  if (body.action === 'set_password') {
    const id = typeof body.user_id === 'string' ? body.user_id : '';
    const { data: target } = await db.from('profiles').select('role,name').eq('id', id).maybeSingle();
    if (!target) return reply({ error: 'Team member not found' }, 404);
    if (target.role === 'owner') return reply({ error: 'Change the owner password from the sign-in screen instead' }, 400);
    const { error } = await db.auth.admin.updateUserById(id, { password });
    if (error) return reply({ error: error.message }, 400);
    return reply({ ok: true, name: target.name });
  }

  if (body.action === 'create_manager') {
    const email = String(body.email || '').trim().toLowerCase();
    const name = String(body.name || '').trim().slice(0, 80);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: 'Enter a valid email address' }, 400);
    if (!name) return reply({ error: 'Enter a name' }, 400);
    const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } });
    if (error) return reply({ error: error.message }, 400);
    await db.from('profiles').update({ name, role: 'manager' }).eq('id', data.user.id);
    return reply({ ok: true, id: data.user.id });
  }

  return reply({ error: 'Unknown action' }, 400);
});
