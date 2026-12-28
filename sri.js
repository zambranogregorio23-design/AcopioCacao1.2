// Facturación SRI: datos del contribuyente, puntos de emisión por centro, facturas y liquidaciones de compra
(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (v) => '$' + Number(v || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dia = (v) => String(v).slice(0, 10).split('-').reverse().join('/');
  const TIPOS = { '01': 'Factura', '03': 'Liquidación de compra', '07': 'Comprobante de retención' };
  let consultado = false; // los "en revisión" se consultan solos una vez al abrir
  const ESTADOS = { GENERADO: ['Sin enviar', 'aviso'], RECIBIDO: ['En revisión del SRI', 'aviso'], AUTORIZADO: ['Autorizado', 'ok'], DEVUELTO: ['Devuelto', 'mal'], NO_AUTORIZADO: ['No autorizado', 'mal'], ANULADO: ['Anulado', ''] };

  async function emitir(tipo, origen) {
    const { data, error } = await supabaseClient.functions.invoke('sri-emitir', { body: { tipo, origen } });
    if (error) throw new Error((await error.context?.json?.().catch(() => null))?.error || error.message);
    return data;
  }

  // emite y, si es una liquidación autorizada con retención, emite enseguida la retención
  async function emitirCompleto(tipo, origen, conRetencion) {
    const r = await emitir(tipo, origen);
    if (tipo !== '03' || r.estado !== 'AUTORIZADO' || !conRetencion) return r;
    try {
      const ret = await emitir('07', origen);
      return { ...r, retencion: ret.estado === 'AUTORIZADO' ? 'Retención autorizada.' : `Retención: ${ret.mensajes || ret.estado}` };
    } catch (e) {
      return { ...r, retencion: `La retención quedó pendiente: ${e.message}` };
    }
  }

  // texto para imprimir: toma el detalle del XML firmado
  function resumen(k, c, xml) {
    const x = xml ? new DOMParser().parseFromString(xml, 'application/xml') : null;
    const v = (n, nombre) => n?.getElementsByTagName(nombre)[0]?.textContent || '';
    const todos = (nombre) => [...(x?.getElementsByTagName(nombre) || [])];
    const lineas = k.tipo === '07'
      ? todos('retencion').map((r) => `Retención ${v(r, 'porcentajeRetener')}% (cód. ${v(r, 'codigoRetencion')})\n  Base ${usd(v(r, 'baseImponible'))}  Retenido ${usd(v(r, 'valorRetenido'))}`)
      : todos('detalle').map((d) => `${v(d, 'descripcion')}\n  ${Number(v(d, 'cantidad')).toLocaleString('es-EC', { maximumFractionDigits: 4 })} ${v(d, 'unidadMedida')} x ${usd(v(d, 'precioUnitario'))} = ${usd(v(d, 'precioTotalSinImpuesto'))}`);
    return [c.razon_social, `RUC ${c.ruc}`, c.direccion_matriz, '--------------------------------', `${TIPOS[k.tipo].toUpperCase()}`, `No. ${k.numero}`, k.sucursal, `Fecha: ${dia(k.fecha_emision)}`,
      `${k.tipo === '01' ? 'Cliente' : 'Proveedor'}: ${k.nombre}`, `Identificación: ${k.identificacion}`, '--------------------------------', ...lineas, '--------------------------------',
      `${k.tipo === '07' ? 'TOTAL RETENIDO' : 'TOTAL'}: ${usd(k.total)}`, `Ambiente: ${k.ambiente === 2 ? 'PRODUCCIÓN' : 'PRUEBAS (sin validez tributaria)'}`, `Autorizado: ${k.autorizado_en || ''}`, 'Clave de acceso / autorización:', k.clave_acceso].join('\n');
  }

  async function cargar(el) {
    const { data: d, error } = await supabaseClient.rpc('sri_estado');
    if (error) throw new Error(error.message);
    if (!d) { el.innerHTML = '<div class="caja"><p>Tu usuario no tiene acceso a la facturación.</p></div>'; return; }
    const c = d.config || d.sugerido || {};
    const admin = esAdmin();
    const puede = rolUsuario !== 'consulta';
    const conPunto = d.sucursales.filter((s) => s.punto);
    const listo = d.firma?.vigente && d.config;
    const paso = (ok, texto) => `<div class="fila"><span>${texto}</span><span class="chip ${ok ? 'ok' : 'aviso'}">${ok ? 'Listo' : 'Falta'}</span></div>`;
    const campo = (rotulo, nombre, valor, extra = '') => `<div><label>${rotulo}</label><input name="${nombre}" value="${esc(valor)}" ${extra}></div>`;
    const sino = (rotulo, nombre, valor) => `<div><label>${rotulo}</label><select name="${nombre}"><option value="false">No</option><option value="true" ${valor ? 'selected' : ''}>Sí</option></select></div>`;

    const idMala = (x, tipo) => (tipo === '03' ? !/^\d{10}$/.test(x.identificacion) : tipo === '01' && !/^(\d{10}|\d{13})$/.test(x.identificacion));
    const pendientes = (titulo, tipo, lista, vacio) => `<div class="caja"><h3>${titulo} (${lista.length})</h3>${puede && listo && lista.length > 1 ? `<button type="button" class="btn" data-todas="${tipo}">Emitir todas</button>` : ''}${lista.length ? `<div class="tabla"><table><thead><tr><th>Documento</th><th>${tipo === '03' ? 'Agricultor' : 'Cliente'}</th><th>Total</th><th></th></tr></thead><tbody>${lista.map((x) => `<tr>
        <td><b>${esc(x.numero)}</b><br><span class="suave">${dia(x.fecha)} · ${esc(x.sucursal)}</span></td><td>${esc(x.nombre)}<br><span class="suave">${esc(x.identificacion)}</span>${idMala(x, tipo) ? '<br><span class="chip mal">Revise la identificación</span>' : ''}</td>
        <td>${usd(x.total)}${Number(x.retencion) ? `<br><span class="suave">Retención ${usd(x.retencion)}</span>` : ''}</td>
        <td>${puede ? `<button type="button" class="btn pri" data-emitir="${tipo}" data-origen="${x.id}" ${listo ? '' : 'disabled'}>Emitir</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<p class="suave">${vacio}</p>`}</div>`;

    el.innerHTML = `<div class="mod-titulo"><h2>Facturación SRI</h2></div>
      ${d.config && c.ambiente !== 2 ? '<div class="caja"><p><span class="chip aviso">Ambiente de PRUEBAS</span> Lo que emita aquí no tiene validez tributaria.</p></div>' : ''}
      ${listo ? '' : `<div class="caja"><h3>Para empezar a emitir</h3>
        ${paso(d.firma?.vigente, d.firma ? `Firma electrónica de ${esc(d.firma.titular)}${d.firma.vigente ? '' : ' (vencida)'}` : '1. Suba la firma electrónica')}
        ${paso(!!d.config, '2. Revise el RUC y la dirección y pulse Activar')}
        ${admin && !d.firma?.vigente ? '<button type="button" class="btn pri" data-ir="tabFirma">Subir la firma</button>' : ''}</div>`}
      ${admin ? `<details class="caja" ${d.config ? '' : 'open'}><summary><b>${d.config ? 'Datos del contribuyente' : 'Activar la facturación'}</b></summary>${d.config ? '' : '<p class="suave">Se llenó con lo que hay en la firma y en la app. Revise que coincida con su RUC.</p>'}<form class="campos" data-config>
        ${campo('RUC', 'ruc', c.ruc, 'required inputmode="numeric" pattern="\\d{13}" maxlength="13"')}
        ${campo('Razón social (como en el RUC)', 'razon_social', c.razon_social, 'required')}
        ${campo('Nombre comercial', 'nombre_comercial', c.nombre_comercial)}
        ${campo('Dirección matriz', 'direccion_matriz', c.direccion_matriz, 'required')}
        ${sino('Obligado a llevar contabilidad', 'obligado_contabilidad', c.obligado_contabilidad)}
        ${sino('Régimen RIMPE', 'rimpe', c.rimpe)}
        ${campo('Contribuyente especial (resolución, si aplica)', 'contribuyente_especial', c.contribuyente_especial)}
        ${campo('Agente de retención (resolución, si aplica)', 'agente_retencion', c.agente_retencion)}
        ${campo('Código de retención (vacío = automático)', 'codigo_retencion', c.codigo_retencion, 'maxlength="5" placeholder="Automático"')}
        <div><label>Ambiente</label><select name="ambiente"><option value="1">Pruebas</option><option value="2" ${c.ambiente === 2 ? 'selected' : ''}>Producción (válido ante el SRI)</option></select></div>
        <div><button class="btn pri" type="submit">${d.config ? 'Guardar datos' : 'Activar facturación'}</button></div></form></details>
      ${d.config ? `<details class="caja"><summary><b>Puntos de emisión por sucursal (${conPunto.length} de ${d.sucursales.length})</b></summary>
        <p class="suave">Use los códigos de establecimiento que aparecen en su RUC. El "siguiente número" es el que sigue al último que ya emitió con otro sistema.</p>
        ${d.sucursales.map((s) => { const p = s.punto || {}; return `<form class="campos" data-punto="${s.id}"><h3 style="grid-column:1/-1">${esc(s.nombre)}</h3>
          ${campo('Establecimiento', 'establecimiento', p.establecimiento, 'required maxlength="3" inputmode="numeric" placeholder="001"')}
          ${campo('Punto de emisión', 'punto', p.punto, 'required maxlength="3" inputmode="numeric" placeholder="001"')}
          ${campo('Dirección del establecimiento', 'direccion', p.direccion, 'required')}
          ${campo('Siguiente factura', 'sec_factura', p.sec_factura || 1, 'type="number" min="1" required')}
          ${campo('Siguiente liquidación', 'sec_liquidacion', p.sec_liquidacion || 1, 'type="number" min="1" required')}
          ${campo('Siguiente retención', 'sec_retencion', p.sec_retencion || 1, 'type="number" min="1" required')}
          <div><button class="btn" type="submit">Guardar</button></div></form>`; }).join('')}</details>` : ''}` : ''}
      ${pendientes('Liquidaciones de compra por emitir', '03', d.compras, 'No hay compras sin factura pendientes.')}
      ${d.compras.some((x) => Number(x.retencion)) ? '<p class="suave">Si la compra tiene retención, el comprobante de retención se emite solo al autorizarse la liquidación.</p>' : ''}
      ${d.retenciones?.length ? pendientes('Retenciones por emitir', '07', d.retenciones, '') : ''}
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
      alert(d.config ? 'Datos guardados.' : 'Facturación activada. Revise en "Puntos de emisión" que los códigos coincidan con su RUC.');
      await cargar(el);
    });
    el.querySelectorAll('[data-punto]').forEach((f) => f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const { error: e } = await supabaseClient.rpc('sri_guardar_punto', { p: { ...Object.fromEntries(new FormData(f)), bodega_id: f.dataset.punto } });
      if (e) return alert(e.message);
      alert('Punto de emisión guardado.');
      await cargar(el);
    }));
    const conRetencion = (origen) => Number(d.compras.find((x) => x.id === origen)?.retencion) > 0 || d.comprobantes.some((k) => k.tipo === '03' && k.origen_id === origen && !d.comprobantes.some((q) => q.tipo === '07' && q.origen_id === origen));
    const sinRed = () => navigator.onLine === false && (alert('Sin conexión: para emitir necesita Internet.'), true);
    el.querySelectorAll('[data-emitir]').forEach((b) => b.addEventListener('click', async () => {
      if (sinRed()) return;
      const texto = b.textContent;
      if (texto === 'Emitir' && !confirm(`¿Emitir ${TIPOS[b.dataset.emitir].toLowerCase()} y enviar al SRI?${c.ambiente === 2 ? '' : '\n(Ambiente de pruebas)'}`)) return;
      b.disabled = true;
      b.textContent = 'Enviando…';
      try {
        const r = await emitirCompleto(b.dataset.emitir, b.dataset.origen, conRetencion(b.dataset.origen));
        alert([r.estado === 'AUTORIZADO' ? 'Comprobante autorizado por el SRI.' : `${ESTADOS[r.estado][0]}. ${r.mensajes || ''}`, r.retencion].filter(Boolean).join('\n'));
      } catch (e) {
        alert(e.message);
      }
      await cargar(el);
    }));
    el.querySelectorAll('[data-todas]').forEach((b) => b.addEventListener('click', async () => {
      if (sinRed()) return;
      const tipo = b.dataset.todas;
      const lista = { '01': d.ventas, '03': d.compras, '07': d.retenciones }[tipo];
      if (!confirm(`¿Emitir ${lista.length} documentos y enviarlos al SRI?${c.ambiente === 2 ? '' : '\n(Ambiente de pruebas)'}`)) return;
      el.querySelectorAll('[data-todas], [data-emitir]').forEach((x) => { x.disabled = true; });
      let bien = 0;
      const fallos = [];
      for (const [i, x] of lista.entries()) {
        b.textContent = `Enviando ${i + 1} de ${lista.length}…`;
        try {
          const r = await emitirCompleto(tipo, x.id, Number(x.retencion) > 0);
          if (r.estado === 'AUTORIZADO') bien++; else fallos.push(`${x.numero}: ${r.mensajes || r.estado}`);
        } catch (e) {
          fallos.push(`${x.numero}: ${e.message}`);
          if (/SRI|firma|licencia|contribuyente/i.test(e.message)) break; // no insistir si el problema es general
        }
      }
      alert([`${bien} autorizado(s).`, ...fallos.slice(0, 5)].join('\n'));
      await cargar(el);
    }));
    const xmlDe = async (id) => {
      const { data, error: e } = await supabaseClient.rpc('sri_xml', { p_id: id });
      if (e || !data) { alert(e?.message || 'No hay XML.'); return null; }
      return data;
    };
    el.querySelectorAll('[data-imprimir]').forEach((b) => b.addEventListener('click', async () => {
      const xml = await xmlDe(b.dataset.imprimir);
      if (xml) window.imprimirHoja(resumen(d.comprobantes.find((k) => k.id === b.dataset.imprimir), c, xml));
    }));
    el.querySelectorAll('[data-xml]').forEach((b) => b.addEventListener('click', async () => {
      const data = await xmlDe(b.dataset.xml);
      if (!data) return;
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

    const enRevision = d.comprobantes.filter((k) => k.estado === 'RECIBIDO').slice(0, 3);
    if (!consultado && puede && enRevision.length && navigator.onLine !== false) {
      consultado = true;
      Promise.allSettled(enRevision.map((k) => emitir(k.tipo, k.origen_id))).then((rs) => { if (rs.some((x) => x.value?.estado && x.value.estado !== 'RECIBIDO')) cargar(el); });
    }
  }

  window.moduloSri = cargar;
})();
