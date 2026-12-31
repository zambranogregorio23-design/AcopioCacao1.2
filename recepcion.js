// Recepción del comprador móvil: se anota lo que entrega y se contrasta con lo que compró
(() => {
  // maracuyá se pesa en kilos, lo demás en libras
  const PRODUCTOS = ['Cacao seco', 'Cacao semiseco', 'Cacao escurrido', 'Cacao baba', 'Cacao monilla', 'Pimienta', 'Maracuyá', 'Café'];
  const unidad = (p) => (p === 'Maracuyá' ? 'kg' : 'lb');
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => Number(v || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const cuando = (v) => new Date(v).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'short', timeStyle: 'short' });
  const ESTADOS = { cuadra: ['Cuadra', 'text-green-600'], falta: ['Falta', 'text-red-600'], merma: ['Merma normal', 'text-amber-700'], sobra: ['Sobra', 'text-amber-700'] };
  let ultimo = null; // resultado recién guardado

  const tablaDetalle = (detalle) => `<div class="overflow-x-auto"><table class="w-full text-xs"><thead><tr><th class="text-left">Producto</th><th class="text-right">Compró</th><th class="text-right">Entregó</th><th class="text-right">Diferencia</th><th class="text-left pl-2">Resultado</th></tr></thead><tbody>${detalle.map((d) => {
    const [texto, clase] = ESTADOS[d.estado] || [d.estado, ''];
    const pct = d.estado === 'merma' && Number(d.comprado) ? ` ${num((-d.diferencia / d.comprado) * 100)}%` : '';
    return `<tr><td>${esc(d.producto)} (${d.unidad})</td><td class="text-right">${num(d.comprado)}</td><td class="text-right">${num(d.recibido)}</td><td class="text-right">${num(d.diferencia)}</td><td class="pl-2 ${clase}"><b>${texto}${pct}</b></td></tr>`;
  }).join('')}</tbody></table></div>`;

  // lo que la merma descontó del inventario
  const notaInventario = (ajustes) => {
    const a = ajustes || [];
    const qq = a.filter((x) => x.descontado).reduce((s, x) => s + Number(x.qq), 0);
    const no = a.filter((x) => !x.descontado);
    return (qq ? `<p class="text-xs text-amber-700 mt-1">Merma descontada del inventario: <b>${num(qq)} qq</b></p>` : '') +
      no.map((x) => `<p class="text-xs text-red-600 mt-1">No se descontó ${num(x.qq)} qq del lote ${esc(x.lote)}: ${esc(x.motivo)}. Revíselo en Bodega.</p>`).join('');
  };

  async function cargar(el) {
    const { data, error } = await supabaseClient.rpc('recepciones_estado');
    if (error) throw new Error(error.message);
    const { data: esAdmin } = await supabaseClient.rpc('es_admin');
    const compradores = data?.compradores || [];
    const historial = data?.historial || [];
    el.innerHTML = `<div class="mod-titulo"><h2>Recibir de compradores</h2></div>
      <div class="caja"><h3>Anotar lo que entrega</h3>
        ${compradores.length ? `<p class="text-xs text-gray-500 mb-2">Pese cada producto que trae y anótelo. Deje en blanco lo que no trae. Debe entregar todo lo que tiene pendiente.</p>
        <label class="text-xs block mb-2">Comprador<select data-quien><option value="">-- Elija --</option>${compradores.map((c) => `<option value="${esc(c.id)}" data-pendientes="${c.pendientes}">${esc(c.comprador)} · ${esc(c.centro || '')} · ${c.pendientes} compra(s) por entregar</option>`).join('')}</select></label>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px">${PRODUCTOS.map((p) => `<label class="text-xs">${p} (${unidad(p)})<input type="number" min="0" step="0.01" inputmode="decimal" data-peso="${p}" placeholder="0.00"></label>`).join('')}</div>
        <label class="text-xs block my-2">Observación<input type="text" maxlength="200" data-nota></label>
        <button type="button" class="btn-primary w-full py-2.5" data-guardar>Guardar recepción y comparar</button>` : '<p class="suave">Todavía no hay compradores móviles.</p>'}
      </div>
      ${ultimo ? `<div class="caja"><h3>Resultado</h3><p class="text-sm mb-2 ${ultimo.faltante ? 'text-red-600' : 'text-green-600'}"><b>${ultimo.faltante ? 'Hay faltantes' : 'Sin faltantes'}</b> · ${ultimo.compras} compra(s)</p>${tablaDetalle(ultimo.detalle)}${notaInventario(ultimo.ajustes)}<div data-evid="recepcion" data-ref="${esc(ultimo.id)}"></div></div>` : ''}
      <div class="caja"><h3>Recepciones registradas</h3>
        ${historial.length ? `<button type="button" class="btn-outline px-3 py-1 text-xs mb-2" data-excel>Excel</button>${historial.map((r) => `<div class="border-t pt-2 mt-2">
          <p class="text-sm"><b>${esc(r.comprador)}</b> <span class="text-xs text-gray-500">· ${cuando(r.fecha)} · recibió ${esc(r.recibio)}${r.centro ? ' en ' + esc(r.centro) : ''}</span>
          ${r.anulada ? `<b class="text-gray-500">Anulada: ${esc(r.motivo)}</b>` : r.faltante ? '<b class="text-red-600">Con faltante</b>' : '<b class="text-green-600">Conforme</b>'}</p>
          ${r.nota ? `<p class="text-xs text-gray-500">${esc(r.nota)}</p>` : ''}${tablaDetalle(r.detalle)}${r.anulada ? '' : notaInventario(r.ajustes)}
          <button type="button" class="btn-outline px-3 py-1 text-xs mt-1" data-fotos="${esc(r.id)}">📷 Fotos</button>
          ${esAdmin && !r.anulada ? `<button type="button" class="btn-outline px-3 py-1 text-xs mt-1" data-anular="${esc(r.id)}">Anular</button>` : ''}</div>`).join('')}` : '<p class="suave">Sin recepciones.</p>'}
      </div>`;

    window.evidencia?.pintar(el);
    el.querySelectorAll('[data-fotos]').forEach((b) => b.addEventListener('click', () => window.evidencia.abrir(b, 'recepcion', b.dataset.fotos)));
    el.querySelector('[data-guardar]')?.addEventListener('click', async (ev) => {
      const quien = el.querySelector('[data-quien]').value;
      if (!quien) return alert('Elija el comprador.');
      const pesos = {};
      for (const i of el.querySelectorAll('[data-peso]')) {
        if (i.validity.badInput || Number(i.value) < 0) return alert('Revise los pesos.');
        if (Number(i.value) > 0) pesos[i.dataset.peso] = Number(i.value).toFixed(3);
      }
      const lista = Object.entries(pesos).map(([p, v]) => `${p}: ${num(v)} ${unidad(p)}`).join('\n') || 'Nada';
      if (!confirm(`¿Guardar lo recibido?\n${lista}`)) return;
      ev.target.disabled = true;
      const res = await supabaseClient.rpc('recibir_comprador', { p_comprador: quien, p_pesos: pesos, p_nota: el.querySelector('[data-nota]').value });
      ev.target.disabled = false;
      if (res.error) return alert(res.error.message);
      ultimo = res.data;
      await cargar(el);
    });
    el.querySelectorAll('[data-anular]').forEach((b) => b.addEventListener('click', async () => {
      const motivo = prompt('Motivo de la anulación:');
      if (!motivo?.trim()) return;
      const res = await supabaseClient.rpc('anular_recepcion', { p_id: b.dataset.anular, p_motivo: motivo });
      if (res.error) return alert(res.error.message);
      ultimo = null;
      await cargar(el);
    }));
    el.querySelector('[data-excel]')?.addEventListener('click', () => {
      const celda = (v) => { let t = String(v ?? ''); if (/^[=+@]/.test(t) || /^-(?![\d.])/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
      const filas = historial.flatMap((r) => r.detalle.map((d) => [fechaLocalEcuador(new Date(r.fecha)), r.comprador, r.recibio, r.centro, d.producto, d.unidad, d.comprado, d.recibido, d.diferencia, ESTADOS[d.estado]?.[0], r.anulada ? 'anulada' : 'vigente', r.nota]));
      descargarCSV(`recepciones_${fechaLocalEcuador()}.csv`, ['fecha,comprador,recibio,centro,producto,unidad,comprado,entregado,diferencia,resultado,estado,observacion', ...filas.map((f) => f.map(celda).join(','))].join('\n'));
    });
  }

  window.moduloRecepcion = cargar;
})();
