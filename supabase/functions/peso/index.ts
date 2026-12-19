// PulseFlow · recibe el peso desde el Atajo de iPhone (Salud → Renpho) u otra automatización.
// POST {"token":"…","kg":104.2,"ts":"2026-12-20T07:42:00Z"}  o  GET ?token=…&kg=104.2
// El token personal está en la app (Cuerpo → Balanza). Sin JWT: desactivá "Verify JWT" en esta función.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const url = new URL(req.url);
  let p: Record<string, unknown> = Object.fromEntries(url.searchParams);
  if (req.method === 'POST') { try { p = { ...p, ...(await req.json()) }; } catch { /* sin cuerpo */ } }
  const token = String(p.token || '');
  const kg = Number(String(p.kg ?? '').replace(',', '.'));
  if (!/^[a-f0-9]{32}$/.test(token)) return json({ error: 'token inválido' }, 401);
  if (!(kg > 20 && kg < 400)) return json({ error: 'kg fuera de rango' }, 400);
  const ts = p.ts && !isNaN(Date.parse(String(p.ts))) ? new Date(String(p.ts)).toISOString() : new Date().toISOString();

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: prof } = await admin.from('profiles').select('user_id').eq('renpho_token', token).maybeSingle();
  if (!prof) return json({ error: 'token inválido' }, 401);
  // Mismo peso en los últimos 10 minutos: es un reenvío, no se duplica.
  const hace = new Date(Date.parse(ts) - 600_000).toISOString();
  const { data: dup } = await admin.from('weights').select('id').eq('user_id', prof.user_id).eq('kg', kg).gte('ts', hace).lte('ts', ts).limit(1);
  if (dup?.length) return json({ ok: true, duplicado: true });
  const { error } = await admin.from('weights').insert({ user_id: prof.user_id, kg, ts, fuente: 'renpho' });
  if (error) return json({ error: error.message }, 500);
  return json({ ok: true, kg, ts });
});
