// Facturación SRI: datos del contribuyente, puntos de emisión por centro, facturas y liquidaciones de compra
(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (v) => '$' + Number(v || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dia = (v) => String(v).slice(0, 10).split('-').reverse().join('/');
  const TIPOS = { '01': 'Factura', '03': 'Liquidación de compra' };
  const ESTADOS = { GENERADO: ['Sin enviar', 'aviso'], RECIBIDO: ['En revisión del SRI', 'aviso'], AUTORIZADO: ['Autorizado', 'ok'], DEVUELTO: ['Devuelto', 'mal'], NO_AUTORIZADO: ['No autorizado', 'mal'], ANULADO: ['Anulado', ''] };

  async function emitir(tipo, origen) {
    const { data, error } = await supabaseClient.functions.invoke('sri-emitir', { body: { tipo, origen } });
    if (error) throw new Error((await error.context?.json?.().catch(() => null))?.error || error.message);
    return data;
  }

  function resumen(k, c) {
    return [c.razon_social, `RUC ${c.ruc}`, '--------------------------------', `${TIPOS[k.tipo].toUpperCase()} ${k.numero}`, k.sucursal, `Fecha: ${dia(k.fecha_emision)}`,
      `${k.tipo === '03' ? 'Proveedor' : 'Cliente'}: ${k.nombre}`, `Identificación: ${k.identificacion}`, `TOTAL: ${usd(k.total)}`, '--------------------------------',
      `Ambiente: ${k.ambiente === 2 ? 'PRODUCCIÓN' : 'PRUEBAS (sin validez tributaria)'}`, `Autorizado: ${k.autorizado_en || ''}`, 'Clave de acceso / autorización:', k.clave_acceso].join('\n');
  }

  async function cargar(el) {
    const { data: d, error } = await supabaseClient.rpc('sri_estado');
    if (error) throw new Error(error.message);
    if (!d) { el.innerHTML = '<div class="caja"><p>Tu usuario no tiene acceso a la facturación.</p></div>'; return; }
    const c = d.config || {};
    const admin = esAdmin();
    const puede = rolUsuario !== 'consulta';
    const conPunto = d.sucursales.filter((s) => s.punto);
    const listo = d.firma?.vigente && d.config && conPunto.length;
    const paso = (ok, texto) => `<div class="fila"><span>${texto}</span><span class="chip ${ok ? 'ok' : 'aviso'}">${ok ? 'Listo' : 'Falta'}</span></div>`;
    const campo = (rotulo, nombre, valor, extra = '') => `<div><label>${rotulo}</label><input name="${nombre}" value="${esc(valor)}" ${extra}></div>`;
    const sino = (rotulo, nombre, valor) => `<div><label>${rotulo}</label><select name="${nombre}"><option value="false">No</option><option value="true" ${valor ? 'selected' : ''}>Sí</option></select></div>`;

    const pendientes = (titulo, tipo, lista, vacio) => `<div class="caja"><h3>${titulo} (${lista.length})</h3>${lista.length ? `<div class="tabla"><table><thead><tr><th>Documento</th><th>${tipo === '03' ? 'Agricultor' : 'Cliente'}</th><th>Total</th><th></th></tr></thead><tbody>${lista.map((x) => `<tr>
        <td><b>${esc(x.numero)}</b><br><span class="suave">${dia(x.fecha)} · ${esc(x.sucursal)}</span></td><td>${esc(x.nombre)}<br><span class="suave">${esc(x.identificacion)}</span></td>
        <td>${usd(x.total)}${Number(x.retencion) ? `<br><span class="suave">Retención ${usd(x.retencion)}</span>` : ''}</td>
        <td>${puede ? `<button type="button" class="btn pri" data-emitir="${tipo}" data-origen="${x.id}" ${listo ? '' : 'disabled'}>Emitir</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<p class="suave">${vacio}</p>`}</div>`;

    el.innerHTML = `<div class="mod-titulo"><h2>Facturación SRI</h2></div>
      ${d.config && c.ambiente !== 2 ? '<div class="caja"><p><span class="chip aviso">Ambiente de PRUEBAS</span> Lo que emita aquí no tiene validez tributaria.</p></div>' : ''}
      <div class="caja"><h3>Para empezar a emitir</h3>
        ${paso(d.firma?.vigente, d.firma ? `Firma electrónica de ${esc(d.firma.titular)}${d.firma.vigente ? '' : ' (vencida)'}` : 'Firma electrónica')}
        ${paso(!!d.config, 'Datos del contribuyente (RUC y dirección)')}
        ${paso(conPunto.length > 0, `Punto de emisión por sucursal (${conPunto.length} de ${d.sucursales.length})`)}
        ${admin && !d.firma?.vigente ? '<button type="button" class="btn" data-ir="tabFirma">Subir la firma</button>' : ''}</div>
      ${admin ? `<details class="caja" ${d.config ? '' : 'open'}><summary><b>Datos del contribuyente</b></summary><form class="campos" data-config>
        ${campo('RUC', 'ruc', c.ruc, 'required inputmode="numeric" pattern="\\d{13}" maxlength="13"')}
        ${campo('Razón social (como en el RUC)', 'razon_social', c.razon_social, 'required')}
        ${campo('Nombre comercial', 'nombre_comercial', c.nombre_comercial)}
        ${campo('Dirección matriz', 'direccion_matriz', c.direccion_matriz, 'required')}
        ${sino('Obligado a llevar contabilidad', 'obligado_contabilidad', c.obligado_contabilidad)}
        ${sino('Régimen RIMPE', 'rimpe', c.rimpe)}
        ${campo('Contribuyente especial (resolución, si aplica)', 'contribuyente_especial', c.contribuyente_especial)}
        ${campo('Agente de retención (resolución, si aplica)', 'agente_retencion', c.agente_retencion)}
        <div><label>Ambiente</label><select name="ambiente"><option value="1">Pruebas</option><option value="2" ${c.ambiente === 2 ? 'selected' : ''}>Producción (válido ante el SRI)</option></select></div>
        <div><button class="btn pri" type="submit">Guardar datos</button></div></form></details>
      <details class="caja" ${d.config && !conPunto.length ? 'open' : ''}><summary><b>Puntos de emisión por sucursal</b></summary>
        <p class="suave">Use los códigos de establecimiento que aparecen en su RUC. El "siguiente número" es el que sigue al último que ya emitió con otro sistema.</p>
        ${d.sucursales.map((s) => { const p = s.punto || {}; return `<form class="campos" data-punto="${s.id}"><h3 style="grid-column:1/-1">${esc(s.nombre)}</h3>
          ${campo('Establecimiento', 'establecimiento', p.establecimiento, 'required maxlength="3" inputmode="numeric" placeholder="001"')}
          ${campo('Punto de emisión', 'punto', p.punto, 'required maxlength="3" inputmode="numeric" placeholder="001"')}
          ${campo('Dirección del establecimiento', 'direccion', p.direccion, 'required')}
          ${campo('Siguiente factura', 'sec_factura', p.sec_factura || 1, 'type="number" min="1" required')}
          ${campo('Siguiente liquidación', 'sec_liquidacion', p.sec_liquidacion || 1, 'type="number" min="1" required')}
          <div><button class="btn" type="submit">Guardar</button></div></form>`; }).join('')}</details>` : ''}
      ${pendientes('Liquidaciones de compra por emitir', '03', d.compras, 'No hay compras sin factura pendientes.')}
      ${d.compras.some((x) => Number(x.retencion)) ? '<p class="suave">El comprobante de retención todavía no se emite desde aquí: emítalo en SRI en línea.</p>' : ''}
      ${pendientes('Facturas de ventas locales por emitir', '01', d.ventas, 'No hay ventas locales pendientes de facturar.')}
      <div class="caja"><h3>Comprobantes</h3>${d.comprobantes.length ? `<div class="tabla"><table><thead><tr><th>Comprobante</th><th>A nombre de</th><th>Total</th><th>Estado</th><th></th></tr></thead><tbody>${d.comprobantes.map((k) => `<tr>
          <td><b>${TIPOS[k.tipo]}</b><br>${esc(k.numero)}<br><span class="suave">${dia(k.fecha_emision)} · ${esc(k.sucursal)}${k.ambiente === 2 ? '' : ' · prueba'}</span></td><td>${esc(k.nombre)}</td><td>${usd(k.total)}</td>
          <td><span class="chip ${ESTADOS[k.estado][1]}">${ESTADOS[k.estado][0]}</span>${k.mensajes ? `<br><span class="suave">${esc(k.mensajes)}</span>` : ''}</td>
          <td>${puede && !['AUTORIZADO', 'ANULADO'].includes(k.estado) ? `<button type="button" class="btn" data-emitir="${k.tipo}" data-origen="${k.origen_id}">${k.estado === 'RECIBIDO' ? 'Consultar' : 'Reintentar'}</button> ` : ''}
            ${k.estado === 'AUTORIZADO' ? `<button type="button" class="btn" data-imprimir="${k.id}">Imprimir</button> ` : ''}${k.clave_acceso ? `<button type="button" class="btn" data-xml="${k.id}">XML</button> ` : ''}
            ${admin && k.estado === 'AUTORIZADO' ? `<button type="button" class="btn peligro" data-anulado="${k.id}">Marcar anulado</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="suave">Todavía no hay comprobantes.</p>'}</div>`;

    el.querySelector('[data-config]')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const p = Object.fromEntries(new FormData(ev.target));
      if (p.ambiente === '2' && c.ambiente !== 2 && !confirm('En PRODUCCIÓN los comprobantes son reales y tienen validez ante el SRI. Cambie solo si las pruebas ya salieron autorizadas. ¿Continuar?')) return;
      const { error: e } = await supabaseClient.rpc('sri_guardar_config', { p });
      if (e) return alert(e.message);
      alert('Datos guardados.');
      await cargar(el);
    });
    el.querySelectorAll('[data-punto]').forEach((f) => f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const { error: e } = await supabaseClient.rpc('sri_guardar_punto', { p: { ...Object.fromEntries(new FormData(f)), bodega_id: f.dataset.punto } });
      if (e) return alert(e.message);
      alert('Punto de emisión guardado.');
      await cargar(el);
    }));
    el.querySelectorAll('[data-emitir]').forEach((b) => b.addEventListener('click', async () => {
      if (navigator.onLine === false) return alert('Sin conexión: para emitir necesita Internet.');
      const texto = b.textContent;
      if (texto === 'Emitir' && !confirm(`¿Emitir ${TIPOS[b.dataset.emitir].toLowerCase()} y enviarla al SRI?${c.ambiente === 2 ? '' : '\n(Ambiente de pruebas)'}`)) return;
      b.disabled = true;
      b.textContent = 'Enviando…';
      try {
        const r = await emitir(b.dataset.emitir, b.dataset.origen);
        alert(r.estado === 'AUTORIZADO' ? 'Comprobante autorizado por el SRI.' : `${ESTADOS[r.estado][0]}. ${r.mensajes || ''}`);
      } catch (e) {
        alert(e.message);
      }
      await cargar(el);
    }));
    el.querySelectorAll('[data-imprimir]').forEach((b) => b.addEventListener('click', () => window.imprimirHoja(resumen(d.comprobantes.find((k) => k.id === b.dataset.imprimir), c))));
    el.querySelectorAll('[data-xml]').forEach((b) => b.addEventListener('click', async () => {
      const { data, error: e } = await supabaseClient.rpc('sri_xml', { p_id: b.dataset.xml });
      if (e || !data) return alert(e?.message || 'No hay XML.');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type: 'application/xml' }));
      a.download = `${d.comprobantes.find((k) => k.id === b.dataset.xml).clave_acceso}.xml`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }));
    el.querySelectorAll('[data-anulado]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Primero anule el comprobante en SRI en línea. Esto solo lo marca como anulado en la app. ¿Ya lo anuló en el SRI?')) return;
      const { error: e } = await supabaseClient.rpc('sri_marcar_anulado', { p_id: b.dataset.anulado });
      if (e) return alert(e.message);
      await cargar(el);
    }));
  }

  window.moduloSri = cargar;
})();
