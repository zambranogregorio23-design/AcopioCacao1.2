// Técnico de campo: registrar agricultor, ubicación GPS y recorrido de la finca con su área total
(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => Number(v || 0).toLocaleString('es-EC', { maximumFractionDigits: 2 });
  const coord = (p) => `${p[0].toFixed(6)}, ${p[1].toFixed(6)}`;
  const metros = (a, b) => Math.hypot((a[0] - b[0]) * 110574, (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180));
  const borrador = {
    leer: (id) => { try { return JSON.parse(localStorage.getItem('campo_recorrido_' + id)); } catch { return null; } },
    guardar: (id, v) => { try { v ? localStorage.setItem('campo_recorrido_' + id, JSON.stringify(v)) : localStorage.removeItem('campo_recorrido_' + id); } catch { /* sin almacenamiento */ } },
  };

  function areaHa(pts) {
    if (!pts || pts.length < 3) return 0;
    const lat0 = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const xy = pts.map(([la, lo]) => [lo * 111320 * Math.cos(lat0 * Math.PI / 180), la * 110574]);
    return Math.abs(xy.reduce((s, [x, y], i) => { const [x2, y2] = xy[(i + 1) % xy.length]; return s + x * y2 - x2 * y; }, 0)) / 2 / 10000;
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

  let parar = null; // detiene el recorrido en curso
  const detener = () => { parar?.(); parar = null; };

  const ubicar = () => new Promise((ok, mal) => {
    if (!navigator.geolocation) return mal(new Error('Este dispositivo no tiene GPS.'));
    navigator.geolocation.getCurrentPosition(ok, (e) => mal(new Error('No se pudo obtener la ubicación: ' + e.message)), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  });

  async function cargar(el) {
    detener();
    let lista = [];
    let sinRed = false;
    const { data, error } = await supabaseClient.from('agricultores').select('id, nombre, cedula, codigo_finca, telefono, hectareas, recinto, zona, gps, poligono').order('nombre');
    if (!error && data) {
      lista = data;
      try { localStorage.setItem('campo_agricultores', JSON.stringify(data)); } catch { /* sin almacenamiento */ }
    } else {
      sinRed = true;
      try { lista = JSON.parse(localStorage.getItem('campo_agricultores') || '[]'); } catch { /* sin copia */ }
    }

    el.innerHTML = `<div class="mod-titulo"><h2>Campo</h2></div>
      ${sinRed ? '<p class="suave">Sin conexión: ves la última lista guardada. El recorrido se conserva en este equipo hasta que puedas guardarlo.</p>' : ''}
      <details class="caja" data-nuevo style="margin-bottom:12px"><summary style="font-weight:700;cursor:pointer">+ Registrar agricultor</summary>
        <form class="campos" style="margin-top:10px">
          <div><label>Nombre completo</label><input name="nombre" required></div>
          <div><label>Cédula o RUC</label><input name="cedula" inputmode="numeric" required></div>
          <div><label>Foto (opcional)</label><input type="file" name="archivo" accept="image/*"></div>
          <div><label>Teléfono</label><input name="telefono" inputmode="tel"></div>
          <div><label>Hectáreas de cacao</label><input name="hectareas" type="number" min="0.01" step="0.01"></div>
          <div><label>Recinto</label><input name="recinto"></div>
          <div><label>Zona</label><input name="zona"></div>
          <div><label>Ubicación GPS</label><input name="gps" placeholder="latitud, longitud"><button type="button" class="btn" data-mi-gps>Usar mi ubicación</button></div>
          <div><button type="submit" class="btn pri">Guardar agricultor</button></div>
        </form></details>
      <div class="caja"><h3>Fincas</h3><input type="search" data-buscar placeholder="Buscar por nombre, cédula o código" style="width:100%;margin-bottom:8px">
        <div data-lista></div></div>
      <div data-finca></div>`;

    const zonaFinca = el.querySelector('[data-finca]');
    const pintar = () => {
      const q = el.querySelector('[data-buscar]').value.trim().toLowerCase();
      const ver = lista.filter((a) => !q || [a.nombre, a.cedula, a.codigo_finca].some((v) => String(v || '').toLowerCase().includes(q)));
      el.querySelector('[data-lista]').innerHTML = ver.length ? ver.slice(0, 50).map((a) => `<button type="button" class="btn" data-id="${esc(a.id)}" style="display:block;width:100%;text-align:left;margin-bottom:6px">
          <b>${esc(a.nombre)}</b><br><span class="suave">${esc(a.codigo_finca || '')} · ${a.poligono ? 'Área total ' + num(areaHa(a.poligono)) + ' ha' : a.gps ? 'Con ubicación, sin recorrido' : 'Sin ubicación'}</span></button>`).join('')
        + (ver.length > 50 ? '<p class="suave">Hay más resultados: escribe para afinar la búsqueda.</p>' : '') : '<p class="suave">No hay agricultores.</p>';
    };
    el.querySelector('[data-buscar]').addEventListener('input', pintar);
    el.querySelector('[data-lista]').addEventListener('click', (e) => {
      const b = e.target.closest('[data-id]');
      if (b) finca(zonaFinca, lista.find((a) => a.id === b.dataset.id), () => cargar(el));
    });
    pintar();

    const form = el.querySelector('form');
    form.querySelector('[data-mi-gps]').addEventListener('click', async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true;
      try { const { coords } = await ubicar(); form.elements.gps.value = coord([coords.latitude, coords.longitude]); }
      catch (e) { alert(e.message); }
      b.disabled = false;
    });
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(form));
      delete d.archivo;
      const archivo = form.elements.archivo.files[0];
      Object.keys(d).forEach((k) => { d[k] = d[k].trim() || null; });
      if (!d.nombre || !d.cedula) return alert('Escribe el nombre y la cédula.');
      const falla = window.errorAgricultor(d.cedula, d.hectareas, d.hectareas ?? '', d.gps);
      if (falla) return alert(falla);
      d.hectareas = d.hectareas ? Number(d.hectareas) : null;
      const fila = { ...d, activo: true, centro_id: centroIdActual };
      ev.submitter.disabled = true;
      try {
        if (navigator.onLine === false) {
          const id = crypto.randomUUID();
          if (archivo) alert('Sin conexión: se guarda sin foto. Podrá agregarse después en la oficina.');
          await window.offline.encolar('agricultor', { id, ...fila }, { id });
          alert('Sin conexión: el agricultor quedó guardado para sincronizar.');
          form.reset();
          return;
        }
        if (archivo) fila.foto = await window.fotos.subir(archivo);
        const { data: creado, error: mal } = await supabaseClient.from('agricultores').insert([fila]).select('codigo_finca').single();
        if (mal) return alert(mal.code === '23505' ? 'Ya hay un agricultor con esa cédula.' : mal.message);
        alert('Agricultor registrado. Código de finca: ' + creado.codigo_finca);
        await cargar(el);
      } catch (e) { alert(e.message); } finally { ev.submitter.disabled = false; }
    });
  }

  function finca(zona, a, recargar) {
    detener();
    let puntos = borrador.leer(a.id) || (a.poligono || []).slice();
    let cambiado = Boolean(borrador.leer(a.id));
    zona.innerHTML = `<div class="caja" style="margin-top:12px">
      <div class="mod-titulo"><h3>${esc(a.nombre)} · ${esc(a.codigo_finca || '')}</h3><button type="button" class="btn" data-cerrar>Cerrar</button></div>
      <details data-editar style="margin-bottom:10px"><summary style="font-weight:700;cursor:pointer">Editar datos del agricultor</summary>
        <form class="campos" data-datos style="margin-top:8px">
          <div><label>Nombre completo</label><input name="nombre" value="${esc(a.nombre)}" required></div>
          <div><label>Teléfono</label><input name="telefono" inputmode="tel" value="${esc(a.telefono)}"></div>
          <div><label>Hectáreas de cacao</label><input name="hectareas" type="number" min="0.01" step="0.01" value="${esc(a.hectareas)}"></div>
          <div><label>Recinto</label><input name="recinto" value="${esc(a.recinto)}"></div>
          <div><label>Zona</label><input name="zona" value="${esc(a.zona)}"></div>
          <div><label>Cambiar foto (opcional)</label><input type="file" name="archivo" accept="image/*"></div>
          <div><button type="submit" class="btn pri">Guardar cambios</button></div>
        </form></details>
      <p class="suave">Ubicación: <span data-gps>${esc(a.gps || 'sin registrar')}</span></p>
      <button type="button" class="btn" data-ubicar>Guardar mi ubicación GPS aquí</button>
      <h3 style="margin-top:14px">Recorrer la finca</h3>
      <p class="suave">Camina por el borde de la finca. Pulsa «Iniciar recorrido» para marcar mientras caminas, o «Marcar punto» en cada esquina. Mantén la pantalla encendida.</p>
      <div class="filtros"><button type="button" class="btn pri" data-iniciar>Iniciar recorrido</button><button type="button" class="btn" data-marcar>Marcar punto</button>
        <button type="button" class="btn" data-quitar>Quitar último</button><button type="button" class="btn" data-borrar>Empezar de nuevo</button></div>
      <p class="suave" data-estado></p>
      <div class="kpi" style="margin:8px 0"><span>Área total de la finca</span><b data-area></b><small data-puntos></small></div>
      <div data-dibujo></div>
      <button type="button" class="btn pri" data-guardar style="margin-top:8px">Guardar recorrido</button></div>`;
    const $ = (n) => zona.querySelector(`[data-${n}]`);
    const estado = (t) => { $('estado').textContent = t; };

    function dibujar() {
      $('area').textContent = puntos.length >= 3 ? num(areaHa(puntos)) + ' ha' : '—';
      $('puntos').textContent = `${puntos.length} puntos${cambiado ? ' · sin guardar' : ''}`;
      let svg = '';
      if (puntos.length > 1) {
        const k = Math.cos(puntos[0][0] * Math.PI / 180);
        const xs = puntos.map((p) => p[1] * k), ys = puntos.map((p) => -p[0]);
        const [mx, my] = [Math.min(...xs), Math.min(...ys)];
        const e = 180 / (Math.max(Math.max(...xs) - mx, Math.max(...ys) - my) || 1);
        svg = `<svg viewBox="0 0 200 200" style="width:100%;max-width:260px;height:auto" role="img" aria-label="Forma de la finca"><polygon points="${xs.map((x, i) => [10 + (x - mx) * e, 10 + (ys[i] - my) * e]).join(' ')}" fill="#dcfae6" stroke="#1f8a5b" stroke-width="2"/></svg>`;
      }
      $('dibujo').innerHTML = svg;
    }
    function agregar(p) {
      puntos.push([Number(p[0].toFixed(6)), Number(p[1].toFixed(6))]);
      cambiado = true;
      borrador.guardar(a.id, puntos);
      dibujar();
    }
    function fin() { detener(); $('iniciar').textContent = 'Iniciar recorrido'; }

    dibujar();
    $('datos').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const form = ev.target;
      if (navigator.onLine === false) return alert('Sin conexión: guarde los cambios cuando vuelva Internet.');
      const d = Object.fromEntries(new FormData(form));
      delete d.archivo;
      Object.keys(d).forEach((k) => { d[k] = d[k].trim() || null; });
      if (!d.nombre) return alert('Escriba el nombre.');
      d.hectareas = d.hectareas ? Number(d.hectareas) : null;
      ev.submitter.disabled = true;
      try {
        const archivo = form.elements.archivo.files[0];
        if (archivo) d.foto = await window.fotos.subir(archivo);
        const { error } = await supabaseClient.from('agricultores').update(d).eq('id', a.id);
        if (error) return alert(error.message);
        alert('Datos guardados.');
        await recargar();
      } catch (e) { alert(e.message); } finally { ev.submitter.disabled = false; }
    });
    $('cerrar').addEventListener('click', () => { detener(); zona.innerHTML = ''; });
    $('iniciar').addEventListener('click', () => {
      if (parar) { fin(); return estado('Recorrido detenido. Revisa la forma y pulsa «Guardar recorrido».'); }
      if (!navigator.geolocation) return estado('Este dispositivo no tiene GPS.');
      estado('Buscando señal GPS…');
      const vigia = navigator.geolocation.watchPosition(({ coords }) => {
        if (!zona.isConnected || zona.offsetParent === null) return fin(); // salió de la pantalla
        if (coords.accuracy > 20) return estado(`Señal débil (precisión ${Math.round(coords.accuracy)} m). Esperando…`);
        const p = [coords.latitude, coords.longitude];
        const u = puntos[puntos.length - 1];
        if (!u || metros(u, p) >= Math.max(8, coords.accuracy)) agregar(p);
        estado(`Recorriendo… precisión ${Math.round(coords.accuracy)} m.`);
      }, (e) => {
        if (e.code === 1) { fin(); return estado('Activa el permiso de ubicación para recorrer la finca.'); }
        estado('Señal GPS perdida por un momento. Sigue caminando…');
      }, { enableHighAccuracy: true, maximumAge: 0 });
      let candado = null;
      navigator.wakeLock?.request('screen').then((c) => { candado = c; }).catch(() => {});
      parar = () => { navigator.geolocation.clearWatch(vigia); candado?.release().catch(() => {}); };
      $('iniciar').textContent = 'Terminar recorrido';
    });
    $('marcar').addEventListener('click', async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true;
      try {
        const { coords } = await ubicar();
        agregar([coords.latitude, coords.longitude]);
        estado(`Punto marcado (precisión ${Math.round(coords.accuracy)} m).${coords.accuracy > 20 ? ' Señal débil: quítalo y vuelve a marcar.' : ''}`);
      } catch (e) { estado(e.message); }
      b.disabled = false;
    });
    $('quitar').addEventListener('click', () => { puntos.pop(); cambiado = true; borrador.guardar(a.id, puntos); dibujar(); });
    $('borrar').addEventListener('click', () => {
      if (puntos.length && !confirm('¿Borrar los puntos y empezar de nuevo?')) return;
      fin(); puntos = []; cambiado = true; borrador.guardar(a.id, puntos); dibujar(); estado('');
    });

    const enviar = async (cambio, mensaje) => {
      if (navigator.onLine === false) return estado('Sin conexión. El recorrido queda en este equipo; guárdalo cuando vuelva Internet.');
      const { error } = await supabaseClient.from('agricultores').update(cambio).eq('id', a.id);
      if (error) return estado(error.message);
      if (cambio.poligono) borrador.guardar(a.id, null);
      alert(mensaje);
      await recargar();
    };
    $('ubicar').addEventListener('click', async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true;
      try {
        const { coords } = await ubicar();
        const gps = coord([coords.latitude, coords.longitude]);
        if (confirm(`¿Guardar esta ubicación (precisión ${Math.round(coords.accuracy)} m)?\n${gps}`)) await enviar({ gps }, 'Ubicación guardada.');
      } catch (e) { estado(e.message); }
      b.disabled = false;
    });
    $('guardar').addEventListener('click', async (ev) => {
      fin();
      if (puntos.length < 3) return estado('Se necesitan al menos 3 puntos.');
      if (seCruza(puntos)) return estado('Las líneas se cruzan. Quita puntos o vuelve a recorrer el borde en orden.');
      const b = ev.currentTarget;
      b.disabled = true;
      await enviar({ poligono: puntos, gps: a.gps || coord(puntos[0]) }, `Recorrido guardado. Área total: ${num(areaHa(puntos))} ha.`);
      b.disabled = false;
    });
    zona.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  window.moduloCampo = cargar;
})();
