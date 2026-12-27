// Control del día: compras por producto y por agricultor, filtradas por fechas
(() => {
  const COLORES = { seco: '#5b3a1a', semiseco: '#8a5a2b', escurrido: '#b7793d', baba: '#d9a566', monilla: '#6b7280', pimienta: '#15803d', cafe: '#b91c1c', maracuya: '#eab308', otro: '#2563eb' };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (n) => '$' + Number(n || 0).toFixed(2);
  const num = (n) => Number(n || 0).toFixed(2);
  const diaEc = (v) => new Date(v).toLocaleDateString('en-CA', { timeZone: 'America/Guayaquil' });
  const hoy = () => diaEc(Date.now());
  const fechaCorta = (iso) => iso.split('-').reverse().join('/');
  const hora = (v) => new Date(v).toLocaleTimeString('es-EC', { timeZone: 'America/Guayaquil', hour: '2-digit', minute: '2-digit' });
  const clave = (p) => claveProductoConversion(p) || 'otro';
  const nombreClave = (c) => (PRODUCTOS_CONVERSION.find(([k]) => k === c) || [c, 'Otro'])[1];
  const qq = (f) => Number(f.kg || 0) / 45.359237;
  const cantidad = (f) => (f.unidad === 'kg' ? `${num(f.kg)} kg` : `${num(Number(f.kg || 0) / 0.45359237)} lb`);
  const sumar = (filas, fn) => filas.reduce((s, f) => s + fn(f), 0);
  const agrupar = (filas, llave) => filas.reduce((m, f) => m.set(llave(f), [...(m.get(llave(f)) || []), f]), new Map());

  let filas = [];
  let visibles = [];
  let turno = 0;
  const graficos = {};

  function rango(tipo) {
    const h = hoy();
    if (tipo === 'hoy') return [h, h];
    if (tipo === 'semana') return [diaEc(Date.now() - 6 * 864e5), h];
    if (tipo === 'anio') return [h.slice(0, 4) + '-01-01', h];
    return [h.slice(0, 8) + '01', h];
  }

  function armar(zona) {
    const [desde, hasta] = rango('mes');
    zona.innerHTML = `
      <div class="card">
        <h3 class="text-base font-bold mb-2">Buscar compras por fecha</h3>
        <div class="flex flex-wrap gap-2 mb-2">${[['hoy', 'Hoy'], ['semana', '7 días'], ['mes', 'Este mes'], ['anio', 'Este año']].map(([k, t]) => `<button type="button" class="btn-outline px-3 py-1.5 text-xs" data-rango="${k}">${t}</button>`).join('')}</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px">
          <label class="text-xs">Desde<input type="date" data-f="desde" value="${desde}"></label>
          <label class="text-xs">Hasta<input type="date" data-f="hasta" value="${hasta}"></label>
          <label class="text-xs">Centro<select data-f="centro"><option value="">Todos los centros</option></select></label>
          <label class="text-xs">Producto<select data-f="producto"><option value="">Todos los productos</option>${PRODUCTOS_CONVERSION.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
          <label class="text-xs">Agricultor, cédula o número<input type="search" data-f="texto" placeholder="Buscar"></label>
        </div>
        <p class="text-sm mt-2" data-resumen>Cargando…</p>
      </div>
      <div class="card"><h3 class="text-base font-bold mb-2">Compras por producto</h3><div class="overflow-x-auto" data-productos></div></div>
      <div class="card"><h3 class="text-base font-bold mb-1">Compras por fecha y producto (quintales)</h3><p class="text-xs text-gray-500 mb-2" data-titulo-fecha></p><div style="height:280px"><canvas data-g="fecha"></canvas></div></div>
      <div class="card"><h3 class="text-base font-bold mb-1">Qué vendió cada agricultor (quintales)</h3><p class="text-xs text-gray-500 mb-2">Los 10 que más vendieron en el período; cada color es un producto.</p><div style="height:360px"><canvas data-g="agricultor"></canvas></div><div class="overflow-x-auto mt-3" data-agricultores></div></div>
      <div class="card"><div class="flex justify-between items-center gap-2 mb-2"><h3 class="text-base font-bold">Detalle de compras</h3><button type="button" class="btn-outline px-3 py-1.5 text-xs" data-csv>Exportar Excel</button></div><div class="overflow-x-auto" data-detalle></div></div>`;

    zona.querySelectorAll('[data-rango]').forEach((b) => b.addEventListener('click', () => {
      [zona.querySelector('[data-f="desde"]').value, zona.querySelector('[data-f="hasta"]').value] = rango(b.dataset.rango);
      cargar();
    }));
    zona.querySelectorAll('[data-f]').forEach((i) => i.addEventListener(i.type === 'search' ? 'input' : 'change', () => (['producto', 'texto'].includes(i.dataset.f) ? pintar() : cargar())));
    zona.querySelector('[data-csv]').addEventListener('click', () => {
      if (!visibles.length) return alert('No hay compras para exportar.');
      const celda = (v) => { let t = String(v ?? ''); if (/^[=+\-@]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
      descargarCSV(`compras_${valor('desde')}_${valor('hasta')}.csv`, ['fecha,hora,numero,centro,agricultor,cedula,producto,cantidad,quintales,precio,total',
        ...visibles.map((f) => [diaEc(f.fecha), hora(f.fecha), f.numero, f.sucursal, f.agricultor, f.cedula, f.producto, cantidad(f), num(qq(f)), f.precio, f.total].map(celda).join(','))].join('\n'));
    });
    supabaseClient.from('agencias_bodegas').select('id, nombre').eq('activa', true).neq('tipo', 'TRANSITO').order('nombre').then(({ data }) => {
      zona.querySelector('[data-f="centro"]').insertAdjacentHTML('beforeend', (data || []).filter((b) => !window.miSucursal || b.id === window.miSucursal).map((b) => `<option value="${esc(b.id)}">${esc(b.nombre)}</option>`).join(''));
      if (window.miSucursal) zona.querySelector('[data-f="centro"] option[value=""]').remove();
      seguirSucursal();
    });
  }

  // el filtro de centro sigue al selector de sucursal de arriba
  function seguirSucursal() {
    const elegido = document.getElementById('verSucursal')?.value || '';
    const sel = zonaReporte()?.querySelector('[data-f="centro"]');
    if (!sel || sel.value === elegido || ![...sel.options].some((o) => o.value === elegido)) return;
    sel.value = elegido;
    cargar();
  }
  document.getElementById('verSucursal')?.addEventListener('change', seguirSucursal);

  const zonaReporte = () => document.getElementById('reporteControl');
  const valor = (n) => zonaReporte().querySelector(`[data-f="${n}"]`).value;

  async function cargar() {
    const zona = zonaReporte();
    if (!zona) return;
    if (!zona.childElementCount) armar(zona);
    const desde = valor('desde');
    const hasta = valor('hasta');
    const aviso = zona.querySelector('[data-resumen]');
    if (!desde || !hasta || desde > hasta) { aviso.textContent = 'Revise las fechas: "Desde" debe ser anterior o igual a "Hasta".'; return; }
    const mio = ++turno;
    const { data, error } = await supabaseClient.rpc('reporte_compras', { p_desde: desde, p_hasta: hasta, p_bodega: valor('centro') || null });
    if (mio !== turno) return;
    filas = error || !Array.isArray(data) ? [] : data;
    pintar();
    if (error) aviso.textContent = 'No se pudieron cargar las compras. Revise su conexión.';
  }

  const tabla = (cabeceras, cuerpo, vacio = 'No hay compras con esos filtros.') => (cuerpo.length
    ? `<table class="w-full text-xs text-left"><thead><tr class="text-gray-500 border-b">${cabeceras.map((c) => `<th class="py-1.5 pr-3">${c}</th>`).join('')}</tr></thead><tbody class="divide-y">${cuerpo.join('')}</tbody></table>`
    : `<p class="text-xs text-gray-500">${vacio}</p>`);
  const fila = (celdas) => `<tr>${celdas.map((c) => `<td class="py-1.5 pr-3">${c}</td>`).join('')}</tr>`;

  function grafico(nombre, etiquetas, grupos, horizontal) {
    if (!window.Chart) return;
    graficos[nombre]?.destroy();
    const presentes = [...new Set(grupos.flat().map((f) => clave(f.producto)))];
    graficos[nombre] = new Chart(zonaReporte().querySelector(`[data-g="${nombre}"]`), {
      type: 'bar',
      data: { labels: etiquetas, datasets: presentes.map((c) => ({ label: nombreClave(c), backgroundColor: COLORES[c], data: grupos.map((g) => Number(num(sumar(g.filter((f) => clave(f.producto) === c), qq)))) })) },
      options: { indexAxis: horizontal ? 'y' : 'x', responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } }, scales: { x: { stacked: true, beginAtZero: true }, y: { stacked: true, beginAtZero: true } } },
    });
  }

  function pintar() {
    const zona = zonaReporte();
    const producto = valor('producto');
    const texto = valor('texto').trim().toLowerCase();
    visibles = filas.filter((f) => (!producto || clave(f.producto) === producto) && (!texto || [f.agricultor, f.cedula, f.numero].join(' ').toLowerCase().includes(texto)));

    const compras = new Set(visibles.map((f) => f.id)).size;
    zona.querySelector('[data-resumen]').innerHTML = `Del ${fechaCorta(valor('desde'))} al ${fechaCorta(valor('hasta'))}: <b>${compras}</b> compra(s) · <b>${num(sumar(visibles, qq))} qq</b> · <b>${usd(sumar(visibles, (f) => Number(f.total || 0)))}</b> en productos (antes de retenciones) · ${new Set(visibles.map((f) => f.agricultor_id)).size} agricultor(es)`;

    zona.querySelector('[data-productos]').innerHTML = tabla(['Producto', 'Compras', 'Quintales', 'Valor', 'Promedio por qq'],
      PRODUCTOS_CONVERSION.filter(([k]) => !producto || k === producto).map(([k, t]) => {
        const g = visibles.filter((f) => clave(f.producto) === k);
        const q = sumar(g, qq);
        const v = sumar(g, (f) => Number(f.total || 0));
        return fila([`<span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${COLORES[k]}"></span> <b>${t}</b>`, new Set(g.map((f) => f.id)).size, num(q), usd(v), q > 0 ? usd(v / q) : '—']);
      }));

    // por día; si el rango pasa de dos meses, por mes
    const porMes = (new Date(valor('hasta')) - new Date(valor('desde'))) / 864e5 > 62;
    const dias = agrupar(visibles, (f) => diaEc(f.fecha).slice(0, porMes ? 7 : 10));
    const orden = [...dias.keys()].sort();
    zona.querySelector('[data-titulo-fecha]').textContent = porMes ? 'Total de cada mes. Cada color es un producto.' : 'Total de cada día con compras. Cada color es un producto.';
    grafico('fecha', orden.map((d) => d.split('-').reverse().join('/')), orden.map((d) => dias.get(d)), false);

    const agricultores = [...agrupar(visibles, (f) => f.agricultor_id).values()].sort((a, b) => sumar(b, qq) - sumar(a, qq));
    grafico('agricultor', agricultores.slice(0, 10).map((g) => g[0].agricultor || 'Sin nombre'), agricultores.slice(0, 10), true);
    zona.querySelector('[data-agricultores]').innerHTML = tabla(['Agricultor', 'Qué vendió', 'Quintales', 'Valor'], agricultores.map((g) => fila([
      `<b>${esc(g[0].agricultor || 'Sin nombre')}</b><br><span class="text-gray-500">${esc(g[0].cedula || '')}</span>`,
      [...agrupar(g, (f) => clave(f.producto))].map(([k, l]) => `${nombreClave(k)}: <b>${num(sumar(l, qq))} qq</b>`).join('<br>'),
      num(sumar(g, qq)), usd(sumar(g, (f) => Number(f.total || 0)))])));

    zona.querySelector('[data-detalle]').innerHTML = tabla(['Fecha', 'Agricultor', 'Producto', 'Cantidad', 'Quintales', 'Precio', 'Total', 'Centro'], visibles.slice(0, 200).map((f) => fila([
      `${fechaCorta(diaEc(f.fecha))} ${hora(f.fecha)}<br><span class="text-gray-500">${esc(f.numero || '')}</span>`, esc(f.agricultor || '—'), esc(f.producto), cantidad(f), num(qq(f)), `${usd(f.precio)} / ${esc(f.unidad || 'lb')}`, usd(f.total), esc(f.sucursal)])))
      + (visibles.length > 200 ? '<p class="text-xs text-gray-500 mt-1">Se muestran las 200 más recientes. El archivo de Excel incluye todas.</p>' : '');

    renderizarGraficoConversion([{ items: visibles.map((f) => ({ producto: f.producto, peso_neto: f.kg })) }]);
  }

  // ---------- resumen por producto (Panel consolidado y Reportes) ----------
  async function consultar(desde, hasta, bodega) {
    const { data, error } = await supabaseClient.rpc('reporte_compras', { p_desde: desde, p_hasta: hasta, p_bodega: bodega || null });
    if (error) throw new Error(error.message);
    return Array.isArray(data) ? data : [];
  }

  function resumenPorProducto(lista) {
    const porProducto = [...agrupar(lista, (f) => clave(f.producto))];
    const centros = [...new Set(lista.map((f) => f.sucursal))].sort();
    return porProducto.sort((a, b) => sumar(b[1], qq) - sumar(a[1], qq)).map(([k, g]) => ({
      clave: k, producto: nombreClave(k), color: COLORES[k],
      compras: new Set(g.map((f) => f.id)).size, quintales: Number(num(sumar(g, qq))), valor: Number(num(sumar(g, (f) => Number(f.total || 0)))),
      centros: centros.map((c) => [c, sumar(g.filter((f) => f.sucursal === c), qq)]).filter(([, q]) => q > 0),
    }));
  }

  const tablaProductos = (lista) => tabla(['Producto', 'Compras', 'Quintales', 'Valor', 'Por centro'], resumenPorProducto(lista).map((r) => fila([
    `<span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${r.color}"></span> <b>${r.producto}</b>`, r.compras, num(r.quintales), usd(r.valor),
    r.centros.map(([c, q]) => `${esc(c)}: ${num(q)} qq`).join('<br>')])), 'No hay compras en esas fechas.');

  // barras apiladas por producto: una por día, o por mes si el rango pasa de dos meses
  function barras(lista, desde, hasta) {
    const largo = (new Date(hasta) - new Date(desde)) / 864e5 > 62 ? 7 : 10;
    const grupos = [...agrupar(lista, (f) => diaEc(f.fecha).slice(0, largo))].sort((a, b) => a[0].localeCompare(b[0]));
    if (!grupos.length) return '';
    const max = Math.max(...grupos.map(([, g]) => sumar(g, qq))) || 1;
    return `<div style="display:flex;align-items:flex-end;gap:6px;height:150px;overflow-x:auto;padding-top:4px">${grupos.map(([d, g]) => {
      const partes = resumenPorProducto(g);
      const detalle = `${d.split('-').reverse().join('/')}\n${partes.map((r) => `${r.producto}: ${num(r.quintales)} qq (${usd(r.valor)})`).join('\n')}`;
      return `<div title="${esc(detalle)}" style="flex:1;min-width:30px;max-width:60px;height:100%;display:flex;flex-direction:column;justify-content:flex-end">${partes.map((r) => `<i style="display:block;height:${(r.quintales / max) * 85}%;background:${r.color}"></i>`).join('')}<span style="font-size:10px;text-align:center;color:#6b7280">${d.slice(largo === 7 ? 5 : 8)}${largo === 7 ? '/' + d.slice(2, 4) : '/' + d.slice(5, 7)}</span></div>`;
    }).join('')}</div><p class="suave">${resumenPorProducto(lista).map((r) => `<span style="display:inline-block;width:10px;height:10px;background:${r.color}"></span> ${r.producto}`).join(' &nbsp; ')}</p>`;
  }

  window.controlReporte = { cargar, consultar, resumenPorProducto, tablaProductos, barras };
})();
