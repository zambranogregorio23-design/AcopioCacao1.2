// Envío por WhatsApp: abre el mensaje ya escrito; la persona toca «Enviar» en su WhatsApp.
(function () {
  'use strict';

  const numero = (tel) => {
    let t = String(tel || '').replace(/\D/g, '');
    if (t.length === 10 && t.startsWith('0')) t = '593' + t.slice(1);
    return t.length >= 11 ? t : ''; // sin número válido, WhatsApp deja elegir el contacto
  };
  const enlace = (tel, texto) => `https://wa.me/${numero(tel)}?text=${encodeURIComponent(texto)}`;
  const usd = (v) => '$' + Number(v || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dia = (v) => String(v || '').slice(0, 10).split('-').reverse().join('/');
  const fechaEc = (v) => (v ? new Date(v).toLocaleDateString('es-EC', { timeZone: 'America/Guayaquil' }) : dia(v));

  // texto del ticket sin las líneas de firma, que en un mensaje no sirven
  function comprobante(texto) {
    return String(texto || '').split('\n').filter((l) => !/^\s*(_{3,}|firma\b)/i.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function estadoDeCuenta(a, facturas, empresa) {
    const validas = facturas.filter((f) => !f.anulada);
    const pendientes = validas.filter((f) => Number(f.transferencia) > 0 && f.estado_transferencia !== 'realizada');
    const suma = (lista, campo) => lista.reduce((s, f) => s + Number(f[campo] || 0), 0);
    return [`*Estado de cuenta*${empresa ? ' - ' + empresa : ''}`, `${a.nombre}${a.cedula ? ' · C.I. ' + a.cedula : ''}`, `Al ${fechaEc(new Date())}`, '',
      validas.length ? 'Últimas ventas:' : 'No tiene ventas registradas.',
      ...validas.slice(0, 5).map((f) => `- ${fechaEc(f.fecha)}: ${usd(f.neto)}`), '',
      `Por transferirle: ${usd(suma(pendientes, 'transferencia'))}`,
      `Anticipo que tiene por descontar: ${usd(a.saldo_anticipos)}`,
      `Bono acumulado: ${usd(suma(validas, 'bono_acumulado'))}`].join('\n');
  }

  // resumen para el dueño: lo comprado hoy por centro y lo que hay en caja
  function resumenDelDia({ fecha, centros, compras, sinSincronizar }) {
    const kgTexto = (kg, p) => { const enKg = /maracuy/i.test(p); return `${(enKg ? kg : kg / 45.359237).toLocaleString('es-EC', { maximumFractionDigits: 2 })} ${enKg ? 'kg' : 'qq'}`; };
    const bloque = (titulo, lista, caja) => {
      const suma = (fn) => lista.reduce((s, d) => s + Number(fn(d) || 0), 0);
      const productos = new Map();
      lista.forEach((d) => (d.documentos_detalle || []).forEach((l) => {
        const kg = Number(l.peso_neto || 0) * (l.unidad === 'kg' ? 1 : 0.45359237);
        const nombre = l.producto_texto || 'Otro';
        productos.set(nombre, (productos.get(nombre) || 0) + kg);
      }));
      const pendiente = suma((d) => (d.estado_transferencia === 'realizada' ? 0 : d.transferencia));
      return [`*${titulo}*`, lista.length ? `Compras: ${lista.length} · ${usd(suma((d) => d.total_neto))}` : 'Sin compras hoy.',
        ...[...productos].map(([p, kg]) => `  - ${p}: ${kgTexto(kg, p)}`),
        ...(lista.length ? [`Efectivo: ${usd(suma((d) => d.efectivo))}`, `Transferido: ${usd(suma((d) => d.transferencia) - pendiente)}`, `Por transferir: ${usd(pendiente)}`] : []),
        `En caja ahora: ${usd(caja)}`].join('\n');
    };
    return [`Resumen del día ${dia(fecha)}`,
      ...centros.map((c) => bloque(c.nombre, compras.filter((d) => d.bodega_id === c.id), c.caja)),
      ...(centros.length > 1 ? [bloque('TOTAL', compras.filter((d) => centros.some((c) => c.id === d.bodega_id)), centros.reduce((s, c) => s + Number(c.caja || 0), 0))] : []),
      ...(sinSincronizar ? [`Ojo: ${sinSincronizar} registro(s) de este equipo aún sin sincronizar no están incluidos.`] : [])].join('\n\n');
  }

  window.whatsapp = { numero, enlace, comprobante, estadoDeCuenta, resumenDelDia };
})();
