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

  window.whatsapp = { numero, enlace, comprobante, estadoDeCuenta };
})();
