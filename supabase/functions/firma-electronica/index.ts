import { createClient } from 'jsr:@supabase/supabase-js@2';
import { ErrorFirma, leerFirma } from './lector.ts';

const cors = {
  'Access-Control-Allow-Origin': 'https://zambranogregorio23-design.github.io',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return responder({ error: 'Metodo no permitido.' }, 405);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
  const { data: { user } } = await db.auth.getUser(token);
  if (!user) return responder({ error: 'Sesion no valida.' }, 401);

  const { data: yo } = await db.from('perfiles').select('rol, empresa_id').eq('id', user.id).single();
  if (!yo?.empresa_id || !['superadmin', 'admin'].includes(yo.rol)) return responder({ error: 'Solo un administrador puede subir la firma.' }, 403);

  if (Number(req.headers.get('content-length') ?? 0) > 200_000) return responder({ error: 'El archivo es demasiado grande.' }, 413);
  const cuerpo = await req.json().catch(() => ({}));
  const p12 = String(cuerpo.p12 ?? '');
  const clave = String(cuerpo.clave ?? '');
  if (!p12 || !clave) return responder({ error: 'Falta el archivo o la clave.' }, 400);
  if (p12.length > 150_000 || clave.length > 200) return responder({ error: 'El archivo es demasiado grande.' }, 413);
  if (cuerpo.autorizo !== true) return responder({ error: 'Debes autorizar que se guarde la firma.' }, 400);

  let datos;
  try {
    datos = leerFirma(p12, clave);
  } catch (e) {
    return responder({ error: e instanceof ErrorFirma ? e.message : 'No se pudo leer la firma.' }, 400);
  }

  const { error } = await db.rpc('guardar_firma', {
    p_empresa: yo.empresa_id, p_usuario: user.id, p_secreto: JSON.stringify({ p12, clave }),
    p_titular: datos.titular, p_identificacion: datos.identificacion, p_emisor: datos.emisor,
    p_desde: datos.desde, p_hasta: datos.hasta,
  });
  if (error) return responder({ error: 'No se pudo guardar la firma.' }, 500);

  const { data: emp } = await db.from('empresas').select('ruc').eq('id', yo.empresa_id).single();
  const id = datos.identificacion;
  const aviso = id?.length === 13 && emp?.ruc && emp.ruc !== id ? `El RUC de la firma (${id}) no es el de la empresa (${emp.ruc}).` : null;
  return responder({ ok: true, titular: datos.titular, hasta: datos.hasta, aviso });
});
