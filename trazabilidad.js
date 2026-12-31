// Trazabilidad: ficha de finca (ubicación, polígono, certificaciones, revisión) y origen por embarque.
(function () {
  'use strict';

  const db = () => supabaseClient;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 2) => Number(v || 0).toLocaleString('es-EC', { maximumFractionDigits: d });
  const REVISION = { pendiente: ['Sin revisar', 'aviso'], sin_deforestacion: ['Sin deforestación', 'ok'], con_riesgo: ['Con riesgo', 'mal'] };
  const chip = (t, c) => `<span class="chip ${c}">${esc(t)}</span>`;
  const puedeEditar = () => window.puedeCampo();

  let fincaAbierta = null;
  let embarque = '';
  let busqueda = '';

  async function pedir(consulta) {
    const { data, error } = await consulta;
    if (error) throw new Error(error.message);
    return data;
  }
  function aviso(texto, mal) {
    const a = document.getElementById('modAviso');
    a.textContent = texto;
    a.className = mal ? 'mal' : '';
    setTimeout(() => { if (a.textContent === texto) a.textContent = ''; }, 6000);
  }

  // ---------- geometría ----------
  function punto(texto) {
    const p = String(texto || '').split(/[,;\s]+/).filter(Boolean).map(Number);
    if (p.length !== 2 || !p.every(Number.isFinite) || Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180) return null;
    return p;
  }
  function areaHa(pts) {
    if (!pts || pts.length < 3) return 0;
    const lat0 = pts.reduce((a, p) => a + p[0], 0) / pts.length;
    const xy = pts.map(([la, lo]) => [lo * 111320 * Math.cos(lat0 * Math.PI / 180), la * 110574]);
    let s = 0;
    xy.forEach(([x, y], i) => { const [x2, y2] = xy[(i + 1) % xy.length]; s += x * y2 - x2 * y; });
    return Math.abs(s) / 2 / 10000;
  }
  function seCruza(pts) {
    const giro = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const [a, b, c, d] = [pts[i], pts[i + 1], pts[j], pts[(j + 1) % n]];
        if (giro(a, b, c) * giro(a, b, d) < 0 && giro(c, d, a) * giro(c, d, b) < 0) return true;
      }
    }
    return false;
  }
  // texto "lat, lng" por línea -> { puntos, error }
  function leerPoligono(texto) {
    const lineas = texto.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lineas.length) return { puntos: null };
    const puntos = [];
    for (let i = 0; i < lineas.length; i++) {
      const p = punto(lineas[i]);
      if (!p) return { error: `Línea ${i + 1}: escriba "latitud, longitud".` };
      const u = puntos[puntos.length - 1];
      if (!u || u[0] !== p[0] || u[1] !== p[1]) puntos.push(p);
    }
    const [a, z] = [puntos[0], puntos[puntos.length - 1]];
    if (puntos.length > 1 && a[0] === z[0] && a[1] === z[1]) puntos.pop();
    if (puntos.length < 3) return { puntos, error: 'Un polígono necesita al menos 3 puntos distintos.' };
    if (seCruza(puntos)) return { puntos, error: 'Las líneas del polígono se cruzan. Marque los puntos en orden, rodeando la finca.' };
    return { puntos };
  }

  // Qué le falta a una finca para acreditar el origen
  function pendientes(f) {
    const falta = [];
    const ha = Number(f.hectareas || 0) || areaHa(f.poligono);
    if (!f.cedula) falta.push('cédula');
    if (!f.hectareas) falta.push('hectáreas');
    if (!f.poligono && !punto(f.gps)) falta.push('ubicación');
    else if (!f.poligono && ha > 4) falta.push('polígono (más de 4 ha)');
    if (f.revision_deforestacion !== 'sin_deforestacion') falta.push(f.revision_deforestacion === 'con_riesgo' ? 'resolver riesgo de deforestación' : 'revisión de deforestación');
    return falta;
  }
  const geoTexto = (f) => (f.poligono ? chip('Polígono', 'ok') : punto(f.gps) ? chip('Punto', 'info') : chip('Sin ubicación', 'mal'));
  const certTexto = (f) => (f.estado_finca === 'certificada' ? (f.certificaciones || []).join(', ') || 'Certificada' : 'Corriente');

  // ---------- archivos ----------
  function geojson(fincas) {
    const c = ([la, lo]) => [Number(lo.toFixed(6)), Number(la.toFixed(6))];
    const features = [];
    fincas.forEach((f) => {
      const p = punto(f.gps);
      if (!f.poligono && (!p || Number(f.hectareas || 0) > 4)) return; // más de 4 ha exige polígono
      let geometry;
      if (f.poligono) {
        // anillo exterior en sentido antihorario y cerrado
        let pts = f.poligono.map(c);
        const orientacion = pts.reduce((s, [x, y], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; return s + (x - pts[0][0]) * (y2 - pts[0][1]) - (x2 - pts[0][0]) * (y - pts[0][1]); }, 0);
        if (orientacion < 0) pts = pts.reverse();
        geometry = { type: 'Polygon', coordinates: [[...pts, pts[0]]] };
      } else geometry = { type: 'Point', coordinates: c(p) };
      features.push({
        type: 'Feature',
        properties: { ProducerName: f.nombre, ProducerCountry: 'EC', ProductionPlace: f.codigo_finca, Area: Number((Number(f.hectareas) || areaHa(f.poligono) || 0).toFixed(2)) || undefined },
        geometry,
      });
    });
    return { type: 'FeatureCollection', features };
  }
  function bajar(nombre, contenido) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(contenido, null, 1)], { type: 'application/geo+json' }));
    a.download = `${nombre}_${fechaLocalEcuador()}.geojson`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function bajarCSV(nombre, filas) {
    const celda = (v) => { let t = v == null ? '' : String(v); if (typeof v === 'string' && /^[=+\-@]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
    const cab = Object.keys(filas[0]);
    descargarCSV(`${nombre}_${fechaLocalEcuador()}.csv`, [cab.join(','), ...filas.map((f) => cab.map((k) => celda(f[k])).join(','))].join('\n'));
  }

  window.eudrGeojson = (nombre, fincas) => {
    const g = geojson(fincas);
    if (!g.features.length) return aviso('Ninguna de estas fincas tiene ubicación válida.', true);
    if (g.features.length < fincas.length) aviso(`${fincas.length - g.features.length} finca(s) sin ubicación válida no están en el archivo.`, true);
    bajar(nombre, g);
  };
  window.eudrHoja = bajarCSV;
  window.eudrGeojsonDatos = geojson;

  // Certificaciones que antes se guardaban solo en el equipo: se suben a la base una vez
  async function subirCertificacionesLocales(fincas) {
    let mapa;
    try { mapa = JSON.parse(localStorage.getItem('acopiocacao_cert_agricultores') || '{}'); } catch { return; }
    if (!puedeEditar() || !Object.keys(mapa).length) return;
    for (const f of fincas) {
      const clave = [f.id, f.cedula, f.nombre].find((k) => k && mapa[k]);
      const local = clave && mapa[clave];
      if (!local) continue;
      if (local.estado_finca === 'certificada' && f.estado_finca !== 'certificada') {
        const cambio = { estado_finca: 'certificada', certificaciones: local.siglas || [] };
        const { error } = await db().from('agricultores').update(cambio).eq('id', f.id);
        if (error) continue;
        Object.assign(f, cambio);
      }
      delete mapa[clave];
    }
    try { localStorage.setItem('acopiocacao_cert_agricultores', JSON.stringify(mapa)); } catch { /* sin almacenamiento */ }
  }

  const borrador = {
    leer: (id) => { try { return localStorage.getItem('traza_borrador_' + id); } catch { return null; } },
    guardar: (id, v) => { try { v == null ? localStorage.removeItem('traza_borrador_' + id) : localStorage.setItem('traza_borrador_' + id, v); } catch { /* sin almacenamiento */ } },
  };

  // ---------- ficha de finca ----------
  function ficha(zona, f, recargar) {
    const siglas = Array.from(document.querySelectorAll('.chk-cert')).map((c) => c.value);
    const guardado = (f.poligono || []).map((p) => p.join(', ')).join('\n');
    const texto = borrador.leer(f.id) ?? guardado;
    const dis = puedeEditar() ? '' : 'disabled';
    zona.innerHTML = `<div class="caja" id="fichaFinca">
      <div class="mod-titulo"><h3>${esc(f.nombre)} · ${esc(f.codigo_finca)}</h3><button type="button" class="btn" data-cerrar>Cerrar</button></div>
      <div class="campos">
        <div><label>Hectáreas</label><input type="number" step="0.01" min="0" id="fHa" value="${esc(f.hectareas ?? '')}" ${dis}></div>
        <div><label>Punto GPS (latitud, longitud)</label><input id="fGps" value="${esc(f.gps || '')}" ${dis}></div>
        <div><label>Certificación</label><select id="fEstado" ${dis}><option value="sin_certificar">Sin certificar</option><option value="certificada" ${f.estado_finca === 'certificada' ? 'selected' : ''}>Certificada</option></select></div>
        <div><label>Código GUIA (Agrocalidad)</label><input id="fGuia" value="${esc(f.codigo_guia || '')}" ${dis}></div>
        <div class="checks filtros">${siglas.map((s) => `<label><input type="checkbox" class="f-cert" value="${esc(s)}" ${(f.certificaciones || []).includes(s) ? 'checked' : ''} ${dis}>${esc(s)}</label>`).join('')}</div>
      </div>
      <div class="dos" style="margin-top:10px">
        <div>
          <label>Polígono de la finca (un punto por línea)</label>
          <textarea id="fPol" rows="7" style="width:100%" placeholder="-1.023450, -79.461200" ${dis}>${esc(texto)}</textarea>
          ${puedeEditar() ? `<div class="filtros"><button type="button" class="btn" id="fMarcar">+ Marcar punto aquí</button><button type="button" class="btn" id="fQuitar">Quitar último</button>
          <label class="btn">Importar GeoJSON<input type="file" id="fArchivo" accept=".geojson,.json" hidden></label></div>
          <p class="suave">Camine por el borde de la finca y marque un punto en cada esquina, en orden.</p>` : ''}
        </div>
        <div><div id="fDibujo"></div><p class="suave" id="fResumen"></p></div>
      </div>
      <div class="filtros" style="margin-top:8px">
        ${puedeEditar() ? '<button type="button" class="btn pri" id="fGuardar">Guardar finca</button>' : ''}
        <button type="button" class="btn" id="fMapa">Ver en mapa</button><button type="button" class="btn" id="fGeo">Descargar GeoJSON</button>
      </div>
      <h3 style="margin-top:16px">Revisión de deforestación</h3>
      <p class="suave">Registre aquí el resultado de comparar la finca con mapas satelitales (bosque al 31/12/2020). La app no hace esa comparación. Si cambia la ubicación, la revisión se borra.</p>
      ${esAdmin() ? `<div class="campos"><div><label>Resultado</label><select id="rEstado">${Object.entries(REVISION).map(([k, [t]]) => `<option value="${k}" ${f.revision_deforestacion === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div><label>Mapa o fuente consultada</label><input id="rNota" value="${esc(f.revision_nota || '')}" placeholder="Ej.: nombre del mapa y versión"></div>
        <div><label>Fecha de la imagen satelital</label><input type="date" id="rImagen" value="${esc(f.revision_imagen || '')}"></div>
        <div><button type="button" class="btn" id="rGuardar">Guardar revisión</button></div></div>`
      : `<p>${chip(...REVISION[f.revision_deforestacion || 'pendiente'])} ${esc(f.revision_nota || '')}</p>`}
      ${f.revision_fecha ? `<p class="suave">Revisada el ${new Date(f.revision_fecha).toLocaleDateString('es-EC')}; vale hasta un año después. Adjunte el mapa en el expediente.</p>` : ''}
      <div id="fExpediente"></div>
    </div>`;

    const $ = (id) => zona.querySelector('#' + id);
    const area = $('fPol');
    function dibujar() {
      const { puntos, error } = leerPoligono(area.value);
      let svg = '';
      if (puntos && puntos.length > 1) {
        const k = Math.cos(puntos[0][0] * Math.PI / 180);
        const xs = puntos.map((p) => p[1] * k), ys = puntos.map((p) => -p[0]);
        const [mx, my] = [Math.min(...xs), Math.min(...ys)];
        const esc2 = 180 / (Math.max(Math.max(...xs) - mx, Math.max(...ys) - my) || 1);
        const q = xs.map((x, i) => [10 + (x - mx) * esc2, 10 + (ys[i] - my) * esc2]);
        svg = `<svg viewBox="0 0 212 200" style="width:100%;max-width:260px;height:auto" role="img" aria-label="Forma del polígono"><polygon points="${q.join(' ')}" fill="#dcfae6" stroke="#1f8a5b" stroke-width="2"/>${q.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="4" fill="#14213a"/><text x="${x + 5}" y="${y - 3}" font-size="10">${i + 1}</text>`).join('')}</svg>`;
      }
      $('fDibujo').innerHTML = svg;
      $('fResumen').textContent = error || (puntos ? `${puntos.length} puntos · área calculada ${num(areaHa(puntos))} ha` : 'Sin polígono.') + (borrador.leer(f.id) != null ? ' · Cambios sin guardar.' : '');
    }
    const cambiar = (v) => { area.value = v; borrador.guardar(f.id, v === guardado ? null : v); dibujar(); };
    area.addEventListener('input', () => cambiar(area.value));
    dibujar();

    zona.querySelector('[data-cerrar]').addEventListener('click', () => { fincaAbierta = null; zona.innerHTML = ''; });
    $('fMarcar')?.addEventListener('click', (ev) => {
      if (!navigator.geolocation) return aviso('Este dispositivo no tiene GPS.', true);
      const boton = ev.currentTarget;
      boton.disabled = true;
      navigator.geolocation.getCurrentPosition((pos) => {
        boton.disabled = false;
        const { latitude, longitude, accuracy } = pos.coords;
        cambiar((area.value.trim() ? area.value.trim() + '\n' : '') + `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`);
        aviso(`Punto marcado (precisión ${Math.round(accuracy)} m).${accuracy > 20 ? ' Señal débil: quite el punto y vuelva a marcar.' : ''}`, accuracy > 20);
      }, (e) => { boton.disabled = false; aviso('No se pudo obtener la ubicación: ' + e.message, true); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
    });
    $('fQuitar')?.addEventListener('click', () => cambiar(area.value.trim().split('\n').slice(0, -1).join('\n')));
    $('fArchivo')?.addEventListener('change', async (ev) => {
      try {
        const j = JSON.parse(await ev.target.files[0].text());
        const lista = j.type === 'FeatureCollection' ? j.features : [j.type === 'Feature' ? j : { geometry: j }];
        const polis = lista.filter((x) => x.geometry?.type === 'Polygon');
        if (polis.length !== 1) throw new Error(polis.length ? 'El archivo tiene varios polígonos; importe uno por finca.' : 'El archivo no tiene un polígono.');
        cambiar(polis[0].geometry.coordinates[0].slice(0, -1).map(([lo, la]) => `${la}, ${lo}`).join('\n'));
      } catch (e) { aviso('No se pudo importar: ' + e.message, true); }
      ev.target.value = '';
    });

    const enviar = async (boton, cambio, mensaje) => {
      if (navigator.onLine === false) return aviso('Sin conexión. Los puntos quedan guardados en este equipo; guarde la finca cuando vuelva Internet.', true);
      boton.disabled = true;
      try {
        await pedir(db().from('agricultores').update(cambio).eq('id', f.id));
        if ('poligono' in cambio) borrador.guardar(f.id, null);
        aviso(mensaje);
        await recargar();
      } catch (e) { aviso(e.message, true); boton.disabled = false; }
    };
    $('fGuardar')?.addEventListener('click', (ev) => {
      const { puntos, error } = leerPoligono(area.value);
      if (error) return aviso(error, true);
      const gpsTexto = $('fGps').value.trim();
      if (gpsTexto && !punto(gpsTexto)) return aviso('El punto GPS debe ser "latitud, longitud".', true);
      const certificada = $('fEstado').value === 'certificada';
      enviar(ev.currentTarget, {
        hectareas: parseFloat($('fHa').value) || null,
        gps: gpsTexto || (puntos ? puntos[0].join(', ') : null),
        poligono: puntos,
        estado_finca: $('fEstado').value,
        certificaciones: certificada ? Array.from(zona.querySelectorAll('.f-cert:checked')).map((c) => c.value) : [],
        codigo_guia: $('fGuia').value.trim() || null,
      }, 'Finca guardada.');
    });
    $('rGuardar')?.addEventListener('click', (ev) => {
      if (borrador.leer(f.id) != null) return aviso('Primero guarde la finca.', true);
      if ($('rEstado').value !== 'pendiente' && !$('rNota').value.trim()) return aviso('Anote la fuente de la revisión.', true);
      if ($('rEstado').value === 'sin_deforestacion' && !f.poligono && !punto(f.gps)) return aviso('La finca no tiene ubicación que revisar.', true);
      enviar(ev.currentTarget, { revision_deforestacion: $('rEstado').value, revision_nota: $('rNota').value.trim() || null, revision_imagen: $('rImagen').value || null }, 'Revisión guardada.');
    });
    $('fMapa').addEventListener('click', () => {
      const p = punto($('fGps').value) || leerPoligono(area.value).puntos?.[0];
      if (!p) return aviso('La finca no tiene ubicación.', true);
      window.open(`https://www.google.com/maps?q=${p[0]},${p[1]}&t=k`, '_blank', 'noopener');
    });
    window.eudr.finca($('fExpediente'), f, { recargar }).catch((x) => aviso(x.message, true));
    $('fGeo').addEventListener('click', () => {
      if (!f.poligono && !punto(f.gps)) return aviso('Guarde primero la ubicación.', true);
      bajar(`finca_${f.codigo_finca}`, geojson([f]));
    });
  }

  // ---------- origen por embarque ----------
  async function origen(zona, propias) {
    const todas = await window.eudr.mapa('eudr_fincas', 'id');
    const fincas = todas ? Object.values(todas).map((f) => ({ ...propias.find((p) => p.id === f.id), ...f })) : propias;
    const lista = await pedir(db().from('exportaciones').select('id, codigo, estado, destino, exportacion_lotes(cantidad, lote_id)').neq('estado', 'ANULADO').order('creado_en', { ascending: false }));
    zona.innerHTML = `<div class="caja"><h3>Origen por embarque</h3>
      <div class="campos"><div><label>Embarque</label><select id="oExp"><option value="">Elija un embarque</option>${lista.map((e) => `<option value="${esc(e.id)}" ${e.id === embarque ? 'selected' : ''}>${esc(e.codigo)} ${esc(e.destino || '')}</option>`).join('')}</select></div></div>
      <div id="oDetalle"></div></div>`;
    const sel = zona.querySelector('#oExp');
    const detalle = zona.querySelector('#oDetalle');
    async function ver() {
      embarque = sel.value;
      const e = lista.find((x) => x.id === embarque);
      if (!e) { detalle.innerHTML = ''; return; }
      const ids = (e.exportacion_lotes || []).map((x) => x.lote_id);
      if (!ids.length) { detalle.innerHTML = '<p class="suave">Este embarque todavía no tiene lotes asignados.</p>'; return; }
      const lotes = await pedir(db().from('lotes').select('id, codigo, tercero_id, productos(nombre)').in('id', ids));
      const filas = e.exportacion_lotes.map((x) => {
        const l = lotes.find((v) => v.id === x.lote_id) || {};
        const f = fincas.find((v) => v.id === l.tercero_id);
        return { l, f, cantidad: Number(x.cantidad), falta: f ? f.faltas || pendientes(f) : ['lote sin agricultor de origen'] };
      });
      const total = filas.reduce((a, x) => a + x.cantidad, 0);
      const completo = filas.filter((x) => !x.falta.length).reduce((a, x) => a + x.cantidad, 0);
      const usadas = [...new Map(filas.filter((x) => x.f).map((x) => [x.f.id, x.f])).values()];
      detalle.innerHTML = `<p style="margin:8px 0">${completo >= total ? chip('Datos de origen completos', 'ok') : chip('Faltan datos de origen', 'mal')} ${num(completo)} de ${num(total)} qq · ${usadas.length} finca(s)</p>
        <div class="tabla"><table><thead><tr><th>Lote</th><th>Producto</th><th>qq</th><th>Finca</th><th>Ubicación</th><th>Certificación</th><th>Pendiente</th></tr></thead><tbody>${filas.map((x) => `<tr>
          <td>${esc(x.l.codigo || '—')}</td><td>${esc(x.l.productos?.nombre || '—')}</td><td>${num(x.cantidad)}</td>
          <td>${x.f ? `<b>${esc(x.f.codigo_finca)}</b><br><span class="suave">${esc(x.f.nombre)}</span>` : '—'}</td>
          <td>${x.f ? geoTexto(x.f) : '—'}</td><td>${x.f ? esc(certTexto(x.f)) : '—'}</td>
          <td>${x.falta.length ? `<span class="suave">${esc(x.falta.join(', '))}</span>` : chip('Nada', 'ok')}</td></tr>`).join('')}</tbody></table></div>
        <div class="filtros" style="margin-top:8px"><button type="button" class="btn" id="oCsv">Descargar Excel</button><button type="button" class="btn" id="oGeo">Descargar GeoJSON de las fincas</button></div>`;
      detalle.querySelector('#oCsv').addEventListener('click', () => bajarCSV(`origen_${e.codigo}`, filas.map((x) => ({
        embarque: e.codigo, lote: x.l.codigo, producto: x.l.productos?.nombre, quintales: x.cantidad, codigo_finca: x.f?.codigo_finca,
        agricultor: x.f?.nombre, cedula: x.f?.cedula, hectareas: x.f?.hectareas, gps: x.f?.gps, certificacion: x.f ? certTexto(x.f) : '',
        revision_deforestacion: x.f ? REVISION[x.f.revision_deforestacion || 'pendiente'][0] : '', fuente_revision: x.f?.revision_nota, pendiente: x.falta.join('; '),
      }))));
      detalle.querySelector('#oGeo').addEventListener('click', () => {
        const g = geojson(usadas);
        if (!g.features.length) return aviso('Ninguna de estas fincas tiene ubicación.', true);
        if (g.features.length < usadas.length) aviso(`${usadas.length - g.features.length} finca(s) sin ubicación no están en el archivo.`, true);
        bajar(`origen_${e.codigo}`, g);
      });
    }
    sel.addEventListener('change', () => ver().catch((x) => aviso(x.message, true)));
    await ver();
  }

  // ---------- pantalla ----------
  window.moduloTrazabilidad = async function moduloTrazabilidad(el) {
    const fincas = await pedir(db().from('agricultores').select('*').eq('centro_id', centroIdActual).order('nombre'));
    await subirCertificacionesLocales(fincas);
    const estados = await window.eudr.mapa('eudr_fincas', 'id');
    const faltasDe = (f) => estados?.[f.id]?.faltas || pendientes(f);
    const cuenta = (fn) => fincas.filter(fn).length;
    el.innerHTML = `<div class="mod-titulo"><h2>Trazabilidad de fincas</h2><button type="button" class="btn" id="tGeo">GeoJSON de todas</button></div>
      <div class="kpis">
        <div class="kpi"><span>Fincas</span><b>${fincas.length}</b></div>
        <div class="kpi"><span>Con ubicación</span><b>${cuenta((f) => f.poligono || punto(f.gps))}</b><small>${cuenta((f) => f.poligono)} con polígono</small></div>
        <div class="kpi"><span>Certificadas</span><b>${cuenta((f) => f.estado_finca === 'certificada')}</b></div>
        <div class="kpi"><span>Conformes EUDR</span><b>${cuenta((f) => !faltasDe(f).length)}</b><small>${cuenta((f) => f.revision_deforestacion === 'con_riesgo')} con riesgo</small></div>
      </div>
      <div id="tFicha"></div>
      <div class="caja"><input id="tBuscar" placeholder="Buscar por nombre, cédula o código de finca" value="${esc(busqueda)}" style="width:100%;margin-bottom:8px"><div id="tLista"></div></div>
      <div id="tOrigen"></div>`;
    const recargar = () => moduloTrazabilidad(el);
    const zonaFicha = el.querySelector('#tFicha');
    const listar = () => {
      const q = busqueda.trim().toLowerCase();
      const ver = fincas.filter((f) => !q || [f.nombre, f.cedula, f.codigo_finca].some((v) => String(v || '').toLowerCase().includes(q)));
      el.querySelector('#tLista').innerHTML = ver.length ? `<div class="tabla"><table><thead><tr><th>Finca</th><th>ha</th><th>Ubicación</th><th>Certificación</th><th>Revisión</th><th></th></tr></thead><tbody>${ver.map((f) => `<tr>
        <td><b>${esc(f.codigo_finca)}</b><br><span class="suave">${esc(f.nombre)}</span></td><td>${f.hectareas ? num(f.hectareas) : '—'}</td><td>${geoTexto(f)}</td><td>${esc(certTexto(f))}</td>
        <td>${chip(...REVISION[f.revision_deforestacion || 'pendiente'])}<br>${window.eudr.conforme(faltasDe(f))}</td><td><button type="button" class="btn" data-finca="${esc(f.id)}">Abrir</button></td></tr>`).join('')}</tbody></table></div>`
        : `<p class="suave">${fincas.length ? 'Ninguna finca coincide.' : 'Aún no hay agricultores registrados.'}</p>`;
    };
    listar();
    el.querySelector('#tBuscar').addEventListener('input', (e) => { busqueda = e.target.value; listar(); });
    el.querySelector('#tLista').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-finca]');
      if (!b) return;
      fincaAbierta = b.dataset.finca;
      ficha(zonaFicha, fincas.find((f) => f.id === fincaAbierta), recargar);
      zonaFicha.scrollIntoView({ block: 'start' });
    });
    el.querySelector('#tGeo').addEventListener('click', () => {
      const g = geojson(fincas);
      if (!g.features.length) return aviso('Ninguna finca tiene ubicación todavía.', true);
      bajar('fincas', g);
    });
    const abierta = fincas.find((f) => f.id === fincaAbierta);
    if (abierta) ficha(zonaFicha, abierta, recargar);
    if (rolUsuario !== 'operador' && !document.body.classList.contains('solo-campo')) await origen(el.querySelector('#tOrigen'), fincas);
  };
})();
