// Utilidad mensual por centro y consolidada: ventas − costo de lo vendido − gastos − sueldos
(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (v) => (Number(v) < 0 ? '−$' : '$') + Math.abs(Number(v || 0)).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  // [concepto, texto, signo]
  const INGRESOS = [['ventas_locales', 'Ventas locales', 1], ['embarques', 'Embarques de exportación', 1], ['ventas_chocolate', 'Ventas de chocolate', 1], ['otras_ventas', 'Otras ventas anotadas en Tesorería', 1]];
  const COSTOS = [['costo_locales', 'Costo de lo vendido localmente', -1], ['costo_embarques', 'Costo de lo exportado', -1], ['costo_chocolate', 'Costo del chocolate vendido', -1]];
  const GASTOS = [['gastos_exportacion', 'Gastos de exportación', -1], ['gastos', 'Gastos del centro', -1], ['apoyos', 'Apoyos a productores', -1], ['proveedores', 'Pagos a proveedores (Tesorería)', -1], ['nomina', 'Sueldos (roles aprobados)', -1], ['comisiones', 'Comisiones bancarias', -1], ['bajas', 'Bajas y salidas manuales de bodega', -1]];
  const TODOS = [...INGRESOS, ...COSTOS, ...GASTOS];
  let anio = null;
  let mes = null; // 0 = todo el año

  const sumar = (filas, filtro) => filas.filter(filtro).reduce((a, f) => a + Number(f.monto), 0);
  const utilidad = (filas, filtro) => TODOS.reduce((a, [k, , s]) => a + s * sumar(filas, (f) => f.concepto === k && filtro(f)), 0);

  async function cargar(el) {
    const hoy = fechaLocalEcuador();
    if (anio === null) { anio = Number(hoy.slice(0, 4)); mes = Number(hoy.slice(5, 7)); }
    const { data: d, error } = await supabaseClient.rpc('utilidad_mensual', { p_anio: anio });
    if (error) throw new Error(error.message);
    const periodo = d.filas.filter((f) => !mes || f.mes === mes);
    // solo los centros con movimiento en el periodo
    const centros = [...d.bodegas.filter((b) => periodo.some((f) => f.bodega === b.id)), ...(periodo.some((f) => !f.bodega) ? [{ id: null, nombre: 'Sin centro asignado' }] : [])];
    const columnas = centros.length > 1 ? [{ id: 'todo', nombre: 'Total' }, ...centros] : centros;
    const en = (c) => (f) => c.id === 'todo' || f.bodega === c.id;
    const linea = (texto, valor, clase = '') => `<tr class="${clase}"><td>${texto}</td>${columnas.map((c) => `<td style="text-align:right">${valor(c)}</td>`).join('')}</tr>`;
    const concepto = ([k, texto, signo]) => (periodo.some((f) => f.concepto === k) ? linea(texto, (c) => usd(signo * sumar(periodo, (f) => f.concepto === k && en(c)(f)))) : '');
    const bruta = (c) => [...INGRESOS, ...COSTOS].reduce((a, [k, , s]) => a + s * sumar(periodo, (f) => f.concepto === k && en(c)(f)), 0);
    const nombrePeriodo = mes ? `${MESES[mes - 1]} ${anio}` : `Año ${anio}`;
    const ingresos = sumar(periodo, (f) => INGRESOS.some(([k]) => k === f.concepto));
    const total = utilidad(periodo, () => true);
    const mesesConDatos = MESES.map((n, i) => ({ n, i: i + 1, filas: d.filas.filter((f) => f.mes === i + 1) })).filter((m) => m.filas.length);

    el.innerHTML = `<div class="mod-titulo"><h2>Utilidad del negocio</h2>${mesesConDatos.length ? '<button type="button" class="btn" data-excel>Exportar Excel</button>' : ''}</div>
      <form class="caja campos" data-periodo>
        <div><label>Año</label><input name="anio" type="number" min="2020" max="2100" value="${anio}"></div>
        <div><label>Mes</label><select name="mes"><option value="0">Todo el año</option>${MESES.map((n, i) => `<option value="${i + 1}" ${mes === i + 1 ? 'selected' : ''}>${n}</option>`).join('')}</select></div></form>
      <div class="kpis"><div class="kpi"><span>Ventas · ${nombrePeriodo}</span><b>${usd(ingresos)}</b></div>
        <div class="kpi"><span>${total < 0 ? 'Pérdida' : 'Utilidad'}</span><b style="color:${total < 0 ? '#b91c1c' : '#15803d'}">${usd(total)}</b></div></div>
      <div class="caja"><h3>Resultado por centro · ${nombrePeriodo}</h3>${columnas.length ? `<div class="tabla"><table><thead><tr><th>Concepto</th>${columnas.map((c) => `<th style="text-align:right">${esc(c.nombre)}</th>`).join('')}</tr></thead><tbody>
        ${INGRESOS.map(concepto).join('')}${COSTOS.map(concepto).join('')}
        ${linea('<b>Ganancia sobre lo vendido</b>', (c) => `<b>${usd(bruta(c))}</b>`)}
        ${GASTOS.map(concepto).join('')}
        ${linea('<b>Utilidad</b>', (c) => `<b style="color:${utilidad(periodo, en(c)) < 0 ? '#b91c1c' : '#15803d'}">${usd(utilidad(periodo, en(c)))}</b>`)}
        ${linea('<span class="suave">Compras del periodo (informativo)</span>', (c) => `<span class="suave">${usd(sumar(periodo, (f) => f.concepto === 'compras' && en(c)(f)))}</span>`)}
        </tbody></table></div>` : '<p class="suave">No hay movimientos en este periodo.</p>'}
        <p class="suave">Solo aparecen los conceptos con movimiento. Las compras no se restan: el producto comprado sigue en bodega y su costo se cuenta cuando se vende. No incluye depreciación de activos, aporte patronal al IESS ni impuestos.</p>
        ${d.borradores ? `<p class="suave"><b>Hay ${d.borradores} rol(es) de pago en borrador</b> que todavía no se cuentan.</p>` : ''}</div>
      ${mesesConDatos.length ? `<div class="caja"><h3>Mes a mes ${anio} (todos los centros)</h3><div class="tabla"><table><thead><tr><th>Mes</th><th style="text-align:right">Ventas</th><th style="text-align:right">Costo y gastos</th><th style="text-align:right">Utilidad</th></tr></thead><tbody>${mesesConDatos.map((m) => {
        const v = sumar(m.filas, (f) => INGRESOS.some(([k]) => k === f.concepto));
        const u = utilidad(m.filas, () => true);
        return `<tr><td>${m.n}</td><td style="text-align:right">${usd(v)}</td><td style="text-align:right">${usd(v - u)}</td><td style="text-align:right;color:${u < 0 ? '#b91c1c' : '#15803d'}"><b>${usd(u)}</b></td></tr>`;
      }).join('')}</tbody></table></div></div>` : ''}`;

    const form = el.querySelector('[data-periodo]');
    form.addEventListener('submit', (e) => e.preventDefault());
    form.addEventListener('change', () => {
      const a = Number(form.elements.anio.value);
      if (a < 2020 || a > 2100) return;
      anio = a;
      mes = Number(form.elements.mes.value);
      cargar(el).catch((e) => alert(e.message));
    });
    el.querySelector('[data-excel]')?.addEventListener('click', () => {
      const celda = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
      const nombres = Object.fromEntries(d.bodegas.map((b) => [b.id, b.nombre]));
      const textos = Object.fromEntries([...TODOS, ['compras', 'Compras (informativo)']].map(([k, t]) => [k, t]));
      const filas = [...d.filas].sort((a, b) => a.mes - b.mes).map((f) => [anio, MESES[f.mes - 1], nombres[f.bodega] || 'Sin centro', textos[f.concepto], Number(f.monto)]);
      descargarCSV(`utilidad_${anio}.csv`, ['anio,mes,centro,concepto,monto', ...filas.map((f) => f.map(celda).join(','))].join('\n'));
    });
  }

  window.moduloUtilidad = cargar;
})();
