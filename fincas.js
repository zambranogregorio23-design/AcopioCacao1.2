// Código de finca: código de barras (Code 128), carnet imprimible y escaneo.
(function () {
  'use strict';

  // Anchos de Code 128: mayúscula = barra, minúscula = espacio; A=1 ... D=4
  const PATRONES = 'BaBbBb,BbBaBb,BbBbBa,AbAbBc,AbAcBb,AcAbBb,AbBbAc,AbBcAb,AcBbAb,BbAbAc,BbAcAb,BcAbAb,AaBbCb,AbBaCb,AbBbCa,AaCbBb,AbCaBb,AbCbBa,BbCbAa,BbAaCb,BbAbCa,BaCbAb,BbCaAb,CaBaCa,CaAbBb,CbAaBb,CbAbBa,CaBbAb,CbBaAb,CbBbAa,BaBaBc,BaBcBa,BcBaBa,AaAcBc,AcAaBc,AcAcBa,AaBcAc,AcBaAc,AcBcAa,BaAcAc,BcAaAc,BcAcAa,AaBaCc,AaBcCa,AcBaCa,AaCaBc,AaCcBa,AcCaBa,CaCaBa,BaAcCa,BcAaCa,BaCaAc,BaCcAa,BaCaCa,CaAaBc,CaAcBa,CcAaBa,CaBaAc,CaBcAa,CcBaAa,CaDaAa,BbAdAa,DcAaAa,AaAbBd,AaAdBb,AbAaBd,AbAdBa,AdAaBb,AdAbBa,AaBbAd,AaBdAb,AbBaAd,AbBdAa,AdBaAb,AdBbAa,BdAbAa,BbAaAd,DaCaAa,BdAaAb,AcDaAa,AaAbDb,AbAaDb,AbAbDa,AaDbAb,AbDaAb,AbDbAa,DaAbAb,DbAaAb,DbAbAa,BaBaDa,BaDaBa,DaBaBa,AaAaDc,AaAcDa,AcAaDa,AaDaAc,AaDcAa,DaAaAc,DaAcAa,AaCaDa,AaDaCa,CaAaDa,DaAaCa,BaAdAb,BaAbAd,BaAbCb,BcCaAaB'.split(',');

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function barrasSVG(texto) {
    const valores = [...String(texto)].map((c) => c.charCodeAt(0) - 32);
    if (!valores.length || valores.some((v) => v < 0 || v > 94)) return '';
    const control = valores.reduce((suma, v, i) => suma + v * (i + 1), 104) % 103;
    let x = 10; // zona en blanco obligatoria
    let barras = '';
    [104, ...valores, control, 106].forEach((v) => {
      for (const letra of PATRONES[v]) {
        const ancho = letra.toUpperCase().charCodeAt(0) - 64;
        if (letra === letra.toUpperCase()) barras += `<rect x="${x}" y="0" width="${ancho}" height="50"/>`;
        x += ancho;
      }
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x + 10} 50" width="100%" height="70" preserveAspectRatio="none" shape-rendering="crispEdges" style="background:#fff;fill:#000">${barras}</svg>`;
  }

  const carnet = (a) => `<div class="carnet"><b>${esc(a.nombre)}</b><span>C.I. ${esc(a.cedula)}</span>${barrasSVG(a.codigo_finca)}<strong>${esc(a.codigo_finca)}</strong></div>`;

  function imprimir(lista) {
    const conCodigo = lista.filter((a) => a.codigo_finca && barrasSVG(a.codigo_finca));
    if (!conCodigo.length) return alert('No hay agricultores con código de finca.');
    document.getElementById('hojaCarnets')?.remove();
    const hoja = document.createElement('div');
    hoja.id = 'hojaCarnets';
    hoja.innerHTML = conCodigo.map(carnet).join('');
    document.body.appendChild(hoja);
    document.body.classList.add('solo-carnets');
    const fin = () => { document.body.classList.remove('solo-carnets'); hoja.remove(); window.removeEventListener('afterprint', fin); };
    window.addEventListener('afterprint', fin);
    window.print();
  }

  async function agricultores() {
    try {
      const { data, error } = await supabaseClient.from('agricultores').select('*').eq('centro_id', centroIdActual).order('nombre');
      if (!error && data) return data;
    } catch (_) { /* sin conexión: usar la copia guardada */ }
    try { return JSON.parse(localStorage.getItem('cache_agricultores') || '[]'); } catch (_) { return []; }
  }

  async function buscarPorCodigo(codigo) {
    const c = String(codigo || '').trim().toLowerCase();
    if (!c) return null;
    const enMemoria = agricultoresCache.find((a) => (a.codigo_finca || '').toLowerCase() === c);
    return enMemoria || (await agricultores()).find((a) => (a.codigo_finca || '').toLowerCase() === c) || null;
  }

  function comprarA(a) {
    document.getElementById('tabComprar').click();
    if (!agricultoresCache.some((x) => x.id === a.id)) agricultoresCache.push(a);
    seleccionarAgricultor(a.id);
  }

  // ---------- ventana de escaneo ----------
  let flujo = null;
  function cerrar() {
    flujo?.getTracks().forEach((t) => t.stop());
    flujo = null;
    document.getElementById('visorCodigo')?.remove();
  }

  async function abrirEscaner(paraCompra) {
    cerrar();
    const v = document.createElement('div');
    v.id = 'visorCodigo';
    v.innerHTML = `<div class="caja">
      <div class="mod-titulo"><h3>Escanear código de finca</h3><button type="button" class="btn" data-cerrar>Cerrar</button></div>
      <video playsinline muted class="hidden"></video>
      <p class="suave" data-estado>Usa un lector de códigos o escribe el código y pulsa Enter.</p>
      <form class="filtros"><input name="codigo" placeholder="F-000001" autocomplete="off" style="flex:1"><button class="btn pri" type="submit">Buscar</button></form>
      <div data-resultado></div></div>`;
    document.body.appendChild(v);
    const estado = v.querySelector('[data-estado]');
    const entrada = v.querySelector('input');
    v.querySelector('[data-cerrar]').addEventListener('click', cerrar);
    entrada.focus();

    async function encontrado(codigo) {
      const a = await buscarPorCodigo(codigo);
      if (!a) { v.querySelector('[data-resultado]').innerHTML = `<p class="suave">No hay ningún agricultor con el código <b>${esc(codigo)}</b>.</p>`; return false; }
      if (paraCompra) {
        if (a.activo === false) { v.querySelector('[data-resultado]').innerHTML = `<p class="suave"><b>${esc(a.nombre)}</b> está inactivo.</p>`; return false; }
        cerrar();
        comprarA(a);
        return true;
      }
      v.querySelector('[data-resultado]').innerHTML = `${carnet(a)}
        <div class="filtros" style="margin-top:8px">${a.activo === false ? '<span class="chip mal">Inactivo</span>' : '<button type="button" class="btn pri" data-comprar>Comprarle</button>'}
        <button type="button" class="btn" data-ver>Ver información</button></div>`;
      v.querySelector('[data-comprar]')?.addEventListener('click', () => { cerrar(); comprarA(a); });
      v.querySelector('[data-ver]').addEventListener('click', () => { cerrar(); verInfoAgricultor(a.id); });
      return true;
    }
    v.querySelector('form').addEventListener('submit', (ev) => { ev.preventDefault(); encontrado(entrada.value.trim()); entrada.select(); });

    // cámara: solo en navegadores con detector de códigos incorporado
    if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) {
      estado.textContent = 'Este navegador no lee códigos con la cámara. Usa un lector de códigos o escribe el código.';
      return;
    }
    try {
      const camara = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (!v.isConnected) { camara.getTracks().forEach((t) => t.stop()); return; }
      flujo = camara;
      const video = v.querySelector('video');
      video.srcObject = camara;
      video.classList.remove('hidden');
      await video.play();
      estado.textContent = 'Apunta la cámara al código de barras.';
      const detector = new BarcodeDetector({ formats: ['code_128'] });
      let ultimo = '';
      const leer = async () => {
        if (!v.isConnected) return;
        const codigos = await detector.detect(video).catch(() => []);
        const texto = codigos[0]?.rawValue;
        if (texto && texto !== ultimo) { ultimo = texto; if (await encontrado(texto) && paraCompra) return; }
        setTimeout(leer, 300);
      };
      leer();
    } catch (e) {
      estado.textContent = 'No se pudo usar la cámara. Usa un lector o escribe el código.';
    }
  }

  // ---------- carnet al registrar ----------
  function mostrarNuevo(a) {
    cerrar();
    const v = document.createElement('div');
    v.id = 'visorCodigo';
    v.innerHTML = `<div class="caja"><div class="mod-titulo"><h3>Agricultor registrado</h3><button type="button" class="btn" data-cerrar>Cerrar</button></div>
      <p class="suave">Se le asignó el código de finca <b>${esc(a.codigo_finca)}</b>.</p>${carnet(a)}<button type="button" class="btn pri" data-imprimir>Imprimir carnet</button></div>`;
    document.body.appendChild(v);
    v.querySelector('[data-cerrar]').addEventListener('click', cerrar);
    v.querySelector('[data-imprimir]').addEventListener('click', () => { cerrar(); imprimir([a]); });
  }

  // ---------- botones en las pantallas existentes ----------
  function boton(texto, accion) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = texto;
    b.addEventListener('click', accion);
    return b;
  }

  const buscador = document.getElementById('buscarAgricultor');
  buscador.before(boton('Buscar por carnet (código de barras)', () => abrirEscaner(true)));
  // un lector físico escribe el código en el buscador y envía Enter
  buscador.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const a = await buscarPorCodigo(buscador.value);
    if (a && a.activo !== false) comprarA(a);
  });

  const lista = document.getElementById('contenedorAgricultores');
  const barra = document.createElement('div');
  barra.className = 'filtros';
  barra.style.marginBottom = '8px';
  barra.append(boton('Escanear código', () => abrirEscaner(false)), boton('Imprimir carnets', async () => imprimir((await agricultores()).filter((a) => a.activo !== false))));
  lista.before(barra);

  const verOriginal = window.verInfoAgricultor;
  window.verInfoAgricultor = async (id) => {
    await verOriginal(id);
    const a = (await agricultores()).find((x) => x.id === id);
    if (!a?.codigo_finca) return;
    const zona = document.getElementById('modalAgricultorContenido');
    zona.insertAdjacentHTML('beforeend', carnet(a));
    zona.appendChild(boton('Imprimir carnet', () => imprimir([a])));
  };

  window.fincas = { barrasSVG, abrirEscaner, buscarPorCodigo, mostrarNuevo };
})();
