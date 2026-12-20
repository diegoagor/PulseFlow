// PulseFlow · analiza una foto con Claude: un plato (ingredientes, gramos y macros) o una hoja de InBody.
// Secretos (Edge Functions → Secrets): ANTHROPIC_API_KEY (obligatorio), CLAUDE_MODEL y AI_DAILY_LIMIT (opcionales).
// La key de Anthropic vive solo acá: nunca llega al navegador.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const num = { type: 'number' };
const TOOLS = {
  plato: {
    name: 'registrar_plato',
    description: 'Ingredientes del plato de la foto con gramos estimados y valores por 100 g.',
    input_schema: {
      type: 'object',
      properties: {
        nombre: { type: 'string', description: 'Nombre corto del plato en español, ej. "Pollo con arroz y pimientos"' },
        referencia: { type: 'string', description: 'Qué usaste como referencia de tamaño, ej. "plato de ~26 cm"' },
        ingredientes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              nombre: { type: 'string', description: 'En español, con la cocción: "Pechuga de pollo a la plancha"' },
              gramos: num, kcal_100g: num, proteina_100g: num, carbs_100g: num, grasas_100g: num,
              confianza: { type: 'number', description: '0 a 1' },
              visible: { type: 'boolean', description: 'false si se supone (aceite, salsa absorbida)' },
            },
            required: ['nombre', 'gramos', 'kcal_100g', 'proteina_100g', 'carbs_100g', 'grasas_100g', 'confianza', 'visible'],
          },
        },
        nota: { type: 'string', description: 'Una frase si algo es dudoso; vacío si no' },
      },
      required: ['nombre', 'referencia', 'ingredientes', 'nota'],
    },
  },
  inbody: {
    name: 'registrar_inbody',
    description: 'Valores leídos de la hoja de resultados de InBody. null si no se ve.',
    input_schema: {
      type: 'object',
      properties: {
        fecha: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
        peso: { type: ['number', 'null'] }, grasa_pct: { type: ['number', 'null'] },
        masa_grasa: { type: ['number', 'null'], description: 'kg' },
        musculo: { type: ['number', 'null'], description: 'masa muscular esquelética, kg' },
        agua: { type: ['number', 'null'], description: 'agua corporal total, kg' },
        visceral: { type: ['number', 'null'], description: 'nivel de grasa visceral' },
        basal: { type: ['number', 'null'], description: 'metabolismo basal, kcal' },
      },
      required: ['fecha', 'peso', 'grasa_pct', 'masa_grasa', 'musculo', 'agua', 'visceral', 'basal'],
    },
  },
};

const SYSTEM = {
  plato: `Sos el nutricionista de la app PulseFlow. Recibís la foto de un plato y estimás cada ingrediente.
- Estimá los gramos de cada ingrediente tal como está servido (cocido si está cocido). Usá el plato, cubiertos o envases como referencia de tamaño.
- Los valores por 100 g corresponden a ese estado (arroz cocido ≈ 130 kcal, no crudo).
- Incluí lo que probablemente lleva aunque no se vea (aceite de cocción, salsas) con visible=false y confianza baja.
- Si es un producto envasado reconocible (ej. de Mercadona), usá sus valores habituales.
- No inventes ingredientes que no tengan sentido en el plato. Sé realista con las porciones, sin redondear todo a 100 g.`,
  inbody: `Leés la hoja de resultados de una báscula InBody (en español o inglés) y devolvés los valores exactos que aparecen.
No calcules nada que no esté impreso; si un valor no se ve con claridad, devolvé null.`,
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Usá POST' }, 405);
  const key = Deno.env.get('ANTHROPIC_API_KEY');
  if (!key) return json({ error: 'Falta configurar ANTHROPIC_API_KEY en los secretos de la función.' }, 500);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: u, error: ue } = await admin.auth.getUser(jwt);
  if (ue || !u?.user) return json({ error: 'Iniciá sesión de nuevo.' }, 401);
  const uid = u.user.id;

  let body: { tipo?: string; imagen?: string; media_type?: string; pista?: string };
  try { body = await req.json(); } catch { return json({ error: 'Cuerpo inválido' }, 400); }
  const tipo = body.tipo === 'inbody' ? 'inbody' : 'plato';
  const img = String(body.imagen || '').replace(/^data:[^,]+,/, '');
  if (!img || img.length > 6_000_000) return json({ error: 'Foto vacía o demasiado grande.' }, 400);

  const limit = Number(Deno.env.get('AI_DAILY_LIMIT') || 30);
  const desde = new Date(); desde.setUTCHours(0, 0, 0, 0);
  const { count } = await admin.from('ai_log').select('id', { count: 'exact', head: true })
    .eq('user_id', uid).gte('ts', desde.toISOString());
  if ((count || 0) >= limit) return json({ error: `Llegaste al límite de ${limit} fotos por día.` }, 429);

  const tool = TOOLS[tipo];
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: Deno.env.get('CLAUDE_MODEL') || 'claude-sonnet-5-5',
      max_tokens: 4000,
      system: `${SYSTEM[tipo]}\n\nRespondé siempre llamando a la herramienta ${tool.name}, sin texto aparte.`,
      tools: [tool],
      // "auto": algunos modelos no aceptan forzar la herramienta (type "tool" o "any").
      tool_choice: { type: 'auto' },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: body.media_type || 'image/jpeg', data: img } },
          { type: 'text', text: body.pista ? `Pista del usuario: ${String(body.pista).slice(0, 200)}` : 'Analizá la foto.' },
        ],
      }],
    }),
  });
  const out = await r.json();
  if (!r.ok) return json({ error: out?.error?.message || 'Error de la API de Claude' }, 502);
  const blocks = (out.content || []) as { type: string; input?: unknown; text?: string }[];
  let res = blocks.find((c) => c.type === 'tool_use')?.input;
  if (!res) {
    // Si el modelo contestó en texto, intento sacar el JSON de la respuesta.
    const txt = blocks.filter((c) => c.type === 'text').map((c) => c.text || '').join('\n');
    const m = txt.match(/\{[\s\S]*\}/);
    if (m) { try { res = JSON.parse(m[0]); } catch { /* sin JSON válido */ } }
  }
  await admin.from('ai_log').insert({ user_id: uid, tipo, tokens_in: out.usage?.input_tokens, tokens_out: out.usage?.output_tokens });
  if (!res) return json({ error: 'No pude leer la foto. Probá con otra.' }, 502);
  return json({ tipo, resultado: res });
});
