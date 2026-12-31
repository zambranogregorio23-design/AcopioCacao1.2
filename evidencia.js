// Fotos de evidencia al pesar, recibir y despachar. No se reemplazan ni se borran: solo el administrador las anula.
(function () {
  'use strict';

  const TITULOS = { pesaje: 'Foto de la balanza', recepcion: 'Foto de lo recibido', despacho: 'Foto del despacho' };
  const db = () => supabaseClient;
  const almacen = () => supabaseClient.storage.from('evidencia-operacion');
  const fecha = (v) => new Date(v).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'short', timeStyle: 'short' });
  const crear = (tag, props, estilo) => { const e = Object.assign(document.createElement(tag), props); if (estilo) e.style.cssText = estilo; return e; };

  // reduce la foto y le estampa la fecha y hora en que se cargó
  async function preparar(archivo) {
    const img = await createImageBitmap(archivo).catch(() => null);
    if (!img) throw new Error('El archivo no es una foto válida.');
    const k = Math.min(1, 1280 / Math.max(img.width, img.height));
    const c = crear('canvas', { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, c.width, c.height);
    const alto = Math.max(18, Math.round(c.width / 36));
    g.fillStyle = 'rgba(0,0,0,.6)';
    g.fillRect(0, c.height - alto * 1.6, c.width, alto * 1.6);
    g.fillStyle = '#fff';
    g.font = `${alto}px sans-serif`;
    g.fillText('AcopioCacao · ' + fecha(Date.now()), alto / 2, c.height - alto / 2);
    return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.8));
  }

  async function subir(tipo, ref, archivo) {
    const { data: empresa, error: e0 } = await db().rpc('mi_empresa');
    if (e0 || !empresa) throw new Error('No se pudo identificar su empresa.');
    const ruta = `${empresa}/${tipo}/${crypto.randomUUID()}.jpg`;
    const { error } = await almacen().upload(ruta, await preparar(archivo), { contentType: 'image/jpeg' });
    if (error) throw new Error('No se pudo subir la foto: ' + error.message);
    const r = await db().from('fotos_evidencia').insert([{ tipo, ref_id: String(ref), archivo: ruta }]);
    if (r.error) throw new Error('No se pudo registrar la foto: ' + r.error.message);
  }

  const listar = async (tipo, ref) => {
    const { data, error } = await db().from('fotos_evidencia').select('id, archivo, creado_en').eq('tipo', tipo).eq('ref_id', String(ref)).eq('anulada', false).order('creado_en');
    if (error) throw new Error(error.message);
    return data || [];
  };

  async function pintarHueco(h) {
    const { evid: tipo, ref } = h.dataset;
    const caja = crear('div', {}, 'display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start;margin:6px 0');
    const nota = crear('p', { className: 'text-xs text-gray-500' });
    const tomar = crear('button', { type: 'button', className: 'btn btn-outline px-3 py-2 text-xs', textContent: '📷 ' + TITULOS[tipo] });
    h.replaceChildren(tomar, caja, nota);
    tomar.addEventListener('click', () => {
      if (navigator.onLine === false) { nota.textContent = 'Sin conexión: la foto necesita Internet.'; return; }
      const input = crear('input', { type: 'file', accept: 'image/*' });
      input.setAttribute('capture', 'environment'); // en el teléfono abre la cámara
      input.addEventListener('change', async () => {
        if (!input.files[0]) return;
        tomar.disabled = true;
        nota.textContent = 'Subiendo foto…';
        try { await subir(tipo, ref, input.files[0]); await pintarHueco(h); } catch (e) { nota.textContent = e.message; tomar.disabled = false; }
      });
      input.click();
    });
    if (navigator.onLine === false) return;
    try {
      const fotos = await listar(tipo, ref);
      if (!fotos.length) return;
      const [{ data: urls }, { data: admin }] = await Promise.all([almacen().createSignedUrls(fotos.map((f) => f.archivo), 3600), db().rpc('es_admin')]);
      const url = Object.fromEntries((urls || []).map((x) => [x.path, x.signedUrl]));
      fotos.forEach((f) => {
        if (!url[f.archivo]) return;
        const marco = crear('div', {}, 'text-align:center;font-size:11px');
        const a = crear('a', { href: url[f.archivo], target: '_blank', rel: 'noopener' });
        a.append(crear('img', { src: url[f.archivo], alt: TITULOS[tipo] }, 'width:84px;height:84px;object-fit:cover;border-radius:8px'));
        marco.append(a, crear('div', { textContent: fecha(f.creado_en) }));
        if (admin) {
          const x = crear('button', { type: 'button', textContent: 'Anular' }, 'color:#b91c1c;text-decoration:underline');
          x.addEventListener('click', async () => {
            if (!confirm('La foto se marcará como anulada; no se borra. ¿Continuar?')) return;
            const { error } = await db().from('fotos_evidencia').update({ anulada: true }).eq('id', f.id);
            if (error) nota.textContent = error.message; else await pintarHueco(h);
          });
          marco.append(x);
        }
        caja.append(marco);
      });
    } catch (e) { nota.textContent = 'No se pudieron ver las fotos: ' + e.message; }
  }

  const pintar = (zona) => Promise.all([...zona.querySelectorAll('[data-evid]')].map(pintarHueco));

  // para los lugares que muestran las fotos solo al pedirlas
  function abrir(boton, tipo, ref) {
    const h = document.createElement('div');
    h.dataset.evid = tipo;
    h.dataset.ref = ref;
    boton.replaceWith(h);
    pintarHueco(h);
  }

  // bytes de cada foto, para adjuntarlas al paquete de un embarque
  async function descargar(tipo, ref) {
    const salida = [];
    for (const f of await listar(tipo, ref)) {
      const { data, error } = await almacen().download(f.archivo);
      if (error) throw new Error(error.message);
      salida.push(new Uint8Array(await data.arrayBuffer()));
    }
    return salida;
  }

  window.evidencia = { pintar, abrir, descargar };
})();
