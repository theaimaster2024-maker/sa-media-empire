// Competitor Radar: language of each tracked long video, for the Language filter.
// Reads snippet.defaultAudioLanguage / defaultLanguage from the YouTube Data API (1 quota unit per 50 videos);
// when YouTube has neither, the title's script and common words decide. 'und' = could not tell.
// Called by pg_cron through public.ca_lang_call() after the nightly sync. POST {admin_token, limit}.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const KEY = Deno.env.get('YOUTUBE_API_KEY') || '';
const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

const SCRIPTS: [RegExp, string][] = [
  [/[\u0400-\u04FF]/, 'ru'], [/[\u0600-\u06FF]/, 'ar'], [/[\u0900-\u097F]/, 'hi'], [/[\u0980-\u09FF]/, 'bn'], [/[\u0E00-\u0E7F]/, 'th'],
  [/[\uAC00-\uD7AF]/, 'ko'], [/[\u3040-\u30FF]/, 'ja'], [/[\u4E00-\u9FFF]/, 'zh'],
];
const WORDS: Record<string, string[]> = {
  en: ['workout', 'exercise', 'exercises', 'the', 'for', 'at', 'home', 'your', 'with', 'and', 'lose', 'fat', 'belly', 'standing', 'minute', 'minutes', 'day', 'days', 'women', 'men', 'how', 'this', 'no', 'in', 'to', 'of', 'weight', 'beginners', 'full', 'body', 'best', 'every'],
  es: ['ejercicios', 'ejercicio', 'para', 'en', 'casa', 'con', 'sin', 'los', 'las', 'el', 'la', 'abdomen', 'minutos', 'rutina', 'grasa', 'piernas', 'glúteos', 'gluteos', 'días', 'dias', 'mujeres', 'bajar', 'peso', 'quemar', 'cuerpo', 'cintura', 'y', 'del', 'tu'],
  pt: ['exercícios', 'exercicios', 'treino', 'para', 'em', 'casa', 'com', 'sem', 'os', 'as', 'barriga', 'minutos', 'gordura', 'pernas', 'dias', 'mulheres', 'perder', 'peso', 'emagrecer', 'corpo', 'cintura', 'você', 'seu', 'não'],
  de: ['übungen', 'training', 'für', 'ohne', 'mit', 'und', 'bauch', 'minuten', 'zuhause', 'zu', 'hause', 'tage', 'frauen', 'abnehmen', 'der', 'die', 'das', 'beine', 'ganzkörper'],
  fr: ['exercices', 'pour', 'sans', 'avec', 'et', 'ventre', 'maison', 'minutes', 'jours', 'femmes', 'perdre', 'poids', 'les', 'des', 'du', 'cuisses', 'corps', 'entraînement'],
  it: ['esercizi', 'per', 'senza', 'con', 'pancia', 'casa', 'minuti', 'giorni', 'donne', 'dimagrire', 'allenamento', 'gambe', 'il', 'di', 'corpo'],
  id: ['latihan', 'olahraga', 'untuk', 'tanpa', 'dengan', 'perut', 'menit', 'rumah', 'hari', 'wanita', 'lemak', 'dan', 'di', 'yang', 'mengecilkan'],
  tr: ['egzersiz', 'egzersizleri', 'için', 'karın', 'dakika', 'evde', 'gün', 'kadınlar', 'yağ', 'ile', 've', 'göbek', 'hareketleri'],
  vi: ['bài', 'tập', 'giảm', 'mỡ', 'bụng', 'phút', 'tại', 'nhà', 'ngày', 'cho', 'và', 'không', 'eo'],
  pl: ['ćwiczenia', 'trening', 'na', 'bez', 'brzuch', 'minut', 'dni', 'dla', 'kobiet', 'domu', 'w', 'i'],
};
function fromTitle(title: string) {
  for (const [re, code] of SCRIPTS) if (re.test(title)) return code;
  const words = title.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  if (!words.length) return 'und';
  let best = 'und', top = 0, second = 0;
  for (const [code, list] of Object.entries(WORDS)) {
    const set = new Set(list); const n = words.filter((w) => set.has(w)).length;
    if (n > top) { second = top; top = n; best = code; } else if (n > second) second = n;
  }
  return top >= 2 && top > second ? best : 'und';
}
const norm = (s?: string) => { const c = String(s || '').toLowerCase().split(/[-_]/)[0]; return /^[a-z]{2,3}$/.test(c) && c !== 'zxx' && c !== 'und' ? (c === 'iw' ? 'he' : c === 'fil' ? 'tl' : c) : ''; };

Deno.serve(async (req) => {
  const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  if (!KEY) return reply({ error: 'YOUTUBE_API_KEY is not set in Supabase secrets' }, 503);
  try {
    const body = await req.json().catch(() => ({}));
    const { data: adm } = await db.from('ca_admin').select('token').eq('id', 1).maybeSingle();
    if (!adm?.token || adm.token !== body.admin_token) return reply({ error: 'Team only' }, 403);
    const deadline = Date.now() + 100_000;
    const limit = Math.min(Math.max(Number(body.limit) || 1000, 50), 3000);
    const todo: { id: string; title: string | null }[] = [];
    for (let from = 0; from < limit; from += 1000) { // PostgREST returns at most 1000 rows per request
      const { data, error } = await db.from('ca_videos').select('id,title').is('lang', null).eq('is_short', false).order('published_at', { ascending: false }).range(from, Math.min(from + 999, limit - 1));
      if (error) throw error;
      todo.push(...(data || []));
      if ((data || []).length < 1000) break;
    }
    const rows: { id: string; lang: string }[] = [], counts: Record<string, number> = {};
    let fromApi = 0;
    for (const part of chunk(todo, 50)) {
      if (Date.now() > deadline) break;
      const q = new URLSearchParams({ key: KEY, part: 'snippet', id: part.map((v) => v.id).join(','), maxResults: '50' });
      const r = await fetch('https://www.googleapis.com/youtube/v3/videos?' + q, { signal: AbortSignal.timeout(15000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { if (rows.length) break; throw new Error(j?.error?.message || `YouTube ${r.status}`); }
      const got: Record<string, any> = Object.fromEntries((j.items || []).map((v: any) => [v.id, v.snippet || {}]));
      for (const v of part) {
        const s = got[v.id];
        const api = s ? norm(s.defaultAudioLanguage) || norm(s.defaultLanguage) : '';
        if (api) fromApi++;
        const lang = api || fromTitle(s?.title || v.title || '');
        rows.push({ id: v.id, lang }); counts[lang] = (counts[lang] || 0) + 1;
      }
    }
    for (const part of chunk(rows, 1000)) { const { error } = await db.rpc('ca_set_langs', { rows: part }); if (error) throw error; }
    if (rows.length) { const { error } = await db.rpc('ca_refresh_langs'); if (error) throw error; }
    const { count } = await db.from('ca_videos').select('id', { count: 'exact', head: true }).is('lang', null).eq('is_short', false);
    return reply({ checked: rows.length, from_youtube: fromApi, from_title: rows.length - fromApi, langs: counts, remaining: count ?? null });
  } catch (e) {
    console.error(e);
    return reply({ error: (e as Error).message || 'Something went wrong' }, 500);
  }
});
