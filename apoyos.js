// Apoyo a productores: padrón filtrable (certificación, recinto, zona, ubicación), apoyos entregados y exportación
(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (v) => '$' + Number(v || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fecha = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '—');
  const APOYOS = { CAPACITACION: 'Capacitación', VISITA_TECNICA: 'Visita técnica', INSUMO: 'Insumos entregados', PRIMA: 'Prima por certificación', BIENESTAR: 'Bienestar social', OTRO: 'Otro' };
  const SIGLAS = { RFA: 'Rainforest Alliance', ORG: 'Orgánico', FT: 'Fairtrade' };
  const filtros = { cert: '', recinto: '', zona: '', geo: '', km: '5', punto: '', texto: '' };

  // "lat, lng" o, si solo hay polígono, su centro
  function coordenadas(a) {
    const p = String(a.gps || '').split(/[,;\s]+/).filter(Boolean).map(Number);
    if (p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180) return p;
    if (Array.isArray(a.poligono) && a.poligono.length) return [0, 1].map((i) => a.poligono.reduce((s, x) => s + Number(x[i]), 0) / a.poligono.length);
    return null;
  }
  const textoCoord = (p) => (p ? `${p[0].toFixed(6)}, ${p[1].toFixed(6)}` : '');
  function km(a, b) {
    const r = Math.PI / 180;
    const h = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
  }
  const certificacion = (a) => (a.estado_finca === 'certificada' ? (a.certificaciones || []).join(', ') || 'Certificada' : 'Sin certificación');

  // columnas que pide el programa, usadas en todas las exportaciones
  const CABECERA = 'agricultor,cedula,codigo_finca,hectareas_cacao,coordenadas,tipo_certificacion,fecha_ingreso_programa,recinto,zona';
  const columnas = (a) => [a?.nombre, a?.cedula, a?.codigo_finca, a?.hectareas, textoCoord(a && coordenadas(a)), a && certificacion(a), a?.fecha_ingreso_programa, a?.recinto, a?.zona];
  const celda = (v) => { let t = String(v ?? ''); if (/^[=+@]/.test(t) || /^-(?![\d.])/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
  const archivo = (nombre, cabecera, filas) => descargarCSV(`${nombre}_${fechaLocalEcuador()}.csv`, [cabecera, ...filas.map((f) => f.map(celda).join(','))].join('\n'));

  function aviso(texto, mal) {
    const a = document.getElementById('modAviso');
    a.textContent = texto;
    a.className = mal ? 'mal' : '';
    setTimeout(() => { if (a.textContent === texto) a.textContent = ''; }, 7000);
  }
  async function pedir(consulta) {
    const { data, error } = await consulta;
    if (error) throw new Error(error.message);
    return data;
  }
  const tabla = (cab, filas, vacio) => (filas.length ? `<div class="tabla"><table><thead><tr>${cab.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${filas.join('')}</tbody></table></div>` : `<p class="suave">${esc(vacio)}</p>`);
  const leerAgricultores = () => pedir(supabaseClient.from('agricultores').select('*').eq('centro_id', centroIdActual).order('nombre'));

  // ---------- evidencia: una foto o un PDF por apoyo, en almacenamiento privado ----------
  const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
  // las fotos del teléfono se reducen antes de subirlas
  async function reducir(archivo) {
    if (!archivo.type.startsWith('image/')) return archivo;
    const url = URL.createObjectURL(archivo);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const lienzo = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
      const ctx = lienzo.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, lienzo.width, lienzo.height);
      ctx.drawImage(img, 0, 0, lienzo.width, lienzo.height);
      return await new Promise((ok) => lienzo.toBlob(ok, 'image/jpeg', 0.82));
    } catch {
      throw new Error('No se pudo leer la imagen. Use una foto JPG o PNG, o un PDF.');
    } finally { URL.revokeObjectURL(url); }
  }
  async function subir(archivo, apoyoId) {
    const listo = await reducir(archivo);
    if (!EXT[listo.type]) throw new Error('La evidencia debe ser una foto (JPG, PNG) o un PDF.');
    if (listo.size > 5 * 1024 * 1024) throw new Error('El archivo pasa de 5 MB.');
    const ruta = `${centroIdActual}/${apoyoId}/${crypto.randomUUID()}.${EXT[listo.type]}`;
    const { error } = await supabaseClient.storage.from('evidencias').upload(ruta, listo, { contentType: listo.type });
    if (error) throw new Error('No se pudo subir la evidencia: ' + error.message);
    return ruta;
  }
  const quitarArchivo = (ruta) => ruta && supabaseClient.storage.from('evidencias').remove([ruta]);

  // de dónde sale el dinero de un pago: caja o banco, o ninguno
  window.cuentasDePago = async () => {
    const cuentas = await pedir(supabaseClient.from('cuentas_tesoreria').select('id, nombre, saldo_actual, comprador_id').eq('activa', true).order('nombre'));
    const lista = cuentas.filter((c) => !c.comprador_id);
    return { lista, nombre: (id) => cuentas.find((c) => c.id === id)?.nombre || 'una cuenta',
      opciones: '<option value="" disabled selected>Elija de dónde sale</option><option value="no">No sale dinero (donado o ya anotado)</option>'
        + lista.map((c) => `<option value="${esc(c.id)}">${esc(c.nombre)} · ${usd(c.saldo_actual)}</option>`).join('') };
  };

  window.moduloApoyos = async function moduloApoyos(el) {
    const [agricultores, apoyos] = await Promise.all([
      leerAgricultores(),
      pedir(supabaseClient.from('apoyos_productor').select('*').order('fecha', { ascending: false }).limit(1000)),
    ]);
    const cuentas = await window.cuentasDePago();
    const de = (id) => agricultores.find((a) => a.id === id);
    const unicos = (campo) => [...new Set(agricultores.map((a) => (a[campo] || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    const siglas = [...new Set([...Object.keys(SIGLAS), ...agricultores.flatMap((a) => a.certificaciones || [])])];
    const opcion = (v, t, sel) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`;
    const edita = window.puedeCampo();

    el.innerHTML = `<div class="mod-titulo"><h2>Apoyo a productores</h2><div class="filtros"><button type="button" class="btn pri" data-exp-padron>Exportar productores</button><button type="button" class="btn" data-exp-apoyos>Exportar apoyos</button></div></div>
      <form class="caja campos" data-filtros>
        <div><label>Certificación</label><select name="cert">${opcion('', 'Todas', filtros.cert)}${opcion('si', 'Cualquier certificación', filtros.cert)}${opcion('no', 'Sin certificación', filtros.cert)}${siglas.map((s) => opcion('s:' + s, SIGLAS[s] ? `${s} · ${SIGLAS[s]}` : s, filtros.cert)).join('')}</select></div>
        <div><label>Recinto</label><select name="recinto">${opcion('', 'Todos', filtros.recinto)}${unicos('recinto').map((v) => opcion(v, v, filtros.recinto)).join('')}</select></div>
        <div><label>Zona</label><select name="zona">${opcion('', 'Todas', filtros.zona)}${unicos('zona').map((v) => opcion(v, v, filtros.zona)).join('')}</select></div>
        <div><label>Geolocalización</label><select name="geo">${[['', 'Todos'], ['con', 'Con coordenadas'], ['sin', 'Sin coordenadas'], ['cerca', 'Cerca de un punto']].map(([v, t]) => opcion(v, t, filtros.geo)).join('')}</select></div>
        <div data-cerca><label>Punto (latitud, longitud)</label><input name="punto" value="${esc(filtros.punto)}" placeholder="-0.253000, -79.175000"></div>
        <div data-cerca><label>Distancia máxima (km)</label><input name="km" type="number" min="0.1" step="0.1" value="${esc(filtros.km)}"></div>
        <div data-cerca><button type="button" class="btn" data-ubicacion>Usar mi ubicación</button></div>
        <div><label>Nombre, cédula o código</label><input name="texto" type="search" value="${esc(filtros.texto)}"></div>
      </form>
      <div class="kpis" data-kpis></div>
      <div class="caja"><h3>Productores</h3><div data-padron></div></div>
      <div data-ficha></div>
      ${edita ? `<form class="caja campos" data-nuevo><h3 style="grid-column:1/-1">Registrar apoyo</h3><div><label>Agricultor</label><select name="tercero_id" required></select></div>
        <div><label>Tipo</label><select name="tipo">${Object.entries(APOYOS).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></div>
        <div><label>Detalle</label><input name="descripcion" required></div><div><label>Valor (USD, opcional)</label><input name="valor" type="number" min="0" step="0.01"></div>
        <div><label>Fecha</label><input name="fecha" type="date" value="${fechaLocalEcuador()}" required></div><div><label>¿De dónde sale el dinero?</label><select name="cuenta_id" required>${cuentas.opciones}</select></div><div><button class="btn pri" type="submit">Registrar</button></div></form>
        <p class="suave">Si elige una caja o banco, el valor se descuenta de ahí. No lo anote además como gasto.</p>` : ''}
      <div class="caja"><h3>Apoyos entregados</h3><div data-visor></div><div data-apoyos></div><input type="file" data-archivo accept="image/*,application/pdf" style="display:none"></div>`;

    const form = el.querySelector('[data-filtros]');
    const recargar = () => moduloApoyos(el);
    let ver = [];
    let verApoyos = [];

    function pintar() {
      Object.assign(filtros, Object.fromEntries(new FormData(form)));
      form.querySelectorAll('[data-cerca]').forEach((d) => { d.style.display = filtros.geo === 'cerca' ? '' : 'none'; });
      const centro = filtros.geo === 'cerca' ? coordenadas({ gps: filtros.punto }) : null;
      const distancia = (a) => (centro && coordenadas(a) ? km(centro, coordenadas(a)) : null);
      const texto = filtros.texto.trim().toLowerCase();
      ver = agricultores.filter((a) => {
        const certificada = a.estado_finca === 'certificada';
        if (filtros.cert === 'si' && !certificada) return false;
        if (filtros.cert === 'no' && certificada) return false;
        if (filtros.cert.startsWith('s:') && !(certificada && (a.certificaciones || []).includes(filtros.cert.slice(2)))) return false;
        if (filtros.recinto && (a.recinto || '').trim() !== filtros.recinto) return false;
        if (filtros.zona && (a.zona || '').trim() !== filtros.zona) return false;
        if (filtros.geo === 'con' && !coordenadas(a)) return false;
        if (filtros.geo === 'sin' && coordenadas(a)) return false;
        if (centro && !(distancia(a) !== null && distancia(a) <= Number(filtros.km || 0))) return false;
        return !texto || [a.nombre, a.cedula, a.codigo_finca].join(' ').toLowerCase().includes(texto);
      });
      if (centro) ver.sort((a, b) => distancia(a) - distancia(b));
      const ids = new Set(ver.map((a) => a.id));
      verApoyos = apoyos.filter((x) => ids.has(x.tercero_id));

      el.querySelector('[data-kpis]').innerHTML = `<div class="kpi"><span>Productores</span><b>${ver.length}</b><small>de ${agricultores.length}</small></div>
        <div class="kpi"><span>Hectáreas de cacao</span><b>${ver.reduce((s, a) => s + Number(a.hectareas || 0), 0).toLocaleString('es-EC', { maximumFractionDigits: 2 })}</b></div>
        <div class="kpi"><span>Apoyos</span><b>${verApoyos.length}</b><small>${usd(verApoyos.reduce((s, x) => s + Number(x.valor || 0), 0))} entregado</small></div>`;

      el.querySelector('[data-padron]').innerHTML = tabla(['Agricultor', 'Cédula', 'Código de finca', 'ha cacao', 'Coordenadas', 'Certificación', 'Ingreso al programa', 'Recinto / zona', ''], ver.map((a) => {
        const p = coordenadas(a);
        return `<tr><td><b>${esc(a.nombre)}</b></td><td>${esc(a.cedula || '—')}</td><td>${esc(a.codigo_finca || '—')}</td><td>${a.hectareas ?? '—'}</td>
          <td>${p ? `<a href="https://www.google.com/maps?q=${p[0]},${p[1]}" target="_blank" rel="noopener">${textoCoord(p)}</a>` : '—'}${centro && p ? `<br><span class="suave">a ${distancia(a).toFixed(2)} km</span>` : ''}</td>
          <td>${esc(certificacion(a))}</td><td>${fecha(a.fecha_ingreso_programa)}</td><td>${esc([a.recinto, a.zona].filter(Boolean).join(' · ') || '—')}</td>
          <td>${edita ? `<button type="button" class="btn" data-editar="${esc(a.id)}">Editar</button>` : ''}</td></tr>`;
      }), centro || filtros.geo !== 'cerca' ? 'Ningún productor coincide con los filtros.' : 'Escriba un punto o use su ubicación.');

      el.querySelector('[data-apoyos]').innerHTML = tabla(['Fecha', 'Agricultor', 'Tipo', 'Detalle', 'Valor', 'Evidencia', ''], verApoyos.map((x) => `<tr><td>${fecha(x.fecha)}</td><td>${esc(de(x.tercero_id)?.nombre || '—')}</td><td>${APOYOS[x.tipo]}</td><td>${esc(x.descripcion)}</td><td>${x.valor == null ? '—' : usd(x.valor)}${x.cuenta_id ? `<br><span class="suave">Pagado de ${esc(cuentas.nombre(x.cuenta_id))}</span>` : ''}</td><td style="white-space:nowrap">${x.evidencia ? `<button type="button" class="btn" data-ver="${esc(x.id)}">Ver</button>` : '<span class="suave">Sin evidencia</span>'} ${edita && (!x.evidencia || esAdmin()) ? `<button type="button" class="btn" data-adjuntar="${esc(x.id)}">${x.evidencia ? 'Cambiar' : 'Agregar'}</button>` : ''}</td><td>${esAdmin() ? `<button type="button" class="btn peligro" data-borrar="${esc(x.id)}">Borrar</button>` : ''}</td></tr>`), 'No hay apoyos de estos productores.');

      const sel = el.querySelector('[data-nuevo] select[name="tercero_id"]');
      if (sel) {
        const previo = sel.value;
        sel.innerHTML = '<option value="">Elija un agricultor</option>' + ver.map((a) => opcion(a.id, `${a.nombre} · ${a.codigo_finca || ''}`, previo)).join('');
      }
    }

    function editar(a) {
      const zona = el.querySelector('[data-ficha]');
      zona.innerHTML = `<form class="caja campos"><h3 style="grid-column:1/-1">Datos del programa: ${esc(a.nombre)}</h3>
        <div><label>Recinto</label><input name="recinto" list="listaRecintos" value="${esc(a.recinto || '')}"><datalist id="listaRecintos">${unicos('recinto').map((v) => `<option value="${esc(v)}">`).join('')}</datalist></div>
        <div><label>Zona</label><input name="zona" list="listaZonas" value="${esc(a.zona || '')}"><datalist id="listaZonas">${unicos('zona').map((v) => `<option value="${esc(v)}">`).join('')}</datalist></div>
        <div><label>Fecha de ingreso al programa</label><input name="fecha_ingreso_programa" type="date" value="${esc(a.fecha_ingreso_programa || '')}"></div>
        <div><label>Hectáreas de cacao</label><input name="hectareas" type="number" min="0" step="0.01" value="${esc(a.hectareas ?? '')}"></div>
        <div><label>Coordenadas (latitud, longitud)</label><input name="gps" value="${esc(a.gps || '')}"></div>
        <div><label>Certificaciones</label><span class="checks filtros">${siglas.map((s) => `<label><input type="checkbox" name="certificaciones" value="${esc(s)}" ${a.estado_finca === 'certificada' && (a.certificaciones || []).includes(s) ? 'checked' : ''}> ${esc(s)}</label>`).join('')}</span></div>
        <div class="filtros"><button class="btn pri" type="submit">Guardar</button><button type="button" class="btn" data-cerrar>Cancelar</button></div></form>`;
      const f = zona.querySelector('form');
      f.querySelector('[data-cerrar]').addEventListener('click', () => { zona.innerHTML = ''; });
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const d = new FormData(f);
        const gps = d.get('gps').trim();
        if (gps && !coordenadas({ gps })) return aviso('Las coordenadas deben ser "latitud, longitud".', true);
        const marcadas = d.getAll('certificaciones');
        const cambio = {
          recinto: d.get('recinto').trim() || null, zona: d.get('zona').trim() || null,
          fecha_ingreso_programa: d.get('fecha_ingreso_programa') || null,
          hectareas: d.get('hectareas') === '' ? null : Number(d.get('hectareas')), gps: gps || null,
          certificaciones: marcadas, estado_finca: marcadas.length ? 'certificada' : 'sin_certificar',
        };
        try {
          await pedir(supabaseClient.from('agricultores').update(cambio).eq('id', a.id));
          await recargar();
          aviso('Datos del productor guardados.');
        } catch (err) { aviso(err.message, true); }
      });
      zona.scrollIntoView({ block: 'center' });
    }

    form.addEventListener('submit', (e) => e.preventDefault());
    form.addEventListener('input', pintar);
    form.querySelector('[data-ubicacion]').addEventListener('click', () => {
      if (!navigator.geolocation) return aviso('Este dispositivo no tiene GPS.', true);
      navigator.geolocation.getCurrentPosition((pos) => { form.elements.punto.value = textoCoord([pos.coords.latitude, pos.coords.longitude]); pintar(); },
        () => aviso('No se pudo obtener la ubicación. Revise el permiso del navegador.', true), { enableHighAccuracy: true, timeout: 15000 });
    });
    el.querySelector('[data-padron]').addEventListener('click', (e) => { const b = e.target.closest('[data-editar]'); if (b) editar(de(b.dataset.editar)); });
    let destino = null; // apoyo al que se le va a poner evidencia
    async function mostrar(x) {
      const zona = el.querySelector('[data-visor]');
      const { data, error } = await supabaseClient.storage.from('evidencias').createSignedUrl(x.evidencia, 600);
      if (error) return aviso('No se pudo abrir la evidencia: ' + error.message, true);
      const url = esc(data.signedUrl);
      zona.innerHTML = `<div class="caja" style="margin-bottom:12px"><p><b>${esc(de(x.tercero_id)?.nombre || '')}</b> · ${fecha(x.fecha)} · ${esc(x.descripcion)}</p>
        ${x.evidencia.endsWith('.pdf') ? '' : `<img src="${url}" alt="Evidencia del apoyo" style="max-width:100%;max-height:420px;border-radius:8px">`}
        <div class="filtros"><a class="btn" href="${url}" target="_blank" rel="noopener">Abrir archivo</a><button type="button" class="btn" data-ocultar>Cerrar</button></div></div>`;
      zona.querySelector('[data-ocultar]').addEventListener('click', () => { zona.innerHTML = ''; });
      zona.scrollIntoView({ block: 'center' });
    }
    el.querySelector('[data-apoyos]').addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.ver) return mostrar(apoyos.find((x) => x.id === b.dataset.ver));
      if (b.dataset.adjuntar) { destino = apoyos.find((x) => x.id === b.dataset.adjuntar); return el.querySelector('[data-archivo]').click(); }
      if (!b.dataset.borrar) return;
      const pagado = apoyos.find((y) => y.id === b.dataset.borrar)?.cuenta_id;
      if (!confirm('¿Borrar este registro y su evidencia?' + (pagado ? ' El pago se anula y el dinero vuelve a la cuenta.' : ''))) return;
      try {
        const x = apoyos.find((y) => y.id === b.dataset.borrar);
        await pedir(supabaseClient.from('apoyos_productor').delete().eq('id', x.id));
        await quitarArchivo(x.evidencia);
        await recargar();
      } catch (err) { aviso(err.message, true); }
    });
    el.querySelector('[data-archivo]').addEventListener('change', async (e) => {
      const archivo = e.target.files[0];
      e.target.value = '';
      if (!archivo || !destino) return;
      aviso('Subiendo evidencia…');
      try {
        const ruta = await subir(archivo, destino.id);
        await pedir(supabaseClient.from('apoyos_productor').update({ evidencia: ruta }).eq('id', destino.id));
        await quitarArchivo(destino.evidencia);
        await recargar();
        aviso('Evidencia guardada.');
      } catch (err) { aviso(err.message, true); }
    });
    el.querySelector('[data-nuevo]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const d = Object.fromEntries(new FormData(f));
      const valor = d.valor === '' ? null : Number(d.valor);
      if (d.cuenta_id === 'no') d.cuenta_id = null;
      else if (!(valor > 0)) return aviso('Escriba el valor que va a pagar.', true);
      else if (!confirm(`¿Sacar ${usd(valor)} de ${cuentas.nombre(d.cuenta_id)}?`)) return;
      const boton = f.querySelector('[type="submit"]');
      boton.disabled = true;
      try {
        await pedir(supabaseClient.from('apoyos_productor').insert([{ ...d, valor }]));
        await recargar();
        aviso('Apoyo registrado. Puede agregar la evidencia en la lista de abajo.');
      } catch (err) { boton.disabled = false; aviso(err.message, true); }
    });
    el.querySelector('[data-exp-padron]').addEventListener('click', () => {
      if (!ver.length) return aviso('No hay productores para exportar.', true);
      archivo('productores', CABECERA, ver.map(columnas));
    });
    el.querySelector('[data-exp-apoyos]').addEventListener('click', () => {
      if (!verApoyos.length) return aviso('No hay apoyos para exportar.', true);
      archivo('apoyos', CABECERA + ',fecha_apoyo,tipo_apoyo,detalle,valor,tiene_evidencia', verApoyos.map((x) => [...columnas(de(x.tercero_id)), x.fecha, APOYOS[x.tipo], x.descripcion, x.valor, x.evidencia ? 'si' : 'no']));
    });
    pintar();
  };

  window.exportarProductores = async () => {
    try {
      const lista = await leerAgricultores();
      if (!lista.length) return alert('No hay agricultores para exportar');
      archivo('AcopioCacao_Agricultores', CABECERA + ',telefono,activo', lista.map((a) => [...columnas(a), a.telefono, a.activo !== false ? 'si' : 'no']));
    } catch (err) { alert('No se pudo exportar: ' + err.message); }
  };
})();
