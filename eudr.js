// EUDR: estado de conformidad, expediente de la finca y expediente del embarque a la Unión Europea.
(function () {
  'use strict';

  const db = () => supabaseClient;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 2) => Number(v || 0).toLocaleString('es-EC', { maximumFractionDigits: d });
  const chip = (t, c) => `<span class="chip ${c}">${esc(t)}</span>`;
  const TIPOS = { tenencia: 'Tenencia de la tierra (escritura, título, arriendo)', declaracion_legalidad: 'Declaración de legalidad firmada', consentimiento: 'Consentimiento de datos firmado', deforestacion: 'Evidencia de la revisión de deforestación (mapa)', certificado: 'Certificado (orgánico, comercio justo…)', otro: 'Otro respaldo' };
  const dia = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '—');

  async function pedir(consulta) {
    const { data, error } = await consulta;
    if (error) throw new Error(error.message);
    return data;
  }
  function aviso(texto, mal) {
    const a = document.getElementById('modAviso');
    if (!a) return;
    a.textContent = texto;
    a.className = mal ? 'mal' : '';
    setTimeout(() => { if (a.textContent === texto) a.textContent = ''; }, 9000);
  }
  async function hacer(boton, fn) {
    if (navigator.onLine === false) return aviso('Sin conexión: esta acción necesita Internet.', true);
    if (boton) boton.disabled = true;
    try { await fn(); } catch (e) { aviso(e.message, true); } finally { if (boton) boton.disabled = false; }
  }
  const mapa = async (nombre, clave) => {
    const { data, error } = await db().rpc(nombre);
    return error ? null : Object.fromEntries((data || []).map((x) => [x[clave], x]));
  };
  const conforme = (falta) => (falta && !falta.length ? chip('Conforme EUDR', 'ok') : chip('No conforme EUDR', 'mal'));

  // ---------- expediente de la finca ----------
  function declaracion(f) {
    const hoja = `<h2>Declaración del productor y consentimiento</h2>
      <p>Yo, <b>${esc(f.nombre)}</b>, con cédula <b>${esc(f.cedula || '________')}</b>, responsable de la finca <b>${esc(f.codigo_finca)}</b> (${f.hectareas ? num(f.hectareas) + ' ha' : '____ ha'}; ubicación ${esc(f.gps || '________________')}), declaro que:</p>
      <ol><li>Tengo derecho a usar y cultivar este terreno.</li>
      <li>En la finca no se ha talado ni convertido bosque después del 31 de diciembre de 2020.</li>
      <li>La producción respeta las leyes ambientales y forestales del Ecuador.</li>
      <li>No empleo trabajo infantil ni forzoso, y respeto los derechos laborales y humanos.</li>
      <li>No afecto derechos de pueblos o comunidades sin su consentimiento libre, previo e informado.</li>
      <li>Cumplo mis obligaciones tributarias, y el producto que entrego proviene de esta finca.</li></ol>
      <p><b>Consentimiento de datos:</b> autorizo que mi nombre, cédula, código de finca y ubicación se guarden al menos cinco años y se entreguen a los compradores y a las autoridades de Ecuador y de la Unión Europea para demostrar el origen del producto.</p>
      <p style="margin-top:48px">Firma: ______________________ &nbsp;&nbsp; Fecha: ____ / ____ / ______</p>`;
    const w = window.open('', '_blank');
    if (!w) return aviso('Permita las ventanas emergentes para imprimir.', true);
    w.document.write(`<!doctype html><meta charset="utf-8"><body style="font:14px sans-serif;margin:32px">${hoja}`);
    w.document.close();
    w.print();
  }

  async function finca(zona, f, { recargar }) {
    const [todas, documentos] = await Promise.all([
      mapa('eudr_fincas', 'id'),
      pedir(db().from('finca_documentos').select('*').eq('tercero_id', f.id).eq('anulado', false).order('creado_en')),
    ]);
    const falta = todas?.[f.id]?.faltas;
    const puede = window.puedeCampo();
    zona.innerHTML = `<h3 style="margin-top:16px">Expediente EUDR</h3>
      <p>${falta ? conforme(falta) : chip('Sin conexión', 'aviso')} ${falta?.length ? `<span class="suave">Falta: ${esc(falta.join(', '))}.</span>` : ''}</p>
      ${documentos.map((d) => `<div class="fila"><span>${esc(TIPOS[d.tipo])}${d.numero ? ' · N.º ' + esc(d.numero) : ''}${d.vence ? ' · vence ' + dia(d.vence) : ''}</span>
        <span><button type="button" class="btn" data-ver="${esc(d.archivo)}">Ver</button>${esAdmin() ? ` <button type="button" class="btn peligro" data-anular="${esc(d.id)}">Anular</button>` : ''}</span></div>`).join('') || '<p class="suave">Sin documentos.</p>'}
      ${puede ? `<form class="campos" style="margin-top:8px">
        <div><label>Documento</label><select name="tipo">${Object.entries(TIPOS).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></div>
        <div><label>Número (opcional)</label><input name="numero"></div>
        <div><label>Vence (opcional)</label><input name="vence" type="date"></div>
        <div><label>Archivo (PDF o foto)</label><input name="archivo" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required></div>
        <div><button class="btn pri" type="submit">Subir documento</button></div></form>` : ''}
      <div class="filtros" style="margin-top:8px"><button type="button" class="btn" data-declaracion>Imprimir declaración y consentimiento</button></div>
      <p class="suave">Imprima la declaración, hágala firmar, tómele una foto y súbala dos veces: como declaración y como consentimiento. Pida a un abogado que revise el texto.</p>`;
    zona.querySelector('[data-declaracion]').addEventListener('click', () => declaracion(f));
    zona.querySelectorAll('[data-ver]').forEach((b) => b.addEventListener('click', () => hacer(b, async () => {
      const { data, error } = await db().storage.from('expedientes').createSignedUrl(b.dataset.ver, 600);
      if (error) throw new Error(error.message);
      window.open(data.signedUrl, '_blank', 'noopener');
    })));
    zona.querySelectorAll('[data-anular]').forEach((b) => b.addEventListener('click', () => {
      if (!confirm('El documento se marcará como anulado; no se borra. ¿Continuar?')) return;
      hacer(b, async () => { await pedir(db().from('finca_documentos').update({ anulado: true }).eq('id', b.dataset.anular)); await recargar(); });
    }));
    zona.querySelector('form')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const d = new FormData(ev.target);
      const archivo = d.get('archivo');
      if (!archivo || !archivo.size) return aviso('Elija el archivo.', true);
      if (archivo.size > 10 * 1024 * 1024) return aviso('El archivo pesa más de 10 MB.', true);
      hacer(ev.submitter, async () => {
        const empresa = await pedir(db().rpc('mi_empresa'));
        const ext = (archivo.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
        const ruta = `${empresa}/${f.id}/${d.get('tipo')}_${Date.now()}.${ext}`;
        const { error } = await db().storage.from('expedientes').upload(ruta, archivo, { contentType: archivo.type });
        if (error) throw new Error(error.message);
        await pedir(db().from('finca_documentos').insert([{ tercero_id: f.id, tipo: d.get('tipo'), archivo: ruta, numero: d.get('numero') || null, vence: d.get('vence') || null }]));
        aviso('Documento guardado.');
        await recargar();
      });
    });
  }

  // ---------- expediente del embarque ----------
  function filasHoja(p) {
    return p.lineas.map((l) => ({
      embarque: p.embarque.codigo, exportador: p.exportador.nombre, exportador_ruc: p.exportador.ruc, exportador_direccion: p.exportador.direccion, exportador_correo: p.exportador.correo,
      importador: p.importador.nombre, importador_direccion: p.importador.direccion, importador_correo: p.importador.correo, importador_eori: p.importador.eori,
      pais_produccion: p.embarque.pais_produccion, lote: l.lote, producto: l.producto, codigo_sa: l.codigo_sa, especie: l.especie, kg_netos: l.kg_netos, quintales: l.quintales,
      cosecha_desde: l.cosecha_desde, cosecha_hasta: l.cosecha_hasta, fecha_compra: l.compra,
      codigo_finca: l.finca?.codigo, agricultor: l.finca?.nombre, cedula: l.finca?.cedula, hectareas: l.finca?.hectareas, codigo_guia: l.finca?.codigo_guia,
      revision_fuente: l.finca?.revision?.fuente, revision_fecha: l.finca?.revision?.fecha?.slice(0, 10), revision_responsable: l.finca?.revision?.responsable,
      documentos: (l.finca?.documentos || []).map((d) => d.tipo).join('; '), pendiente: (l.faltas || []).join('; '),
      dds_referencia: p.dds_referencia, dds_verificacion: p.dds_verificacion,
    }));
  }
  const fincasDe = (p) => [...new Map(p.lineas.filter((l) => l.finca).map((l) => [l.finca.codigo, { ...l.finca, codigo_finca: l.finca.codigo }])).values()];

  function hojaPaquete(p) {
    const fila = (t, v) => `<tr><th style="text-align:left">${t}</th><td>${esc(v || '—')}</td></tr>`;
    const hoja = `<h2>Expediente de origen EUDR · ${esc(p.embarque.codigo)}</h2>
      <p>${p.congelado ? 'Copia congelada al despachar: ' + dia(p.congelado) : 'BORRADOR: el embarque aún no se despacha.'}</p>
      <table border="1" cellpadding="4" style="border-collapse:collapse;width:100%">${fila('Exportador', `${p.exportador.nombre} · RUC ${p.exportador.ruc || '—'} · ${p.exportador.direccion || ''} · ${p.exportador.correo || ''}`)}
      ${fila('Importador', `${p.importador.nombre || ''} · ${p.importador.direccion || ''} · ${p.importador.correo || ''}${p.importador.eori ? ' · EORI ' + p.importador.eori : ''}`)}
      ${fila('Destino', p.embarque.destino)}${fila('Contenedor / sello', `${p.embarque.contenedor || '—'} / ${p.embarque.sello || '—'}`)}${fila('País de producción', 'Ecuador')}
      ${fila('Declaración (DDS)', p.dds_referencia ? `${p.dds_referencia} · verificación ${p.dds_verificacion || '—'}` : 'Pendiente')}</table>
      <h3>Lotes</h3><table border="1" cellpadding="4" style="border-collapse:collapse;width:100%"><tr><th>Lote</th><th>Producto (SA)</th><th>kg netos</th><th>Cosecha</th><th>Finca</th><th>Productor</th><th>ha</th><th>Revisión</th></tr>
      ${p.lineas.map((l) => `<tr><td>${esc(l.lote)}</td><td>${esc(l.producto)} (${esc(l.codigo_sa || '—')})</td><td>${num(l.kg_netos)}</td><td>${dia(l.cosecha_desde)} – ${dia(l.cosecha_hasta)}</td>
        <td>${esc(l.finca?.codigo || '—')}</td><td>${esc(l.finca?.nombre || '—')}</td><td>${l.finca?.hectareas ? num(l.finca.hectareas) : '—'}</td><td>${esc(l.finca?.revision?.fuente || '—')} ${l.finca?.revision?.fecha ? dia(l.finca.revision.fecha) : ''}</td></tr>`).join('')}</table>
      <p>Las coordenadas de las parcelas van en el archivo GeoJSON adjunto.</p>`;
    return hoja;
  }
  function imprimirPaquete(p) {
    const hoja = hojaPaquete(p);
    const w = window.open('', '_blank');
    if (!w) return aviso('Permita las ventanas emergentes para imprimir.', true);
    w.document.write(`<!doctype html><meta charset="utf-8"><body style="font:13px sans-serif;margin:24px">${hoja}`);
    w.document.close();
    w.print();
  }

  // lo que un comprador europeo va a echar de menos en el paquete
  function pendientes(p, fincas) {
    const lista = [];
    if (!p.congelado) lista.push('El embarque todavía no se despacha: los datos son un borrador.');
    if (!p.dds_referencia) lista.push('Falta el número de referencia de la declaración (DDS).');
    if (!p.exportador.direccion) lista.push('Falta la dirección del exportador.');
    if (!p.importador.nombre || !p.importador.direccion || !p.importador.correo) lista.push('Faltan datos del importador (nombre, dirección o correo).');
    p.lineas.forEach((l) => {
      if (!l.finca) lista.push(`Lote ${l.lote}: no tiene finca de origen.`);
      if (l.faltas?.length) lista.push(`Lote ${l.lote}: falta ${l.faltas.join(', ')}.`);
    });
    fincas.forEach((f) => {
      const poligono = Array.isArray(f.poligono) && f.poligono.length >= 3;
      if (Number(f.hectareas) > 4 && !poligono) lista.push(`Finca ${f.codigo}: tiene más de 4 ha y necesita el contorno (polígono), no solo un punto.`);
      if (!poligono && !f.gps) lista.push(`Finca ${f.codigo}: no tiene ubicación.`);
    });
    return lista;
  }
  const limpio = (t) => String(t || 'sin_codigo').replace(/[^A-Za-z0-9_-]+/g, '_');

  // un solo archivo con todo lo del embarque: expediente, coordenadas, datos y documentos de cada finca
  async function paqueteZip(p) {
    if (window.planBloqueado?.('respaldo')) return window.avisoPlan();
    const fincas = fincasDe(p);
    const faltan = pendientes(p, fincas);
    if (faltan.length && !confirm(`El paquete tiene ${faltan.length} pendiente(s):\n\n- ${faltan.slice(0, 8).join('\n- ')}${faltan.length > 8 ? '\n…' : ''}\n\n¿Descargarlo así? Quedarán anotados dentro.`)) return;
    aviso('Armando el paquete…');
    const archivos = [];
    for (const f of fincas) {
      let n = 0;
      for (const d of f.documentos || []) {
        n += 1;
        const { data, error } = await db().storage.from('expedientes').download(d.archivo);
        if (error) { faltan.push(`Finca ${f.codigo}: no se pudo adjuntar el documento "${d.tipo}".`); continue; }
        const ext = limpio(String(d.archivo).split('.').pop());
        archivos.push([`documentos/${limpio(f.codigo)}/${limpio(d.tipo)}_${n}.${ext}`, new Uint8Array(await data.arrayBuffer())]);
      }
    }
    try {
      (await window.evidencia?.descargar('despacho', p.id) || []).forEach((bytes, i) => archivos.push([`fotos_despacho/foto_${i + 1}.jpg`, bytes]));
    } catch (e) { faltan.push('No se pudieron adjuntar las fotos del despacho.'); }
    const geo = window.eudrGeojsonDatos(fincas);
    const celda = (v) => { let t = v == null ? '' : String(v); if (typeof v === 'string' && /^[=+\-@]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
    const filas = filasHoja(p);
    const cab = Object.keys(filas[0]);
    const excel = window.crearExcel([cab.join(','), ...filas.map((x) => cab.map((k) => celda(x[k])).join(','))].join('\n'));
    const leeme = [`Paquete EUDR del embarque ${p.embarque.codigo}`, `Exportador: ${p.exportador.nombre}`, `Generado: ${new Date().toLocaleString('es-EC', { timeZone: 'America/Guayaquil' })}`, '',
      'expediente.html   resumen para leer o imprimir', 'fincas.geojson    coordenadas para el sistema de la UE (TRACES)', 'datos.xlsx        una fila por lote', 'documentos/       respaldos de cada finca', 'fotos_despacho/   fotos del embarque, si se tomaron', '',
      `Lotes: ${p.lineas.length}   Fincas: ${fincas.length}   Con ubicación: ${geo.features.length}`, '',
      faltan.length ? 'PENDIENTES:' : 'Sin pendientes detectados por el sistema.', ...faltan.map((t) => '- ' + t)].join('\r\n');
    archivos.unshift(['LEEME.txt', leeme],
      ['expediente.html', `<!doctype html><meta charset="utf-8"><title>Expediente EUDR ${esc(p.embarque.codigo)}</title><body style="font:13px sans-serif;margin:24px">${hojaPaquete(p)}`],
      ['fincas.geojson', JSON.stringify(geo, null, 1)],
      ['datos.xlsx', new Uint8Array(await excel.arrayBuffer())]);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(window.crearZip(archivos));
    a.download = `EUDR_${limpio(p.embarque.codigo)}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    aviso('Paquete descargado.');
  }

  async function embarque(z, e, lotes, { admin, recargar }) {
    if (!admin || e.estado === 'ANULADO') { z.innerHTML = ''; return; }
    const ids = e.exportacion_lotes.map((x) => x.lote_id);
    const [estado, fechas] = await Promise.all([
      mapa('eudr_lotes', 'lote_id'),
      ids.length ? pedir(db().from('lotes').select('id, cosecha_desde, cosecha_hasta, creado_en').in('id', ids)) : [],
    ]);
    const armando = ['PREPARACION', 'EN_ADUANA'].includes(e.estado);
    const P = e.partes || {};
    const campo = (nombre, t, v, tipo = 'text') => `<div><label>${t}</label><input name="${nombre}" type="${tipo}" value="${esc(v)}"></div>`;
    z.innerHTML = `<div style="margin-top:16px"><h3>Unión Europea · EUDR</h3>
      <label class="checks"><span><input type="checkbox" data-ue ${e.mercado_ue ? 'checked' : ''} ${armando ? '' : 'disabled'}> Este embarque va a la Unión Europea (exige finca conforme)</span></label>
      ${e.mercado_ue ? `${e.exportacion_lotes.map((x) => {
        const l = lotes[x.lote_id] || {}, fe = fechas.find((v) => v.id === x.lote_id) || {}, falta = estado?.[x.lote_id]?.faltas;
        const compra = String(fe.creado_en || '').slice(0, 10);
        return `<div class="fila" style="flex-wrap:wrap;gap:8px"><span><b>${esc(l.codigo || '—')}</b> ${falta ? conforme(falta) : ''}${falta?.length ? `<br><span class="suave">Falta: ${esc(falta.join(', '))}</span>` : ''}</span>
          <span>Cosecha <input type="date" data-desde="${x.lote_id}" value="${esc(fe.cosecha_desde || compra)}" ${armando ? '' : 'disabled'}> a <input type="date" data-hasta="${x.lote_id}" value="${esc(fe.cosecha_hasta || compra)}" ${armando ? '' : 'disabled'}>
          ${armando ? `<button type="button" class="btn" data-cosecha="${x.lote_id}">${fe.cosecha_desde ? 'Cambiar' : 'Confirmar'}</button>` : ''}</span></div>`;
      }).join('') || '<p class="suave">Sin lotes asignados.</p>'}
      <form class="campos" style="margin-top:10px">
        ${campo('exportador_direccion', 'Dirección del exportador', P.exportador_direccion)}
        ${campo('importador_direccion', 'Dirección del importador', P.importador_direccion)}
        ${campo('importador_correo', 'Correo del importador', P.importador_correo, 'email')}
        ${campo('importador_eori', 'N.º EORI del importador', P.importador_eori)}
        ${campo('dds_referencia', 'N.º de referencia de la declaración (DDS)', e.dds_referencia)}
        ${campo('dds_verificacion', 'N.º de verificación de la DDS', e.dds_verificacion)}
        <div><button class="btn pri" type="submit">Guardar datos para la UE</button></div></form>
      <div class="filtros" style="margin-top:8px"><button type="button" class="btn pri" data-paquete>Paquete para el comprador (ZIP)</button><button type="button" class="btn" data-geo>GeoJSON para el comprador</button><button type="button" class="btn" data-hoja>Hoja de datos (Excel)</button><button type="button" class="btn" data-imprimir>Imprimir expediente</button></div>
      <p class="suave">La declaración (DDS) la presenta el importador en el sistema de la UE y le entrega los dos números.</p>` : ''}</div>`;
    z.querySelector('[data-ue]').addEventListener('change', (ev) => hacer(ev.target, async () => {
      const { error } = await db().from('exportaciones').update({ mercado_ue: ev.target.checked }).eq('id', e.id);
      if (error) { ev.target.checked = !ev.target.checked; throw new Error(error.message); }
      await recargar();
    }));
    z.querySelectorAll('[data-cosecha]').forEach((b) => b.addEventListener('click', () => hacer(b, async () => {
      const id = b.dataset.cosecha;
      await pedir(db().rpc('fijar_cosecha', { p_lote: id, p_desde: z.querySelector(`[data-desde="${id}"]`).value || null, p_hasta: z.querySelector(`[data-hasta="${id}"]`).value || null }));
      aviso('Fecha de cosecha guardada.');
      await recargar();
    })));
    z.querySelector('form')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(Array.from(new FormData(ev.target), ([k, v]) => [k, v.trim()]));
      const { dds_referencia, dds_verificacion, ...partes } = d;
      hacer(ev.submitter, async () => {
        await pedir(db().from('exportaciones').update({ partes, dds_referencia: dds_referencia || null, dds_verificacion: dds_verificacion || null }).eq('id', e.id));
        aviso('Datos guardados.');
        await recargar();
      });
    });
    const conPaquete = (boton, fn) => hacer(boton, async () => {
      const p = await pedir(db().rpc('eudr_paquete', { p: e.id }));
      if (!p.lineas.length) throw new Error('El embarque no tiene lotes.');
      await fn({ ...p, id: e.id });
    });
    z.querySelector('[data-paquete]')?.addEventListener('click', (ev) => conPaquete(ev.currentTarget, paqueteZip));
    z.querySelector('[data-geo]')?.addEventListener('click', (ev) => conPaquete(ev.currentTarget, (p) => window.eudrGeojson(`eudr_${p.embarque.codigo}`, fincasDe(p))));
    z.querySelector('[data-hoja]')?.addEventListener('click', (ev) => conPaquete(ev.currentTarget, (p) => window.eudrHoja(`eudr_${p.embarque.codigo}`, filasHoja(p))));
    z.querySelector('[data-imprimir]')?.addEventListener('click', (ev) => conPaquete(ev.currentTarget, imprimirPaquete));
  }

  // ---------- documentos por vencer ----------
  // de cada finca y tipo de documento cuenta el más nuevo: uno ya renovado no vuelve a avisar
  function porVencer(documentos, hoy, dias = 60) {
    const vigente = new Map();
    documentos.forEach((d) => {
      const clave = `${d.tercero_id}|${d.tipo}|${d.tipo === 'certificado' || d.tipo === 'otro' ? d.numero || '' : ''}`;
      const previo = vigente.get(clave);
      if (!previo || (d.vence || '9999') > (previo.vence || '9999')) vigente.set(clave, d);
    });
    const limite = new Date(Date.parse(hoy) + dias * 864e5).toISOString().slice(0, 10);
    return [...vigente.values()].filter((d) => d.vence && d.vence <= limite).sort((a, b) => a.vence.localeCompare(b.vence));
  }

  async function avisoVencimientos(zona) {
    const documentos = await pedir(db().from('finca_documentos').select('tercero_id, tipo, numero, vence, terceros_socios(razon_social, telefono, codigo_trazabilidad_finca)').eq('anulado', false).limit(1000));
    const hoy = fechaLocalEcuador();
    const lista = porVencer(documentos, hoy);
    if (!lista.length) { zona.innerHTML = '<p class="suave">Ningún documento vence en los próximos 60 días.</p>'; return; }
    zona.innerHTML = lista.map((d) => {
      const t = d.terceros_socios || {};
      const vencido = d.vence < hoy;
      const texto = `Hola ${t.razon_social || ''}. Su documento «${TIPOS[d.tipo] || d.tipo}» ${vencido ? 'venció' : 'vence'} el ${dia(d.vence)}. Por favor acérquese con el documento renovado.`;
      return `<div class="fila"><span><b>${esc(t.razon_social || '—')}</b> ${esc(t.codigo_trazabilidad_finca || '')}<br><span class="suave">${esc(TIPOS[d.tipo] || d.tipo)} · ${vencido ? 'venció' : 'vence'} el ${dia(d.vence)}</span></span>
        <span>${chip(vencido ? 'Vencido' : 'Por vencer', vencido ? 'mal' : 'aviso')} <a class="btn" target="_blank" rel="noopener" href="${esc(window.whatsapp.enlace(t.telefono, texto))}">Avisar</a></span></div>`;
    }).join('');
  }

  window.eudr = { finca, embarque, mapa, conforme, porVencer, avisoVencimientos };
})();
