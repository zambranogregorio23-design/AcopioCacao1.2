// Servicios web del SRI (esquema offline)
const base = (ambiente) => `https://${String(ambiente) === '2' ? 'cel' : 'celcer'}.sri.gob.ec/comprobantes-electronicos-ws/`;
const sobre = (ns, cuerpo) => `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ec="${ns}"><soapenv:Header></soapenv:Header><soapenv:Body>${cuerpo}</soapenv:Body></soapenv:Envelope>`;
const quitar = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const uno = (xml, nombre) => { const m = xml.match(new RegExp(`<${nombre}>([\\s\\S]*?)</${nombre}>`)); return m ? quitar(m[1]).trim() : ''; };

export function leerMensajes(xml) {
  const lista = [...xml.matchAll(/<mensaje>\s*(<identificador>[\s\S]*?)<\/mensaje>\s*(?=<\/mensajes>|<mensaje>)/g)].map((m) => m[1]);
  return lista.map((b) => ({ id: uno(b, 'identificador'), texto: [uno(b, 'mensaje'), uno(b, 'informacionAdicional')].filter(Boolean).join(': ') }));
}

async function llamar(ambiente, servicio, ns, cuerpo, buscar) {
  const r = await buscar(base(ambiente) + servicio, { method: 'POST', headers: { 'Content-Type': 'text/xml; charset=utf-8' }, body: sobre(ns, cuerpo), signal: AbortSignal.timeout(25000) });
  const texto = await r.text();
  if (!r.ok) throw new Error(`El SRI respondió ${r.status}.`);
  return texto;
}

export async function recibir(ambiente, xmlBase64, buscar = fetch) {
  const x = await llamar(ambiente, 'RecepcionComprobantesOffline', 'http://ec.gob.sri.ws.recepcion', `<ec:validarComprobante><xml>${xmlBase64}</xml></ec:validarComprobante>`, buscar);
  return { estado: uno(x, 'estado'), mensajes: leerMensajes(x) };
}

export async function autorizar(ambiente, clave, buscar = fetch) {
  const x = await llamar(ambiente, 'AutorizacionComprobantesOffline', 'http://ec.gob.sri.ws.autorizacion', `<ec:autorizacionComprobante><claveAccesoComprobante>${clave}</claveAccesoComprobante></ec:autorizacionComprobante>`, buscar);
  const a = x.match(/<autorizacion>([\s\S]*?)<\/autorizacion>/)?.[1];
  if (!a) return { estado: '', mensajes: [] };
  return { estado: uno(a, 'estado'), fecha: uno(a, 'fechaAutorizacion'), mensajes: leerMensajes(a) };
}
