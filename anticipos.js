// Anticipos a productores: entrega desde caja o banco, saldo y anulación. El descuento ocurre en la compra.
(function () {
  'use strict';

  const db = () => supabaseClient;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (v) => '$' + Number(v || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fecha = (v) => new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'short', timeStyle: 'short' }).format(new Date(v));
  // se repite la misma solicitud si el envío falla, para no entregar dos veces
  let solicitud = null;

  async function pedir(consulta) {
    const { data, error } = await consulta;
    if (error) throw new Error(error.message);
    return data;
  }
  function aviso(texto, mal) {
    const a = document.getElementById('modAviso');
    a.textContent = texto;
    a.className = mal ? 'mal' : '';
    setTimeout(() => { if (a.textContent === texto) a.textContent = ''; }, 7000);
  }
  function comprobante(a) {
    const w = window.open('', '_blank', 'width=380,height=520');
    if (!w) return aviso('Permita las ventanas emergentes para imprimir el comprobante.', true);
    w.document.write(`<!doctype html><meta charset="utf-8"><title>Comprobante de anticipo</title>
      <body style="font:13px monospace;max-width:300px;margin:12px auto"><h3>${esc(typeof nombreTicket === 'string' ? nombreTicket : '')}</h3><p><b>COMPROBANTE DE ANTICIPO</b></p>
      <p>No. ${esc(a.referencia)}<br>Fecha: ${esc(fecha(a.fecha))}<br>Agricultor: ${esc(a.nombre)}<br>Cédula: ${esc(a.cedula)}<br>Forma: ${esc(a.forma)}<br>Concepto: ${esc(a.concepto)}</p>
      <p style="font-size:18px"><b>${usd(a.monto)}</b></p><p>Se descontará de las próximas compras.</p><p style="margin-top:48px">______________________<br>Firma agricultor</p></body>`);
    w.document.close();
    w.print();
  }

  window.moduloAnticipos = async function moduloAnticipos(el) {
    const bf = window.buscarFechas;
    const { desde, hasta } = bf.rango('anticipos');
    let historial = db().from('movimientos_tesoreria').select('id, fecha, tercero_id, monto, forma_pago, referencia_documento, concepto, estado').eq('tipo_movimiento', 'ANTICIPO_PRODUCTOR');
    if (desde) historial = historial.gte('fecha', `${desde}T00:00:00-05:00`);
    if (hasta) historial = historial.lte('fecha', `${hasta}T23:59:59.999-05:00`);
    const [agricultores, movimientos] = await Promise.all([
      pedir(db().from('agricultores').select('id, nombre, cedula, codigo_finca, saldo_anticipos, activo').eq('centro_id', centroIdActual).order('nombre')),
      pedir(historial.order('fecha', { ascending: false }).limit(bf.activo('anticipos') ? 1000 : 100)),
    ]);
    const de = (id) => agricultores.find((a) => a.id === id);
    const conSaldo = agricultores.filter((a) => Number(a.saldo_anticipos) > 0);
    const propios = movimientos.filter((m) => de(m.tercero_id));
    el.innerHTML = `<div class="mod-titulo"><h2>Anticipos a agricultores</h2></div>
      <div class="kpis"><div class="kpi"><span>Por descontar</span><b>${usd(conSaldo.reduce((s, a) => s + Number(a.saldo_anticipos), 0))}</b><small>${conSaldo.length} agricultor(es)</small></div>${bf.activo('anticipos') ? `<div class="kpi"><span>Entregado en las fechas</span><b>${usd(propios.filter((m) => m.estado !== 'ANULADO').reduce((s, m) => s + Number(m.monto), 0))}</b><small>${propios.filter((m) => m.estado !== 'ANULADO').length} anticipo(s)</small></div>` : ''}</div>
      ${rolUsuario !== 'consulta' ? `<form class="caja campos" id="formAnticipo">
        <div><label>Agricultor</label><select name="tercero" required><option value="">Elija un agricultor</option>${agricultores.filter((a) => a.activo !== false).map((a) => `<option value="${esc(a.id)}">${esc(a.nombre)} · ${esc(a.codigo_finca)}</option>`).join('')}</select></div>
        <div><label>Monto (USD)</label><input name="monto" type="number" min="0.01" step="0.01" required></div>
        <div><label>Sale de</label><select name="forma"><option value="EFECTIVO">Caja (efectivo)</option><option value="TRANSFERENCIA">Banco (transferencia)</option></select></div>
        <div><label>Concepto / voucher</label><input name="nota"></div>
        <div><button class="btn pri" type="submit">Entregar anticipo</button></div></form>` : ''}
      <div class="caja"><h3>Saldos por descontar</h3>${conSaldo.length ? conSaldo.map((a) => `<div class="fila"><span><b>${esc(a.nombre)}</b> <span class="suave">${esc(a.codigo_finca)}</span></span><b>${usd(a.saldo_anticipos)}</b></div>`).join('') : '<p class="suave">Nadie tiene anticipos pendientes.</p>'}</div>
      ${bf.html('anticipos', 'Filtra el historial. Los saldos por descontar son siempre los actuales.')}
      <div class="caja"><h3>Historial</h3>${propios.length ? `<div class="tabla"><table><thead><tr><th>Fecha</th><th>Agricultor</th><th>Monto</th><th>Forma</th><th>Concepto</th><th></th></tr></thead><tbody>${propios.map((m) => `<tr>
        <td>${fecha(m.fecha)}</td><td>${esc(de(m.tercero_id).nombre)}</td><td>${usd(m.monto)}</td><td>${m.forma_pago === 'EFECTIVO' ? 'Efectivo' : 'Transferencia'}</td><td>${esc(m.concepto)}</td>
        <td>${m.estado === 'ANULADO' ? '<span class="chip mal">Anulado</span>' : `<button type="button" class="btn" data-imprimir="${esc(m.id)}">Comprobante</button> ${esAdmin() ? `<button type="button" class="btn peligro" data-anular="${esc(m.id)}">Anular</button>` : ''}`}</td></tr>`).join('')}</tbody></table></div>` : `<p class="suave">${bf.activo('anticipos') ? 'No hay anticipos en esas fechas.' : 'Aún no hay anticipos.'}</p>`}</div>`;
    bf.conectar(el, 'anticipos', () => moduloAnticipos(el));

    el.querySelector('#formAnticipo')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (navigator.onLine === false) return aviso('Sin conexión: los anticipos necesitan Internet.', true);
      const d = Object.fromEntries(new FormData(ev.target));
      const a = de(d.tercero);
      if (!confirm(`¿Entregar ${usd(d.monto)} a ${a.nombre} desde ${d.forma === 'EFECTIVO' ? 'la caja' : 'el banco'}?`)) return;
      const clave = JSON.stringify(d);
      if (solicitud?.clave !== clave) solicitud = { clave, id: crypto.randomUUID() };
      ev.submitter.disabled = true;
      try {
        const r = await pedir(db().rpc('registrar_anticipo', { p_tercero: d.tercero, p_monto: Number(d.monto), p_forma: d.forma, p_nota: d.nota || null, p_solicitud: solicitud.id }));
        solicitud = null;
        aviso(`Anticipo entregado (${r.referencia}). Saldo de ${a.nombre}: ${usd(r.saldo)}.`);
        await moduloAnticipos(el);
      } catch (e) { aviso(e.message, true); ev.submitter.disabled = false; }
    });
    el.querySelectorAll('[data-imprimir]').forEach((b) => b.addEventListener('click', () => {
      const m = propios.find((x) => x.id === b.dataset.imprimir);
      const a = de(m.tercero_id);
      comprobante({ referencia: m.referencia_documento, fecha: m.fecha, nombre: a.nombre, cedula: a.cedula, forma: m.forma_pago === 'EFECTIVO' ? 'Efectivo' : 'Transferencia', concepto: m.concepto, monto: m.monto });
    }));
    el.querySelectorAll('[data-anular]').forEach((b) => b.addEventListener('click', async () => {
      const motivo = prompt('Motivo de la anulación:');
      if (!motivo?.trim()) return;
      b.disabled = true;
      try {
        await pedir(db().rpc('anular_anticipo', { p_mov: b.dataset.anular, p_motivo: motivo.trim() }));
        aviso('Anticipo anulado.');
        await moduloAnticipos(el);
      } catch (e) { aviso(e.message, true); b.disabled = false; }
    }));
  };
})();
