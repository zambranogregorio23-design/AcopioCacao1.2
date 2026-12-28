// Traslados entre sucursales: el origen envía (sale de su bodega) y el destino confirma lo que llegó
(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => Number(v || 0).toLocaleString('es-EC', { minimumFractionDigits: 0, maximumFractionDigits: 4 });
  const fecha = (v) => (v ? new Date(v).toLocaleString('es-EC', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Guayaquil' }) : '');
  const opciones = (lista, sel) => lista.map((x) => `<option value="${esc(x.id)}" ${x.id === sel ? 'selected' : ''}>${esc(x.nombre)}</option>`).join('');
  const ESTADOS = { EN_TRANSITO: ['En camino', 'aviso'], RECIBIDO_OK: ['Recibido', 'ok'], RECIBIDO_CON_NOVEDAD: ['Recibido con diferencia', 'mal'], ANULADO: ['Anulado', ''] };

  function guia(t) {
    return ['GUÍA DE TRASLADO ' + t.numero, `Fecha: ${fecha(t.fecha)}`, '--------------------------------', `Sale de: ${t.origen}`, `Va a: ${t.destino}`,
      `Producto: ${t.producto}`, `Cantidad enviada: ${num(t.enviado)} ${t.unidad}`, t.chofer ? `Chofer: ${t.chofer}` : null, t.placa ? `Placa: ${t.placa}` : null, t.nota ? `Nota: ${t.nota}` : null,
      '--------------------------------', 'Documento interno.', '', '', '______________      ______________', '   Envía               Recibe'].filter((x) => x !== null).join('\n');
  }

  async function cargar(el) {
    const { data: d, error } = await supabaseClient.rpc('traslados_estado');
    if (error) throw new Error(error.message);
    if (!d) { el.innerHTML = '<div class="caja"><p>Tu usuario no tiene acceso a los traslados.</p></div>'; return; }
    const puede = rolUsuario !== 'consulta';
    const origenes = d.sucursales.filter((s) => !d.mia || s.id === d.mia);
    const puedeRecibir = (t) => puede && t.estado === 'EN_TRANSITO' && (!d.mia || d.mia === t.destino_id);
    const porRecibir = d.traslados.filter(puedeRecibir);

    el.innerHTML = `<div class="mod-titulo"><h2>Traslados entre sucursales</h2>${d.traslados.length ? '<button type="button" class="btn" data-excel>Exportar Excel</button>' : ''}</div>
      ${porRecibir.length ? `<div class="caja"><h3>Por recibir (${porRecibir.length})</h3>${porRecibir.map((t) => `<form class="campos" data-recibir="${t.id}" data-enviado="${t.enviado}" data-unidad="${esc(t.unidad)}">
          <p style="grid-column:1/-1"><b>${esc(t.numero)}</b> · de ${esc(t.origen)} a ${esc(t.destino)} · ${num(t.enviado)} ${esc(t.unidad)} de ${esc(t.producto)}<br><span class="suave">${fecha(t.fecha)}${t.chofer ? ' · ' + esc(t.chofer) : ''}${t.placa ? ' · ' + esc(t.placa) : ''}</span></p>
          <div><label>Cuánto llegó (${esc(t.unidad)})</label><input name="recibido" type="number" step="0.0001" min="0.0001" inputmode="decimal" placeholder="Pese y escriba" required></div>
          <div><button class="btn pri" type="submit">Confirmar recepción</button></div></form>`).join('')}</div>` : ''}
      ${puede ? (d.sucursales.length < 2 ? '<div class="caja"><p class="suave">Para trasladar producto necesita al menos dos sucursales.</p></div>' : `<form class="caja campos" data-enviar>
        <h3 style="grid-column:1/-1">Enviar producto</h3>
        <div><label>Sale de</label><select name="origen" required>${opciones(origenes, d.mia || window.miSucursal)}</select></div>
        <div><label>Va a</label><select name="destino" required></select></div>
        <div><label>Producto</label><select name="producto_id" required></select></div>
        <div><label data-rotulo>Cantidad</label><input name="cantidad" type="number" step="0.0001" min="0.0001" inputmode="decimal" required></div>
        <div><label>Chofer</label><input name="chofer" maxlength="80"></div>
        <div><label>Placa</label><input name="placa" maxlength="12"></div>
        <div><label>Nota</label><input name="nota" maxlength="200"></div>
        <p class="suave" style="grid-column:1/-1" data-resumen></p>
        <div><button class="btn pri" type="submit">Enviar traslado</button></div></form>`) : ''}
      <div class="caja"><h3>Historial</h3>${d.traslados.length ? `<div class="tabla"><table><thead><tr>${['Guía', 'Recorrido', 'Producto', 'Enviado', 'Recibido', 'Estado', ''].map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${d.traslados.map((t) => `<tr>
          <td><b>${esc(t.numero)}</b><br><span class="suave">${fecha(t.fecha)}</span></td><td>${esc(t.origen)} → ${esc(t.destino)}</td><td>${esc(t.producto)}</td>
          <td>${num(t.enviado)} ${esc(t.unidad)}</td><td>${t.recibido != null ? `${num(t.recibido)} ${esc(t.unidad)}<br><span class="suave">${fecha(t.recibido_el)}</span>` : '—'}</td>
          <td><span class="chip ${(ESTADOS[t.estado] || [])[1] || ''}">${(ESTADOS[t.estado] || [t.estado])[0]}</span>${t.motivo ? `<br><span class="suave">${esc(t.motivo)}</span>` : ''}</td>
          <td>${t.estado !== 'ANULADO' ? `<button type="button" class="btn" data-imprimir="${t.id}">Imprimir guía</button> ` : ''}${t.estado === 'EN_TRANSITO' && esAdmin() ? `<button type="button" class="btn peligro" data-anular="${t.id}">Anular</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="suave">Todavía no hay traslados.</p>'}</div>`;

    const form = el.querySelector('[data-enviar]');
    if (form) {
      const c = form.elements;
      const hay = () => d.stock.find((s) => s.bodega === c.origen.value && s.producto === c.producto_id.value);
      const resumen = () => {
        const s = hay();
        form.querySelector('[data-rotulo]').textContent = s ? `Cantidad (${s.unidad})` : 'Cantidad';
        form.querySelector('[data-resumen]').innerHTML = s
          ? `En la sucursal de origen hay <b>${num(s.cantidad)} ${esc(s.unidad)}</b>.${Number(c.cantidad.value) > Number(s.cantidad) ? ' <b>No alcanza la existencia.</b>' : ''}`
          : (c.producto_id.options.length > 1 ? 'Elija el producto.' : 'Esta sucursal no tiene producto en bodega.');
      };
      const listas = () => {
        const prod = c.producto_id.value;
        c.destino.innerHTML = '<option value="">Elija…</option>' + opciones(d.sucursales.filter((s) => s.id !== c.origen.value), c.destino.value);
        c.producto_id.innerHTML = '<option value="">Elija…</option>' + d.stock.filter((s) => s.bodega === c.origen.value).map((s) => `<option value="${esc(s.producto)}" ${s.producto === prod ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('');
        resumen();
      };
      c.origen.addEventListener('change', listas);
      c.producto_id.addEventListener('change', resumen);
      c.cantidad.addEventListener('input', resumen);
      listas();
      const solicitud = crypto.randomUUID(); // evita enviar dos veces si falla la red
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const p = Object.fromEntries(new FormData(form));
        const s = hay();
        const destino = c.destino.options[c.destino.selectedIndex].text;
        if (!confirm(`¿Enviar el traslado?\n${num(p.cantidad)} ${s?.unidad || ''} de ${s?.nombre || ''} a ${destino}.\nSale de la bodega ahora y entra al destino cuando lo confirmen.`)) return;
        ev.submitter.disabled = true;
        const res = await supabaseClient.rpc('enviar_traslado', { p: { ...p, solicitud_id: solicitud } });
        ev.submitter.disabled = false;
        if (res.error) return alert(res.error.message);
        alert(`Traslado ${res.data.numero} enviado.`);
        await cargar(el);
      });
    }
    el.querySelectorAll('[data-recibir]').forEach((f) => f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const cant = Number(new FormData(f).get('recibido'));
      const dif = Math.round((Number(f.dataset.enviado) - cant) * 10000) / 10000;
      if (!confirm(`¿Confirmar que llegaron ${num(cant)} ${f.dataset.unidad}?${dif ? `\nDiferencia con lo enviado: ${dif > 0 ? 'faltan' : 'sobran'} ${num(Math.abs(dif))} ${f.dataset.unidad}.` : ''}`)) return;
      ev.submitter.disabled = true;
      const res = await supabaseClient.rpc('recibir_traslado', { p_guia: f.dataset.recibir, p_recibido: cant });
      ev.submitter.disabled = false;
      if (res.error) return alert(res.error.message);
      alert('Traslado recibido. Ya está en la bodega.');
      await cargar(el);
    }));
    el.querySelectorAll('[data-imprimir]').forEach((b) => b.addEventListener('click', () => window.imprimirHoja(guia(d.traslados.find((t) => t.id === b.dataset.imprimir)))));
    el.querySelectorAll('[data-anular]').forEach((b) => b.addEventListener('click', async () => {
      const motivo = prompt('Motivo de la anulación (el producto vuelve a la sucursal de origen):');
      if (!motivo?.trim()) return;
      const res = await supabaseClient.rpc('anular_traslado', { p_guia: b.dataset.anular, p_motivo: motivo });
      if (res.error) return alert(res.error.message);
      await cargar(el);
    }));
    el.querySelector('[data-excel]')?.addEventListener('click', () => {
      const celda = (v) => { let t = String(v ?? ''); if (/^[=+@]/.test(t) || /^-(?![\d.])/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
      const filas = d.traslados.map((t) => [t.numero, fecha(t.fecha), t.origen, t.destino, t.producto, t.enviado, t.recibido, t.unidad, (ESTADOS[t.estado] || [t.estado])[0], fecha(t.recibido_el), t.chofer, t.placa, t.nota, t.motivo]);
      descargarCSV(`traslados_${fechaLocalEcuador()}.csv`, ['guia,fecha_envio,origen,destino,producto,enviado,recibido,unidad,estado,fecha_recepcion,chofer,placa,nota,motivo_anulacion', ...filas.map((f) => f.map(celda).join(','))].join('\n'));
    });
  }

  window.moduloTraslados = cargar;
})();
