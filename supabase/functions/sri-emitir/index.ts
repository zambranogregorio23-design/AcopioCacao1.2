import { createClient } from 'jsr:@supabase/supabase-js@2';
import forge from 'npm:node-forge@1.3.1';
import { emitir } from './emitir.js';
import { ErrorDatos } from './comprobante.js';

const cors = {
  'Access-Control-Allow-Origin': 'https://zambranogregorio23-design.github.io',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const b64 = (texto: string) => forge.util.encode64(forge.util.encodeUtf8(texto));
const hexB64 = (h: string) => forge.util.encode64(forge.util.hexToBytes(h.length % 2 ? '0' + h : h));
const sha1 = (bytes: string) => { const m = forge.md.sha1.create(); m.update(bytes); return forge.util.encode64(m.digest().getBytes()); };
const NOMBRES: Record<string, string> = { CN: 'CN', OU: 'OU', O: 'O', C: 'C', L: 'L', ST: 'ST' };

// Abre la firma guardada y deja listos el certificado y la función de firmar
function abrirFirma(secreto: string) {
  const { p12, clave } = JSON.parse(secreto);
  const caja: any = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.decode64(p12)), false, clave);
  const bolsas = (tipo: string): any[] => caja.getBags({ bagType: tipo })[tipo] ?? [];
  const llaves = [...bolsas(forge.pki.oids.pkcs8ShroudedKeyBag), ...bolsas(forge.pki.oids.keyBag)].map((b) => b.key).filter(Boolean);
  const certs = bolsas(forge.pki.oids.certBag).map((b) => b.cert).filter(Boolean)
    .filter((c: any) => !c.getExtension('basicConstraints')?.cA);
  const puntos = (c: any) => (c.validity.notAfter > new Date() ? 4 : 0) + (c.getExtension('keyUsage')?.nonRepudiation ? 2 : 0) + (c.getExtension('keyUsage')?.digitalSignature ? 1 : 0);
  certs.sort((a: any, b: any) => puntos(b) - puntos(a));
  let cert: any, llave: any;
  for (const c of certs) {
    llave = llaves.find((k: any) => k.n.toString(16) === c.publicKey.n.toString(16));
    if (llave) { cert = c; break; }
  }
  if (!cert) throw new ErrorDatos('La firma guardada no sirve para firmar. Súbala de nuevo.');
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
  const emisor = [...cert.issuer.attributes].reverse()
    .map((a: any) => `${NOMBRES[a.shortName] ?? a.type}=${String(a.value).replace(/([,+"\\<>;])/g, '\\$1')}`).join(',');
  return {
    cert: {
      base64: forge.util.encode64(der), huella: sha1(der), emisor,
      serie: BigInt('0x' + cert.serialNumber).toString(10),
      modulo: hexB64(llave.n.toString(16)), exponente: hexB64(llave.e.toString(16)),
    },
    cripto: {
      sha1: (t: string) => sha1(forge.util.encodeUtf8(t)),
      firmar: (t: string) => { const m = forge.md.sha1.create(); m.update(t, 'utf8'); return forge.util.encode64(llave.sign(m)); },
    },
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return responder({ error: 'Metodo no permitido.' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
  const { data: { user } } = await db.auth.getUser(token);
  if (!user) return responder({ error: 'Sesion no valida.' }, 401);

  const cuerpo = await req.json().catch(() => ({}));
  const { data: datos, error } = await db.rpc('sri_preparar', { p_usuario: user.id, p_tipo: String(cuerpo.tipo ?? ''), p_origen: String(cuerpo.origen ?? '') });
  if (error) return responder({ error: error.message }, 400);
  const id = datos.comprobante.id;

  const guardar = async (cambios: Record<string, unknown>) => {
    const { error: e } = await db.from('sri_comprobantes').update(cambios).eq('id', id);
    if (e) throw new Error('No se pudo guardar el comprobante.');
  };
  try {
    const firmante = async () => {
      const { data: secreto } = await db.rpc('sri_leer_firma', { p_empresa: datos.config.empresa_id });
      if (!secreto) throw new ErrorDatos('No hay una firma electrónica vigente. Súbala en Firma electrónica.');
      return abrirFirma(secreto);
    };
    const res = await emitir({ datos, firmante, guardar, base64: b64 });
    if (res.estado === 'AUTORIZADO' && datos.comprobante.ambiente === 2) {
      if (datos.comprobante.tipo === '03') await db.from('documentos_comerciales').update({ estado_sri: 'autorizado' }).eq('id', datos.comprobante.origen_id);
      await db.from('auditoria').insert({ empresa_id: datos.config.empresa_id, tabla: 'sri_comprobantes', registro_id: id, accion: 'INSERT', despues: { clave: res.clave, estado: res.estado }, usuario_id: user.id });
    }
    return responder({ ok: true, ...res });
  } catch (e) {
    const mensaje = e instanceof ErrorDatos ? (e as Error).message : 'No se pudo completar el envío al SRI. Vuelva a intentar en unos minutos.';
    console.error('sri-emitir', (e as Error).message);
    await db.from('sri_comprobantes').update({ mensajes: mensaje }).eq('id', id);
    return responder({ error: mensaje }, e instanceof ErrorDatos ? 400 : 502);
  }
});
