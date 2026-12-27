// Módulos multisede: panel, sucursales, clientes, calidad, exportaciones, reportes y auditoría.
(function () {
  'use strict';

  const db = () => supabaseClient;
  const main = document.getElementById('appMain');
  const verSel = document.getElementById('verSucursal');
  let sucursales = [];
  let actual = null; // módulo propio visible

  // ---------- utilidades ----------
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 2) => Number(v || 0).toLocaleString('es-EC', { minimumFractionDigits: 0, maximumFractionDigits: d });
  const usd = (v) => '$' + Number(v || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fecha = (v) => (v ? new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'short' }).format(new Date(String(v).length === 10 ? v + 'T12:00:00-05:00' : v)) : '—');
  const fechaHora = (v) => new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'short', timeStyle: 'short' }).format(new Date(v));
  const admin = () => esAdmin();
  const puedeEditar = () => rolUsuario !== 'consulta';
  const filtro = () => verSel.value || null;
  const nombreSucursal = (id) => sucursales.find((s) => s.id === id)?.nombre || '—';
  const opciones = (lista, sel, vacio) => (vacio !== undefined ? `<option value="">${esc(vacio)}</option>` : '') +
    lista.map(([v, t]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');

  const ESTADOS_LOTE = { EN_ACOPIO: ['En acopio', 'info'], EN_PROCESO: ['En secado / proceso', 'aviso'], APTO: ['Apto para embarque', 'ok'], OBSERVADO: ['Observado', 'mal'], ANULADO: ['Anulado', ''] };
  const ESTADOS_EXP = { PREPARACION: ['En preparación', 'info'], EN_ADUANA: ['En aduana', 'aviso'], EN_TRANSITO: ['En tránsito', 'info'], ENTREGADO: ['Entregado', 'ok'], ANULADO: ['Anulado', 'mal'] };
  const DOCS = { factura_comercial: 'Factura comercial', dae: 'Declaración aduanera (DAE)', certificado_origen: 'Certificado de origen', fitosanitario: 'Certificado fitosanitario', bl: 'Conocimiento de embarque (BL)', lista_empaque: 'Lista de empaque' };
  const chip = (mapa, k) => { const [t, c] = mapa[k] || [k, '']; return `<span class="chip ${c}">${esc(t)}</span>`; };

  let temporizador;
  function aviso(texto, mal) {
    const a = document.getElementById('modAviso');
    a.textContent = texto;
    a.className = mal ? 'mal' : '';
    clearTimeout(temporizador);
    temporizador = setTimeout(() => { a.textContent = ''; }, 6000);
  }
  async function pedir(consulta) {
    const { data, error } = await consulta;
    if (error) throw new Error(error.message);
    return data;
  }
  function csv(nombre, filas) {
    if (!filas.length) return aviso('No hay datos para exportar.', true);
    const celda = (v) => {
      let t = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
      if (typeof v === 'string' && /^[=+\-@]/.test(t)) t = "'" + t;
      return '"' + t.replace(/"/g, '""') + '"';
    };
    const cab = Object.keys(filas[0]);
    descargarCSV(`${nombre}_${fechaLocalEcuador()}.csv`, [cab.join(','), ...filas.map((f) => cab.map((c) => celda(f[c])).join(','))].join('\n'));
  }
  const tabla = (cabeceras, filas, vacio) => filas.length
    ? `<div class="tabla"><table><thead><tr>${cabeceras.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${filas.join('')}</tbody></table></div>`
    : `<p class="suave">${esc(vacio)}</p>`;

  async function cargarSucursales() {
    sucursales = await pedir(db().from('agencias_bodegas').select('id, nombre, tipo, ubicacion').eq('activa', true).neq('tipo', 'TRANSITO').order('nombre'));
    const previo = verSel.value;
    verSel.innerHTML = opciones(sucursales.map((s) => [s.id, s.nombre]), previo, 'Todas las sucursales');
  }

  // ---------- Panel consolidado ----------
  async function panel(el) {
    const p = await pedir(db().rpc('panel_consolidado', { p_bodega: filtro() }));
    const s = p.sucursales || [];
    const suma = (k) => s.reduce((a, x) => a + Number(x[k] || 0), 0);
    const max = Math.max(1, ...(p.serie || []).map((d) => Number(d.total)));
    const alertas = [];
    if (p.traslados_pendientes) alertas.push(['aviso', `${p.traslados_pendientes} traslado(s) en tránsito sin recibir`]);
    if (p.lotes_observados) alertas.push(['mal', `${p.lotes_observados} lote(s) observados por calidad`]);
    if (p.por_contabilizar) alertas.push(['info', `${p.por_contabilizar} compra(s) pendientes de contabilizar`]);
    if (window.offline) {
      const n = await window.offline.contarPendientes().catch(() => 0);
      if (n) alertas.push(['aviso', `${n} registro(s) guardados en este equipo sin sincronizar`]);
    }
    el.innerHTML = `
      <div class="mod-titulo"><h2>${filtro() ? esc(nombreSucursal(filtro())) : 'Panel consolidado'}</h2>
        <div class="filtros"><button class="btn pri" data-ir="tabComprar">+ Compra</button><button class="btn" data-ir="tabKardex">Traslado</button>${admin() ? '<button class="btn" data-ir="tabExportaciones">Embarque</button>' : ''}</div></div>
      <div class="kpis">
        <div class="kpi"><span>Compras de hoy</span><b>${usd(suma('total_hoy'))}</b><small>${num(suma('qq_hoy'))} qq · ${suma('compras_hoy')} compras</small></div>
        <div class="kpi"><span>Compras del mes</span><b>${usd(suma('total_mes'))}</b><small>${num(suma('qq_mes'))} qq</small></div>
        <div class="kpi"><span>Stock disponible</span><b>${num(suma('stock'))} qq</b><small>en ${s.length} sucursal(es)</small></div>
        <div class="kpi"><span>Efectivo en cajas</span><b>${usd(suma('caja'))}</b><small>Gastos del mes ${usd(suma('gastos_mes'))}</small></div>
        <div class="kpi"><span>Exportado este mes</span><b>${usd(p.exportado_mes)}</b><small>${(p.exportaciones || []).length} embarque(s) en curso</small></div>
      </div>
      <div class="caja"><h3>Sucursales</h3>${tabla(['Sucursal', 'Compras hoy', 'qq mes', 'Total mes', 'Stock qq', 'Caja', 'Gastos mes'], s.map((x) => `<tr>
        <td><b>${esc(x.nombre)}</b><br><span class="suave">${esc(x.tipo === 'PLANTA' ? 'Planta' : x.ubicacion || 'Acopio')}</span></td>
        <td>${x.compras_hoy}</td><td>${num(x.qq_mes)}</td><td>${usd(x.total_mes)}</td><td>${num(x.stock)}</td><td>${usd(x.caja)}</td><td>${usd(x.gastos_mes)}</td></tr>`), 'Aún no hay sucursales. Créalas en "Sucursales y usuarios".')}</div>
      <div class="dos">
        <div class="caja"><h3>Compras de los últimos 30 días</h3><div class="barras">${(p.serie || []).map((d) => `<i style="height:${(Number(d.total) / max) * 100}%" title="${fecha(d.fecha)}: ${usd(d.total)}"></i>`).join('')}</div><p class="suave">Máximo diario: ${usd(max === 1 ? 0 : max)}</p></div>
        <div class="caja"><h3>Alertas</h3>${alertas.length ? alertas.map(([c, t]) => `<div class="fila"><span>${esc(t)}</span><span class="chip ${c}">Revisar</span></div>`).join('') : '<p class="suave">Sin alertas.</p>'}</div>
        <div class="caja"><h3>Stock por estado</h3>${(p.estados || []).length ? p.estados.map((e) => `<div class="fila"><span>${esc(e.producto)} ${chip(ESTADOS_LOTE, e.estado)}</span><b>${num(e.cantidad)} qq</b></div>`).join('') : '<p class="suave">Sin lotes disponibles.</p>'}</div>
        <div class="caja"><h3>Embarques en curso</h3>${(p.exportaciones || []).length ? p.exportaciones.map((e) => `<div class="fila"><span><b>${esc(e.codigo)}</b> ${esc(e.destino || '')} <span class="suave">ETA ${fecha(e.eta)}</span></span>${chip(ESTADOS_EXP, e.estado)}</div>`).join('') : '<p class="suave">No hay embarques en curso.</p>'}</div>
      </div>`;
  }

  // ---------- Sucursales y usuarios ----------
  async function sucursalesUsuarios(el) {
    await cargarSucursales();
    const usuarios = await pedir(db().rpc('listar_usuarios'));
    el.querySelector('[data-zona]').innerHTML = `
      <div class="caja"><h3>Sucursales y centros de acopio</h3>${tabla(['Nombre', 'Tipo', 'Ubicación', 'Usuarios'], sucursales.map((s) => `<tr><td><b>${esc(s.nombre)}</b></td><td>${esc(s.tipo)}</td><td>${esc(s.ubicacion || '—')}</td><td>${usuarios.filter((u) => u.bodega_id === s.id).length}</td></tr>`), 'Aún no hay sucursales.')}</div>
      <div class="caja"><h3>Usuarios y permisos</h3><p class="suave">El operador con sucursal asignada ve solo las compras, lotes, gastos y cierres de esa sucursal.</p>${tabla(['Correo', 'Rol', 'Sucursal', ''], usuarios.map((u) => u.rol === 'superadmin'
        ? `<tr><td>${esc(u.correo)}</td><td>Propietario</td><td>${esc(nombreSucursal(u.bodega_id))}</td><td></td></tr>`
        : `<tr data-u="${u.id}"><td>${esc(u.correo)}</td><td><select data-rol>${opciones([['admin', 'Administrador'], ['operador', 'Operador'], ['consulta', 'Solo consulta']], u.rol)}</select></td>
           <td><select data-suc>${opciones(sucursales.map((s) => [s.id, s.nombre]), u.bodega_id, 'Sin asignar')}</select></td><td><button class="btn" data-guardar-u>Guardar</button></td></tr>`), 'No hay usuarios.')}</div>`;
    el.querySelectorAll('[data-guardar-u]').forEach((b) => b.addEventListener('click', () => accion(b, async () => {
      const fila = b.closest('tr');
      await pedir(db().rpc('actualizar_usuario', { p_usuario: fila.dataset.u, p_rol: fila.querySelector('[data-rol]').value, p_bodega: fila.querySelector('[data-suc]').value || null }));
      aviso('Usuario actualizado.');
    })));
  }

  // ---------- Clientes ----------
  async function clientes(el) {
    const lista = await pedir(db().from('terceros_socios').select('id, identificacion, razon_social, telefono, direccion').eq('es_cliente', true).order('razon_social'));
    el.innerHTML = `<div class="mod-titulo"><h2>Clientes de exportación</h2></div>
      ${puedeEditar() ? `<form class="caja campos" id="formCliente">
        <div><label>Nombre o razón social</label><input name="razon_social" required></div>
        <div><label>Identificación fiscal</label><input name="identificacion" required></div>
        <div><label>País y dirección</label><input name="direccion"></div>
        <div><label>Teléfono o correo</label><input name="telefono"></div>
        <div><button class="btn pri" type="submit">Guardar cliente</button></div></form>` : ''}
      <div class="caja">${tabla(['Cliente', 'Identificación', 'País / dirección', 'Contacto'], lista.map((c) => `<tr><td><b>${esc(c.razon_social)}</b></td><td>${esc(c.identificacion)}</td><td>${esc(c.direccion || '—')}</td><td>${esc(c.telefono || '—')}</td></tr>`), 'Aún no hay clientes.')}</div>`;
    el.querySelector('#formCliente')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(ev.target));
      accion(ev.submitter, async () => {
        await pedir(db().from('terceros_socios').insert([{ ...d, centro_id: centroIdActual, es_cliente: true, es_productor: false }]));
        aviso('Cliente guardado.');
        await abrir('tabClientes');
      });
    });
  }

  // ---------- Calidad y lotes ----------
  let estadoLote = '';
  async function calidad(el) {
    let q = db().from('v_lotes').select('*').order('creado_en', { ascending: false }).limit(300);
    if (filtro()) q = q.eq('bodega_id', filtro());
    if (estadoLote) q = q.eq('estado', estadoLote);
    const lotes = await pedir(q);
    el.innerHTML = `<div class="mod-titulo"><h2>Calidad y lotes</h2><div class="filtros">
        <select id="fEstado">${opciones(Object.entries(ESTADOS_LOTE).map(([k, v]) => [k, v[0]]), estadoLote, 'Todos los estados')}</select>
        <button class="btn" id="csvLotes">Exportar CSV</button></div></div>
      <div id="detalleLote"></div>
      <div class="caja">${tabla(['Lote', 'Sucursal', 'Producto', 'Productor', 'Disponible', 'Humedad', 'Impurezas', 'Estado', ''], lotes.map((l) => `<tr>
        <td><b>${esc(l.codigo)}</b><br><span class="suave">${fecha(l.creado_en)}</span></td><td>${esc(l.sucursal)}</td><td>${esc(l.producto)}</td><td>${esc(l.productor || '—')}</td>
        <td>${num(l.disponible)} / ${num(l.cantidad)} ${esc(l.unidad)}</td><td>${l.humedad_pct == null ? '—' : num(l.humedad_pct) + '%'}</td><td>${l.impurezas_pct == null ? '—' : num(l.impurezas_pct) + '%'}</td>
        <td>${chip(ESTADOS_LOTE, l.estado)}</td><td><button class="btn" data-lote="${l.id}">Abrir</button></td></tr>`), 'No hay lotes. Cada compra crea uno.')}</div>`;
    el.querySelector('#fEstado').addEventListener('change', (e) => { estadoLote = e.target.value; abrir('tabCalidad'); });
    el.querySelector('#csvLotes').addEventListener('click', () => csv('lotes', lotes.map(({ id, bodega_id, ...r }) => r)));
    el.querySelectorAll('[data-lote]').forEach((b) => b.addEventListener('click', () => detalleLote(el, lotes.find((l) => l.id === b.dataset.lote))));
  }

  async function detalleLote(el, l) {
    const [analisis, envios] = await Promise.all([
      pedir(db().from('analisis_calidad').select('*').eq('lote_id', l.id).order('fecha', { ascending: false })),
      pedir(db().from('exportacion_lotes').select('cantidad, exportaciones(codigo, destino, estado)').eq('lote_id', l.id)),
    ]);
    const z = el.querySelector('#detalleLote');
    z.innerHTML = `<div class="caja" style="margin-bottom:12px"><div class="mod-titulo"><h3>Trazabilidad del lote ${esc(l.codigo)}</h3><button class="btn" data-cerrar>Cerrar</button></div>
      <div class="dos"><div>
        <div class="fila"><span>Productor</span><b>${esc(l.productor || '—')}</b></div>
        <div class="fila"><span>Finca / GPS</span><b>${esc(l.finca || '—')} ${esc(l.gps || '')}</b></div>
        <div class="fila"><span>Comprobante de compra</span><b>${esc(l.comprobante || '—')}</b></div>
        <div class="fila"><span>Sucursal de ingreso</span><b>${esc(l.sucursal)}</b></div>
        <div class="fila"><span>Costo del lote</span><b>${usd(l.costo_total)}</b></div>
        ${envios.map((x) => `<div class="fila"><span>Embarque ${esc(x.exportaciones?.codigo)} → ${esc(x.exportaciones?.destino || '')}</span><b>${num(x.cantidad)} ${esc(l.unidad)}</b></div>`).join('')}
        <h3 style="margin-top:12px">Historial de análisis</h3>
        ${analisis.map((a) => `<div class="fila"><span>${fechaHora(a.fecha)} · H ${a.humedad_pct ?? '—'}% · I ${a.impurezas_pct ?? '—'}% · R ${a.rendimiento_pct ?? '—'}% ${esc(a.notas || '')}</span>${chip(ESTADOS_LOTE, a.resultado)}</div>`).join('') || '<p class="suave">Sin análisis.</p>'}
      </div>
      ${puedeEditar() && l.estado !== 'ANULADO' ? `<form id="formAnalisis" class="campos">
        <div><label>Humedad %</label><input name="h" type="number" step="0.01" min="0" max="100"></div>
        <div><label>Impurezas %</label><input name="i" type="number" step="0.01" min="0" max="100"></div>
        <div><label>Rendimiento %</label><input name="r" type="number" step="0.01" min="0" max="100"></div>
        <div><label>Resultado</label><select name="res">${opciones([['APTO', 'Apto para embarque'], ['EN_PROCESO', 'En secado / proceso'], ['OBSERVADO', 'Observado (bloquear)']], 'APTO')}</select></div>
        <div style="grid-column:1/-1"><label>Notas</label><input name="n"></div>
        <div><button class="btn pri" type="submit">Registrar análisis</button></div></form>` : '<div></div>'}
      </div></div>`;
    z.querySelector('[data-cerrar]').addEventListener('click', () => { z.innerHTML = ''; });
    z.querySelector('#formAnalisis')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(ev.target));
      const n = (v) => (v === '' ? null : Number(v));
      accion(ev.submitter, async () => {
        await pedir(db().rpc('registrar_analisis', { p_lote: l.id, p_resultado: d.res, p_humedad: n(d.h), p_impurezas: n(d.i), p_rendimiento: n(d.r), p_notas: d.n || null }));
        aviso('Análisis registrado.');
        await abrir('tabCalidad');
      });
    });
    z.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---------- Exportaciones ----------
  let embarqueAbierto = null;
  async function exportaciones(el) {
    const [lista, clientesL] = await Promise.all([
      pedir(db().from('exportaciones').select('*, exportacion_lotes(cantidad, costo, lote_id), exportacion_costos(tipo, descripcion, monto)').order('creado_en', { ascending: false })),
      pedir(db().from('terceros_socios').select('id, razon_social').eq('es_cliente', true).order('razon_social')),
    ]);
    const cliente = (id) => clientesL.find((c) => c.id === id)?.razon_social || '—';
    const margen = (e) => Number(e.ingreso_usd) - e.exportacion_lotes.reduce((a, x) => a + Number(x.costo), 0) - e.exportacion_costos.reduce((a, x) => a + Number(x.monto), 0);
    el.innerHTML = `<div class="mod-titulo"><h2>Exportaciones y despachos</h2><button class="btn" id="csvExp">Exportar CSV</button></div>
      ${admin() ? `<form class="caja campos" id="formExp">
        <div><label>Código del embarque</label><input name="codigo" required placeholder="EXP-2027-001"></div>
        <div><label>Cliente</label><select name="cliente_id">${opciones(clientesL.map((c) => [c.id, c.razon_social]), '', 'Sin asignar')}</select></div>
        <div><label>Destino</label><input name="destino"></div>
        <div><label>Valor de venta (USD)</label><input name="ingreso_usd" type="number" min="0" step="0.01" value="0"></div>
        <div><button class="btn pri" type="submit">Crear embarque</button></div></form>` : ''}
      <div id="detalleExp"></div>
      <div class="caja">${tabla(['Embarque', 'Cliente', 'Destino', 'ETA', 'Venta', 'Margen', 'Estado', ''], lista.map((e) => `<tr><td><b>${esc(e.codigo)}</b></td><td>${esc(cliente(e.cliente_id))}</td><td>${esc(e.destino || '—')}</td><td>${fecha(e.eta)}</td><td>${usd(e.ingreso_usd)}</td><td>${e.estado === 'ANULADO' ? '—' : usd(margen(e))}</td><td>${chip(ESTADOS_EXP, e.estado)}</td><td><button class="btn" data-exp="${e.id}">Abrir</button></td></tr>`), 'Aún no hay embarques.')}</div>`;
    el.querySelector('#csvExp').addEventListener('click', () => csv('exportaciones', lista.map((e) => ({ codigo: e.codigo, cliente: cliente(e.cliente_id), destino: e.destino, estado: e.estado, fecha_embarque: e.fecha_embarque, eta: e.eta, venta: Number(e.ingreso_usd), margen: margen(e) }))));
    el.querySelector('#formExp')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(ev.target));
      accion(ev.submitter, async () => {
        const [nuevo] = await pedir(db().from('exportaciones').insert([{ codigo: d.codigo.trim(), cliente_id: d.cliente_id || null, destino: d.destino || null, ingreso_usd: Number(d.ingreso_usd || 0) }]).select('id'));
        embarqueAbierto = nuevo.id;
        aviso('Embarque creado. Asigna los lotes.');
        await abrir('tabExportaciones');
      });
    });
    el.querySelectorAll('[data-exp]').forEach((b) => b.addEventListener('click', () => { embarqueAbierto = b.dataset.exp; abrir('tabExportaciones'); }));
    const e = lista.find((x) => x.id === embarqueAbierto);
    if (e) await detalleExp(el.querySelector('#detalleExp'), e, margen(e));
  }

  async function detalleExp(z, e, margen) {
    const lotes = await pedir(db().from('v_lotes').select('*').neq('estado', 'ANULADO').order('creado_en'));
    const porId = Object.fromEntries(lotes.map((l) => [l.id, l]));
    const abierto = e.estado !== 'ANULADO';
    const armando = admin() && ['PREPARACION', 'EN_ADUANA'].includes(e.estado);
    const libres = lotes.filter((l) => Number(l.disponible) > 0 && l.estado !== 'OBSERVADO' && !e.exportacion_lotes.some((x) => x.lote_id === l.id));
    const qq = e.exportacion_lotes.reduce((a, x) => a + Number(x.cantidad), 0);
    const costoLotes = e.exportacion_lotes.reduce((a, x) => a + Number(x.costo), 0);
    const gastos = e.exportacion_costos.reduce((a, x) => a + Number(x.monto), 0);
    z.innerHTML = `<div class="caja" style="margin-bottom:12px">
      <div class="mod-titulo"><h3>Expediente ${esc(e.codigo)} ${chip(ESTADOS_EXP, e.estado)}</h3><button class="btn" data-cerrar>Cerrar</button></div>
      ${e.motivo_anulacion ? `<p class="suave">Motivo de anulación: ${esc(e.motivo_anulacion)}</p>` : ''}
      <div class="kpis"><div class="kpi"><span>Peso asignado</span><b>${num(qq)} qq</b></div><div class="kpi"><span>Costo de lotes</span><b>${usd(costoLotes)}</b><small>${qq ? usd(costoLotes / qq) + ' por qq (promedio ponderado)' : ''}</small></div><div class="kpi"><span>Logística y aduana</span><b>${usd(gastos)}</b></div><div class="kpi"><span>Margen neto</span><b>${usd(margen)}</b><small>Venta ${usd(e.ingreso_usd)}</small></div></div>
      ${admin() && abierto ? `<div class="pasos">
        ${e.estado === 'PREPARACION' ? '<button class="btn" data-estado="EN_ADUANA">Pasar a aduana</button>' : ''}
        ${armando ? `<select id="bodegaSalida" style="width:auto">${opciones(sucursales.map((s) => [s.id, s.nombre]), '', 'Bodega de salida…')}</select><button class="btn pri" data-estado="EN_TRANSITO">Despachar</button>` : ''}
        ${e.estado === 'EN_TRANSITO' ? '<button class="btn pri" data-estado="ENTREGADO">Marcar entregado</button>' : ''}
        ${e.estado !== 'ENTREGADO' ? '<button class="btn peligro" data-estado="ANULADO">Anular</button>' : ''}</div>` : ''}
      <div class="dos"><div>
        <h3>Lotes del embarque</h3>
        ${tabla(['Lote', 'Origen', 'Cantidad', 'Costo', ''], e.exportacion_lotes.map((x) => { const l = porId[x.lote_id] || {}; return `<tr><td>${esc(l.codigo || '—')}</td><td>${esc(l.productor || '—')}<br><span class="suave">${esc(l.sucursal || '')}</span></td><td>${num(x.cantidad)} qq</td><td>${usd(x.costo)}</td><td>${armando ? `<button class="btn peligro" data-quitar="${x.lote_id}">Quitar</button>` : ''}</td></tr>`; }), 'Sin lotes asignados.')}
        ${armando ? `<form id="formLote" class="campos" style="margin-top:10px">
          <div><label>Lote disponible</label><select name="lote" required>${opciones(libres.map((l) => [l.id, `${l.codigo} · ${l.producto} · ${num(l.disponible)} qq · ${l.sucursal}`]), '', 'Elige…')}</select></div>
          <div><label>Cantidad (qq)</label><input name="cant" type="number" step="0.0001" min="0.0001" required></div>
          <div><button class="btn pri" type="submit">Asignar</button></div></form>` : ''}
      </div><div>
        <h3>Costos de exportación</h3>
        ${e.exportacion_costos.map((c) => `<div class="fila"><span>${esc(c.tipo)} ${esc(c.descripcion || '')}</span><b>${usd(c.monto)}</b></div>`).join('') || '<p class="suave">Sin costos.</p>'}
        ${admin() && abierto ? `<form id="formCosto" class="campos" style="margin-top:10px">
          <div><label>Tipo</label><select name="tipo">${opciones(['Flete', 'Seguro', 'Inspección', 'Puerto / naviera', 'Aduana', 'Otros'].map((t) => [t, t]), 'Flete')}</select></div>
          <div><label>Detalle</label><input name="descripcion"></div>
          <div><label>Monto (USD)</label><input name="monto" type="number" step="0.01" min="0.01" required></div>
          <div><button class="btn" type="submit">Agregar</button></div></form>` : ''}
      </div></div>
      <div class="dos" style="margin-top:12px"><form id="formDatos" class="campos">
        <div><label>Naviera</label><input name="naviera" value="${esc(e.naviera)}"></div>
        <div><label>Contenedor</label><input name="contenedor" value="${esc(e.contenedor)}"></div>
        <div><label>Fecha de embarque</label><input name="fecha_embarque" type="date" value="${esc(e.fecha_embarque)}"></div>
        <div><label>Llegada estimada (ETA)</label><input name="eta" type="date" value="${esc(e.eta)}"></div>
        <div><label>Valor de venta (USD)</label><input name="ingreso_usd" type="number" min="0" step="0.01" value="${Number(e.ingreso_usd)}"></div>
        ${admin() && abierto ? '<div><button class="btn" type="submit">Guardar datos</button></div>' : ''}</form>
        <div class="checks"><h3>Documentos</h3>${Object.entries(DOCS).map(([k, t]) => `<label><input type="checkbox" data-doc="${k}" ${e.documentos?.[k] ? 'checked' : ''} ${admin() && abierto ? '' : 'disabled'}> ${t}</label>`).join('')}</div></div>
    </div>`;
    const recargar = () => abrir('tabExportaciones');
    z.querySelector('[data-cerrar]').addEventListener('click', () => { embarqueAbierto = null; z.innerHTML = ''; });
    z.querySelectorAll('[data-estado]').forEach((b) => b.addEventListener('click', () => {
      const estado = b.dataset.estado;
      let motivo = null;
      const bodega = z.querySelector('#bodegaSalida')?.value || null;
      if (estado === 'ANULADO') { motivo = prompt('Motivo de la anulación:'); if (!motivo) return; }
      if (estado === 'EN_TRANSITO') {
        if (!bodega) return aviso('Elige la bodega de salida.', true);
        if (!confirm('Al despachar se descuenta el inventario de esa bodega. ¿Continuar?')) return;
      }
      accion(b, async () => {
        await pedir(db().rpc('cambiar_estado_exportacion', { p_exportacion: e.id, p_estado: estado, p_bodega: bodega, p_motivo: motivo }));
        aviso('Estado actualizado.');
        await recargar();
      });
    }));
    const asignar = async (lote, cantidad) => { await pedir(db().rpc('asignar_lote', { p_exportacion: e.id, p_lote: lote, p_cantidad: cantidad })); await recargar(); };
    z.querySelectorAll('[data-quitar]').forEach((b) => b.addEventListener('click', () => accion(b, () => asignar(b.dataset.quitar, 0))));
    z.querySelector('#formLote')?.addEventListener('submit', (ev) => { ev.preventDefault(); const d = Object.fromEntries(new FormData(ev.target)); accion(ev.submitter, () => asignar(d.lote, Number(d.cant))); });
    z.querySelector('#formCosto')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(ev.target));
      accion(ev.submitter, async () => { await pedir(db().from('exportacion_costos').insert([{ exportacion_id: e.id, tipo: d.tipo, descripcion: d.descripcion || null, monto: Number(d.monto) }])); await recargar(); });
    });
    z.querySelector('#formDatos').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(ev.target));
      accion(ev.submitter, async () => {
        await pedir(db().from('exportaciones').update({ naviera: d.naviera || null, contenedor: d.contenedor || null, fecha_embarque: d.fecha_embarque || null, eta: d.eta || null, ingreso_usd: Number(d.ingreso_usd || 0) }).eq('id', e.id));
        aviso('Datos guardados.');
        await recargar();
      });
    });
    z.querySelectorAll('[data-doc]').forEach((c) => c.addEventListener('change', () => accion(c, async () => {
      e.documentos = { ...e.documentos, [c.dataset.doc]: c.checked };
      await pedir(db().from('exportaciones').update({ documentos: e.documentos }).eq('id', e.id));
    })));
  }

  // ---------- Reportes y auditoría ----------
  const TABLAS = { documentos_comerciales: 'Compra', gastos: 'Gasto', cierres_caja: 'Cierre de caja', movimientos_tesoreria: 'Movimiento de dinero', lotes: 'Lote', analisis_calidad: 'Análisis de calidad', exportaciones: 'Embarque', exportacion_lotes: 'Lote en embarque', exportacion_costos: 'Costo de exportación', guias_transferencia: 'Traslado', agencias_bodegas: 'Sucursal', perfiles: 'Usuario', terceros_socios: 'Productor / cliente' };
  const ACCIONES = { INSERT: 'Creó', UPDATE: 'Editó', DELETE: 'Borró' };
  let desde = null;
  let hasta = null;
  async function reportes(el) {
    desde = desde || inicioMesEcuador();
    hasta = hasta || fechaLocalEcuador();
    const ini = rangoDiaEcuadorUTC(desde).inicio;
    const fin = rangoDiaEcuadorUTC(hasta).fin;
    const conSuc = (q) => (filtro() ? q.eq('bodega_id', filtro()) : q);
    const [docs, gastos, registro, usuarios] = await Promise.all([
      pedir(conSuc(db().from('documentos_comerciales').select('bodega_id, numero_comprobante, fecha_emision, subtotal, retencion_renta, total_neto, efectivo, transferencia, anulada').gte('fecha_emision', ini).lte('fecha_emision', fin).order('fecha_emision').limit(1000))),
      pedir(conSuc(db().from('gastos').select('bodega_id, fecha, categoria, descripcion, monto').gte('fecha', ini).lte('fecha', fin).order('fecha').limit(1000))),
      pedir(conSuc(db().from('auditoria').select('*').gte('fecha', ini).lte('fecha', fin).order('fecha', { ascending: false }).limit(200))),
      pedir(db().rpc('listar_usuarios')),
    ]);
    const quien = (id) => usuarios.find((u) => u.id === id)?.correo || 'Sistema';
    const vivos = docs.filter((d) => !d.anulada);
    const porSucursal = sucursales.filter((s) => !filtro() || s.id === filtro()).map((s) => {
      const c = vivos.filter((d) => d.bodega_id === s.id);
      const g = gastos.filter((x) => x.bodega_id === s.id).reduce((a, x) => a + Number(x.monto), 0);
      return { sucursal: s.nombre, compras: c.length, total: c.reduce((a, d) => a + Number(d.total_neto || 0), 0), retenciones: c.reduce((a, d) => a + Number(d.retencion_renta || 0), 0), gastos: g, anuladas: docs.filter((d) => d.bodega_id === s.id && d.anulada).length };
    });
    const detalle = (r) => {
      const d = r.despues || r.antes || {};
      const cambios = r.accion === 'UPDATE' ? Object.keys(d).filter((k) => JSON.stringify(r.antes?.[k]) !== JSON.stringify(d[k]) && k !== 'updated_at').join(', ') : '';
      const nombre = d.numero_comprobante || d.codigo || d.nombre || d.razon_social || d.numero_guia || d.concepto || d.descripcion || d.tipo || '';
      return `${esc(nombre)}${cambios ? `<br><span class="suave">Cambió: ${esc(cambios)}</span>` : ''}`;
    };
    el.innerHTML = `<div class="mod-titulo"><h2>Reportes y auditoría</h2><div class="filtros"><input type="date" id="rDesde" value="${desde}"><input type="date" id="rHasta" value="${hasta}"></div></div>
      <div class="caja"><div class="mod-titulo"><h3>Cierre del periodo por sucursal</h3><div class="filtros"><button class="btn" data-csv="resumen">Resumen CSV</button><button class="btn" data-csv="compras">Compras CSV</button><button class="btn" data-csv="gastos">Gastos CSV</button></div></div>
        ${tabla(['Sucursal', 'Compras', 'Total pagado', 'Retenciones', 'Gastos', 'Anuladas'], porSucursal.map((r) => `<tr><td><b>${esc(r.sucursal)}</b></td><td>${r.compras}</td><td>${usd(r.total)}</td><td>${usd(r.retenciones)}</td><td>${usd(r.gastos)}</td><td>${r.anuladas}</td></tr>`), 'Sin sucursales.')}
        ${docs.length === 1000 || gastos.length === 1000 ? '<p class="suave">Se muestran los primeros 1.000 registros; acorta el periodo.</p>' : ''}</div>
      <div class="caja"><div class="mod-titulo"><h3>Bitácora de auditoría (últimos 200 del periodo)</h3><button class="btn" data-csv="auditoria">Auditoría CSV</button></div>
        ${tabla(['Fecha', 'Usuario', 'Acción', 'Registro', 'Detalle', 'Sucursal'], registro.map((r) => `<tr><td>${fechaHora(r.fecha)}</td><td>${esc(quien(r.usuario_id))}</td><td>${ACCIONES[r.accion] || r.accion}</td><td>${esc(TABLAS[r.tabla] || r.tabla)}</td><td>${detalle(r)}</td><td>${esc(r.bodega_id ? nombreSucursal(r.bodega_id) : '—')}</td></tr>`), 'Sin movimientos en el periodo.')}</div>`;
    el.querySelector('#rDesde').addEventListener('change', (e) => { desde = e.target.value; abrir('tabReportes'); });
    el.querySelector('#rHasta').addEventListener('change', (e) => { hasta = e.target.value; abrir('tabReportes'); });
    const datos = {
      resumen: () => porSucursal,
      compras: () => docs.map(({ bodega_id, ...d }) => ({ sucursal: nombreSucursal(bodega_id), ...d })),
      gastos: () => gastos.map(({ bodega_id, ...g }) => ({ sucursal: nombreSucursal(bodega_id), ...g })),
      auditoria: () => registro.map((r) => ({ fecha: r.fecha, usuario: quien(r.usuario_id), accion: r.accion, registro: r.tabla, id: r.registro_id, antes: r.antes, despues: r.despues })),
    };
    el.querySelectorAll('[data-csv]').forEach((b) => b.addEventListener('click', () => csv(b.dataset.csv, datos[b.dataset.csv]())));
  }

  // ---------- navegación ----------
  const MODULOS = { tabPanel: panel, tabSucursales: sucursalesUsuarios, tabClientes: clientes, tabCalidad: calidad, tabExportaciones: exportaciones, tabReportes: reportes };
  const idSeccion = (tab) => 'seccion' + tab.slice(3);

  async function accion(boton, fn) {
    if (navigator.onLine === false) return aviso('Sin conexión: esta acción necesita Internet.', true);
    if (boton) boton.disabled = true;
    try { await fn(); } catch (e) { aviso(e.message, true); } finally { if (boton) boton.disabled = false; }
  }

  async function abrir(tab) {
    actual = tab;
    const el = document.getElementById(idSeccion(tab));
    const zona = el.querySelector('[data-zona]') || el;
    if (!zona.childElementCount) zona.innerHTML = '<p class="suave">Cargando…</p>';
    if (navigator.onLine === false) { zona.innerHTML = '<div class="caja"><p>Sin conexión. Puedes seguir registrando compras, gastos y agricultores; esta vista se carga al volver Internet.</p></div>'; return; }
    try {
      if (!sucursales.length) await cargarSucursales();
      await MODULOS[tab](el);
    } catch (e) {
      zona.innerHTML = `<div class="caja"><p>No se pudo cargar: ${esc(e.message)}</p></div>`;
    }
  }

  // Secciones propias. "Sucursales" reutiliza las tarjetas que antes estaban en Ajustes.
  Object.keys(MODULOS).forEach((tab) => {
    const s = document.createElement('section');
    s.id = idSeccion(tab);
    s.className = 'hidden space-y-3';
    main.appendChild(s);
  });
  const secSuc = document.getElementById('seccionSucursales');
  secSuc.innerHTML = '<div class="mod-titulo"><h2>Sucursales y usuarios</h2></div><div data-zona class="space-y-3"></div><div class="dos" data-formularios></div>';
  ['btnCrearCentro', 'btnCrearUsuario'].forEach((id) => {
    const card = document.getElementById(id)?.closest('.card');
    if (card) secSuc.querySelector('[data-formularios]').appendChild(card);
  });
  document.getElementById('btnCrearCentro')?.addEventListener('click', () => setTimeout(() => actual === 'tabSucursales' && abrir('tabSucursales'), 1500));

  const nav = document.getElementById('appNav');
  function marcar(id) {
    nav.querySelectorAll('button').forEach((b) => b.toggleAttribute('aria-current', false));
    document.getElementById(id)?.setAttribute('aria-current', 'page');
    document.body.classList.remove('menu-abierto');
    window.scrollTo(0, 0);
  }
  function mostrar(tab) {
    // oculta todo lo demás y muestra solo la sección elegida
    main.querySelectorAll(':scope > section').forEach((s) => s.classList.toggle('hidden', s.id !== idSeccion(tab)));
    marcar(tab);
  }
  nav.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    // se ejecuta después de los manejadores propios de cada pestaña
    setTimeout(() => {
      mostrar(b.id);
      if (MODULOS[b.id]) abrir(b.id); else actual = null;
    }, 0);
  });
  main.addEventListener('click', (e) => {
    const ir = e.target.closest('[data-ir]');
    if (ir) document.getElementById(ir.dataset.ir).click();
  });
  verSel.addEventListener('change', () => { if (actual) abrir(actual); else document.getElementById('tabPanel').click(); });

  document.getElementById('btnMenu').addEventListener('click', () => document.body.classList.toggle('menu-abierto'));
  document.getElementById('velo').addEventListener('click', () => document.body.classList.remove('menu-abierto'));

  function estadoRed() {
    const el = document.getElementById('estadoRed');
    const hay = navigator.onLine !== false;
    el.textContent = hay ? '● En línea' : '● Sin conexión';
    el.classList.toggle('sin-red', !hay);
  }
  window.addEventListener('online', estadoRed);
  window.addEventListener('offline', estadoRed);
  estadoRed();

  // permisos del menú
  const permisosOriginales = window.aplicarPermisosUI;
  window.aplicarPermisosUI = function () {
    permisosOriginales();
    ['tabSucursales', 'tabReportes'].forEach((id) => { document.getElementById(id).style.display = admin() ? '' : 'none'; });
    document.getElementById('tabExportaciones').style.display = rolUsuario === 'operador' ? 'none' : '';
  };

  // al entrar: panel consolidado (o el acceso directo pedido por la URL)
  const tabOriginal = window.mostrarTab;
  let primera = true;
  window.mostrarTab = function (nombre) {
    if (primera) {
      primera = false;
      window.aplicarPermisosUI();
      const pedido = { '#comprar': 'tabComprar', '#facturas': 'tabFacturas', '#caja': 'tabCaja' }[location.hash];
      const destino = pedido || (navigator.onLine === false ? 'tabComprar' : 'tabPanel');
      return document.getElementById(destino).click();
    }
    tabOriginal(nombre);
  };
  // si la sesión se resolvió antes de cargar este archivo
  if (centroIdActual) window.mostrarTab('Control');
})();
