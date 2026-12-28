// Flujo de emisión: preparar número -> firmar -> enviar -> consultar autorización.
import { construirXml, ErrorDatos } from './comprobante.js';
import { firmarXml } from './xades.js';
import { recibir, autorizar } from './sri.js';

const texto = (m) => m.map((x) => `${x.id ? x.id + ' ' : ''}${x.texto}`).join(' | ').slice(0, 900) || null;

// deps: { datos (de sri_preparar), firmante(): {cert, cripto}, guardar(cambios), base64(texto), buscar, esperar(ms) }
export async function emitir({ datos, firmante, guardar, base64, buscar = fetch, esperar = (ms) => new Promise((ok) => setTimeout(ok, ms)) }) {
  let k = datos.comprobante;
  const ambiente = k.ambiente;
  let estado = k.estado, xml = datos.xml, clave = k.clave_acceso;

  const consultar = async (intentos) => {
    for (let i = 0; i < intentos; i++) {
      if (i) await esperar(2500);
      const a = await autorizar(ambiente, clave, buscar);
      if (a.estado === 'AUTORIZADO') return { estado: 'AUTORIZADO', autorizado_en: a.fecha, mensajes: texto(a.mensajes) };
      if (a.estado === 'NO AUTORIZADO' || a.estado === 'RECHAZADO') return { estado: 'NO_AUTORIZADO', mensajes: texto(a.mensajes) };
    }
    return null;
  };
  const terminar = async (cambios) => { await guardar(cambios); return { ...cambios, clave }; };

  if (estado === 'AUTORIZADO') return { estado, clave };
  if (estado === 'RECIBIDO') return terminar((await consultar(2)) ?? { estado: 'RECIBIDO', mensajes: 'El SRI todavía lo está procesando. Consulte más tarde.' });

  // si quedó a medias, primero se pregunta si el SRI ya lo tiene
  if (estado === 'GENERADO' && xml && clave) {
    const ya = await consultar(1);
    if (ya) return terminar(ya);
  } else {
    const hecho = construirXml(datos);
    const { cert, cripto } = await firmante();
    clave = hecho.clave;
    xml = firmarXml(hecho.xml, cert, cripto);
    await guardar({ estado: 'GENERADO', clave_acceso: clave, xml, total: hecho.total, mensajes: null });
  }

  const r = await recibir(ambiente, base64(xml), buscar);
  // 43 = clave ya registrada, 70 = en procesamiento: el SRI ya lo tiene
  const yaLoTiene = r.mensajes.some((m) => m.id === '43' || m.id === '70');
  if (r.estado !== 'RECIBIDA' && !yaLoTiene) {
    if (r.estado !== 'DEVUELTA') throw new ErrorDatos('El SRI no dio una respuesta clara. Vuelva a intentar en unos minutos.');
    return terminar({ estado: 'DEVUELTO', mensajes: texto(r.mensajes) });
  }
  await guardar({ estado: 'RECIBIDO' });
  await esperar(2000);
  return terminar((await consultar(3)) ?? { estado: 'RECIBIDO', mensajes: 'Recibido por el SRI. Consulte la autorización en unos minutos.' });
}
