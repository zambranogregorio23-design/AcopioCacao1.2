// Arma el XML del SRI (factura y liquidación de compra 1.1.0) ya en forma canónica: sin espacios entre etiquetas ni etiquetas autocerradas.
export class ErrorDatos extends Error {}

const limpio = (v, max = 300) => String(v ?? '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max);
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const t = (nombre, valor) => (valor === null || valor === undefined || valor === '' ? '' : `<${nombre}>${esc(valor)}</${nombre}>`);
const g = (nombre, contenido) => `<${nombre}>${contenido}</${nombre}>`;
const d2 = (n) => (Math.round((Number(n) + Number.EPSILON) * 100) / 100).toFixed(2);
const d6 = (n) => Number(n).toFixed(6);

export function digitoVerificador(clave48) {
  let suma = 0, peso = 2;
  for (let i = clave48.length - 1; i >= 0; i--) { suma += Number(clave48[i]) * peso; peso = peso === 7 ? 2 : peso + 1; }
  const r = 11 - (suma % 11);
  return r === 11 ? 0 : r === 10 ? 1 : r;
}

export function claveAcceso({ fecha, tipo, ruc, ambiente, establecimiento, punto, secuencial, codigo }) {
  const [a, m, d] = fecha.split('-');
  const base = `${d}${m}${a}${tipo}${ruc}${ambiente}${establecimiento}${punto}${String(secuencial).padStart(9, '0')}${codigo}1`;
  if (!/^\d{48}$/.test(base)) throw new ErrorDatos('No se pudo formar la clave de acceso. Revise el RUC y el punto de emisión.');
  return base + digitoVerificador(base);
}

function identificacion(valor, esProveedor) {
  const id = String(valor ?? '').trim();
  if (!esProveedor && id === '9999999999999') return { tipo: '07', id };
  if (/^\d{13}$/.test(id)) {
    if (esProveedor) throw new ErrorDatos('El agricultor tiene RUC: él debe entregarle la factura, no corresponde liquidación de compra.');
    return { tipo: '04', id };
  }
  if (/^\d{10}$/.test(id)) return { tipo: '05', id };
  if (/^[A-Za-z0-9]{3,20}$/.test(id) && !/^\d+$/.test(id)) return { tipo: '06', id };
  throw new ErrorDatos(`La identificación "${id}" no es válida (cédula de 10 dígitos o RUC de 13). Corríjala y vuelva a intentar.`);
}

const fechaSri = (f) => String(f).slice(0, 10).split('-').reverse().join('/');

function cabecera(k, c, clave) {
  return g('infoTributaria', t('ambiente', k.ambiente) + t('tipoEmision', 1) + t('razonSocial', limpio(c.razon_social)) + t('nombreComercial', limpio(c.nombre_comercial))
    + t('ruc', c.ruc) + t('claveAcceso', clave) + t('codDoc', k.tipo) + t('estab', k.establecimiento) + t('ptoEmi', k.punto) + t('secuencial', String(k.secuencial).padStart(9, '0'))
    + t('dirMatriz', limpio(c.direccion_matriz)) + t('agenteRetencion', limpio(c.agente_retencion, 8)) + (c.rimpe ? t('contribuyenteRimpe', 'CONTRIBUYENTE RÉGIMEN RIMPE') : ''));
}
const claveDe = (k, c) => claveAcceso({ fecha: k.fecha_emision, tipo: k.tipo, ruc: c.ruc, ambiente: k.ambiente, establecimiento: k.establecimiento, punto: k.punto, secuencial: k.secuencial, codigo: k.codigo_numerico });
const establecimiento = (c, direccion, fecha) => t('fechaEmision', fechaSri(fecha)) + t('dirEstablecimiento', limpio(direccion)) + t('contribuyenteEspecial', limpio(c.contribuyente_especial, 13)) + t('obligadoContabilidad', c.obligado_contabilidad ? 'SI' : 'NO');

// Comprobante de retención 2.0.0 de una liquidación de compra ya autorizada
function construirRetencion({ comprobante: k, config: c, tercero, direccion, sustento: s }) {
  const quien = identificacion(tercero.identificacion, true);
  const nombre = limpio(tercero.nombre);
  if (!nombre) throw new ErrorDatos('Falta el nombre del agricultor.');
  if (!s?.clave) throw new ErrorDatos('Falta la liquidación autorizada que respalda la retención.');
  const base = d2(s.base), valor = d2(s.valor), clave = claveDe(k, c);
  const [anio, mes] = String(k.fecha_emision).split('-');
  const info = g('infoCompRetencion', establecimiento(c, direccion, k.fecha_emision) + t('tipoIdentificacionSujetoRetenido', quien.tipo) + t('parteRel', 'NO')
    + t('razonSocialSujetoRetenido', nombre) + t('identificacionSujetoRetenido', quien.id) + t('periodoFiscal', `${mes}/${anio}`));
  const doc = g('docSustento', t('codSustento', '02') + t('codDocSustento', '03') + t('numDocSustento', s.numero) + t('fechaEmisionDocSustento', fechaSri(s.fecha)) + t('numAutDocSustento', s.clave)
    + t('pagoLocExt', '01') + t('totalSinImpuestos', base) + t('importeTotal', base)
    + g('impuestosDocSustento', g('impuestoDocSustento', t('codImpuestoDocSustento', 2) + t('codigoPorcentaje', 0) + t('baseImponible', base) + t('tarifa', '0') + t('valorImpuesto', '0.00')))
    + g('retenciones', g('retencion', t('codigo', 1) + t('codigoRetencion', s.codigo) + t('baseImponible', base) + t('porcentajeRetener', d2(s.porcentaje)) + t('valorRetenido', valor)))
    + g('pagos', g('pago', t('formaPago', '01') + t('total', base))));
  return { clave, total: valor, xml: `<comprobanteRetencion id="comprobante" version="2.0.0">${cabecera(k, c, clave)}${info}${g('docsSustento', doc)}</comprobanteRetencion>` };
}

export function construirXml(datos) {
  if (datos.comprobante.tipo === '07') return construirRetencion(datos);
  const { comprobante: k, config: c, tercero, items, direccion, total, efectivo } = datos;
  if (!items?.length) throw new ErrorDatos('El documento no tiene detalle de productos.');
  const liq = k.tipo === '03';
  const quien = identificacion(tercero.identificacion, liq);
  if (quien.tipo === '07' && Number(total) > 50) throw new ErrorDatos('A consumidor final solo se puede facturar hasta $50. Registre la identificación del cliente.');
  if (items.some((i) => Number(i.iva) !== 0)) throw new ErrorDatos('Por ahora solo se emiten productos con IVA 0 %.');

  const clave = claveDe(k, c);
  const lineas = items.map((i) => {
    const cantidad = Number(i.cantidad), sub = Number(d2(i.subtotal));
    if (!(cantidad > 0) || !(sub > 0)) throw new ErrorDatos('Hay una línea sin cantidad o sin valor.');
    return { ...i, cantidad, sub };
  });
  const suma = lineas.reduce((a, i) => a + i.sub, 0);
  const infoTributaria = cabecera(k, c, clave);
  const comun = establecimiento(c, direccion, k.fecha_emision);
  const impuestos = g('totalConImpuestos', g('totalImpuesto', t('codigo', 2) + t('codigoPorcentaje', 0) + t('baseImponible', d2(suma)) + t('valor', '0.00')));
  const enEfectivo = Math.max(0, Math.min(Number(efectivo) || 0, suma));
  const pago = (forma, valor) => (Number(d2(valor)) > 0 ? g('pago', t('formaPago', forma) + t('total', d2(valor))) : '');
  const pagos = g('pagos', pago('01', enEfectivo) + pago('20', suma - enEfectivo));
  const nombre = limpio(tercero.nombre);
  if (!nombre) throw new ErrorDatos('Falta el nombre del agricultor o cliente.');

  const info = liq
    ? g('infoLiquidacionCompra', comun + t('tipoIdentificacionProveedor', quien.tipo) + t('razonSocialProveedor', nombre) + t('identificacionProveedor', quien.id) + t('direccionProveedor', limpio(tercero.direccion))
      + t('totalSinImpuestos', d2(suma)) + t('totalDescuento', '0.00') + impuestos + t('importeTotal', d2(suma)) + t('moneda', 'DOLAR') + pagos)
    : g('infoFactura', comun + t('tipoIdentificacionComprador', quien.tipo) + t('razonSocialComprador', nombre) + t('identificacionComprador', quien.id) + t('direccionComprador', limpio(tercero.direccion))
      + t('totalSinImpuestos', d2(suma)) + t('totalDescuento', '0.00') + impuestos + t('propina', '0.00') + t('importeTotal', d2(suma)) + t('moneda', 'DOLAR') + pagos);

  const detalles = g('detalles', lineas.map((i) => g('detalle', t('codigoPrincipal', limpio(i.codigo, 25)) + t('descripcion', limpio(i.descripcion)) + (liq ? t('unidadMedida', limpio(i.unidad, 50)) : '')
    + t('cantidad', d6(i.cantidad)) + t('precioUnitario', d6(i.sub / i.cantidad)) + t('descuento', '0.00') + t('precioTotalSinImpuesto', d2(i.sub))
    + g('impuestos', g('impuesto', t('codigo', 2) + t('codigoPorcentaje', 0) + t('tarifa', '0') + t('baseImponible', d2(i.sub)) + t('valor', '0.00'))))).join(''));

  const raiz = liq ? 'liquidacionCompra' : 'factura';
  return { clave, total: d2(suma), xml: `<${raiz} id="comprobante" version="1.1.0">${infoTributaria}${info}${detalles}</${raiz}>` };
}
