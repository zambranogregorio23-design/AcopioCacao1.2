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

  const ESTADOS_LOTE = { EN_ACOPIO: ['En acopio', 'info'], EN_PROCESO: ['En secado / proceso', 'aviso'], APTO: ['Apto para embarque', 'ok'], OBSERVADO: ['Observado', 'mal'], ANULADO: ['Anulado', ''], VENDIDO: ['Vendido', ''], TRASLADADO: ['Trasladado', ''] };
  const ESTADOS_EXP = { PREPARACION: ['En preparación', 'info'], EN_ADUANA: ['En aduana', 'aviso'], EN_TRANSITO: ['En tránsito', 'info'], ENTREGADO: ['Entregado', 'ok'], ANULADO: ['Anulado', 'mal'] };
  const DOCS = { factura_comercial: 'Factura comercial', dae: 'Declaración aduanera (DAE)', certificado_origen: 'Certificado de origen', fitosanitario: 'Certificado fitosanitario', bl: 'Conocimiento de embarque (BL)', lista_empaque: 'Lista de empaque', seguro: 'Póliza de seguro', peso_calidad: 'Certificado de peso y calidad' };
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
    // el operador con centro asignado solo ve el suyo
    if (rolUsuario === 'operador') {
      const { data: { session } } = await db().auth.getSession();
      const perfil = await pedir(db().from('perfiles').select('bodega_id').eq('id', session.user.id).single());
      const propia = sucursales.filter((s) => s.id === perfil?.bodega_id);
      if (propia.length) { sucursales = propia; window.miSucursal = propia[0].id; }
    }
    const previo = window.miSucursal || verSel.value;
    verSel.innerHTML = opciones(sucursales.map((s) => [s.id, s.nombre]), previo, window.miSucursal ? undefined : 'Todas las sucursales');
    marcarSucursal();
  }

  // punto delante de la sucursal que se está viendo
  function marcarSucursal() {
    [...verSel.options].forEach((o) => { o.text = (o.selected ? '● ' : '') + o.text.replace(/^● /, ''); });
  }

  // ---------- Panel consolidado ----------
  let panelDesde = '';
  let panelHasta = '';
  async function panel(el) {
    const p = await pedir(db().rpc('panel_consolidado', { p_bodega: filtro() }));
    const s = p.sucursales || [];
    const suma = (k) => s.reduce((a, x) => a + Number(x[k] || 0), 0);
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
        <div class="filtros">${admin() ? '<a class="btn" style="display:none" data-resumen target="_blank" rel="noopener">Resumen de hoy por WhatsApp</a>' : ''}<button class="btn pri" data-ir="tabComprar">+ Compra</button>${admin() ? '<button class="btn" data-ir="tabExportaciones">Embarque</button>' : ''}</div></div>
      <div class="kpis">
        <div class="kpi"><span>Compras de hoy</span><b>${usd(suma('total_hoy'))}</b><small>${num(suma('qq_hoy'))} qq · ${suma('compras_hoy')} compras</small></div>
        <div class="kpi"><span>Compras del mes</span><b>${usd(suma('total_mes'))}</b><small>${num(suma('qq_mes'))} qq</small></div>
        <div class="kpi"><span>Stock disponible</span><b>${num(suma('stock'))} qq</b><small>en ${s.length} sucursal(es)</small></div>
        <div class="kpi"><span>Efectivo en cajas</span><b>${usd(suma('caja'))}</b><small>Gastos del mes ${usd(suma('gastos_mes'))}</small></div>
        <div class="kpi"><span>Exportado este mes</span><b>${usd(p.exportado_mes)}</b><small>${(p.exportaciones || []).length} embarque(s) en curso</small></div>
      </div>
      <div class="caja"><div class="mod-titulo"><h3>Centros${filtro() ? '' : ' y consolidado'}</h3><div class="filtros"><label>Desde <input type="date" data-pdesde value="${panelDesde || inicioMesEcuador()}"></label><label>Hasta <input type="date" data-phasta value="${panelHasta || fechaLocalEcuador()}"></label><button type="button" class="btn" data-exp-centros>Exportar Excel</button><button type="button" class="btn" data-ir="tabControl">Ver por producto</button></div></div><p class="suave">Las fechas aplican a compras y gastos; stock y caja son los de hoy. Los quintales secos de cacao usan el rendimiento de la zona activa.</p><div class="overflow-x-auto" data-pcentros><p class="suave">Cargando…</p></div></div>
      <div class="dos">
        <div class="caja"><h3>Alertas</h3>${alertas.length ? alertas.map(([c, t]) => `<div class="fila"><span>${esc(t)}</span><span class="chip ${c}">Revisar</span></div>`).join('') : '<p class="suave">Sin alertas.</p>'}</div>
        <div class="caja"><h3>Documentos de fincas por vencer</h3><div data-vencen><p class="suave">Revisando…</p></div></div>
        <div class="caja"><h3>Stock por estado</h3>${(p.estados || []).length ? p.estados.map((e) => `<div class="fila"><span>${esc(e.producto)} ${chip(ESTADOS_LOTE, e.estado)}</span><b>${num(e.cantidad)} qq</b></div>`).join('') : '<p class="suave">Sin lotes disponibles.</p>'}</div>
        <div class="caja"><h3>Embarques en curso</h3>${(p.exportaciones || []).length ? p.exportaciones.map((e) => `<div class="fila"><span><b>${esc(e.codigo)}</b> ${esc(e.destino || '')} <span class="suave">ETA ${fecha(e.eta)}</span></span>${chip(ESTADOS_EXP, e.estado)}</div>`).join('') : '<p class="suave">No hay embarques en curso.</p>'}</div>
      </div>`;
    let filasCentros = [];
    const vencen = el.querySelector('[data-vencen]');
    window.eudr.avisoVencimientos(vencen).catch(() => { vencen.innerHTML = '<p class="suave">No se pudo revisar (necesita Internet).</p>'; });
    const resumen = el.querySelector('[data-resumen]');
    if (resumen) {
      // el enlace aparece cuando ya están los datos; si la consulta falla, no se envía un resumen a medias
      const dia = fechaLocalEcuador();
      const rango = rangoDiaEcuadorUTC(dia);
      Promise.all([
        pedir(db().from('documentos_comerciales').select('bodega_id, total_neto, efectivo, transferencia, estado_transferencia, documentos_detalle(producto_texto, peso_neto, unidad)')
          .eq('anulada', false).in('tipo_documento', ['LIQUIDACION_COMPRA', 'FACTURA_COMPRA']).gte('fecha_emision', rango.inicio).lte('fecha_emision', rango.fin).limit(1000)),
        window.offline ? window.offline.contarPendientes().catch(() => 0) : 0,
      ]).then(([compras, sinSincronizar]) => {
        const centros = sucursales.filter((x) => (filtro() ? x.id === filtro() : s.some((h) => h.id === x.id)))
          .map((x) => ({ id: x.id, nombre: x.nombre, caja: Number(s.find((h) => h.id === x.id)?.caja || 0) }));
        if (compras.length >= 1000 || !centros.length) return;
        resumen.href = window.whatsapp.enlace('', window.whatsapp.resumenDelDia({ fecha: dia, centros, compras, sinSincronizar }));
        resumen.style.display = '';
      }).catch((x) => console.warn('[resumen del día]', x.message));
    }
    async function porCentro(lista, desdeP, hastaP) {
      const gastos = await pedir(db().from('gastos').select('bodega_id, monto').gte('fecha', rangoDiaEcuadorUTC(desdeP).inicio).lte('fecha', rangoDiaEcuadorUTC(hastaP).fin));
      const { valores } = obtenerSnapshotRendimientoActual();
      const centros = sucursales.filter((x) => !filtro() || x.id === filtro());
      const total = lista.reduce((a, f) => a + Number(f.total || 0), 0);
      const medir = (nombre, compras, gasto) => {
        const qq = compras.reduce((a, f) => a + Number(f.kg || 0) / 45.359237, 0);
        const valor = compras.reduce((a, f) => a + Number(f.total || 0), 0);
        const secos = compras.reduce((a, f) => {
          const k = claveProductoConversion(f.producto);
          return ['seco', 'semiseco', 'escurrido', 'baba', 'monilla'].includes(k) ? a + Number(f.kg || 0) / 45.359237 / Math.max(Number(valores[k]) || 1, 1) : a;
        }, 0);
        return { centro: nombre, compras: new Set(compras.map((f) => f.id)).size, agricultores: new Set(compras.map((f) => f.agricultor_id)).size, quintales: qq.toFixed(2), quintales_secos_cacao: secos.toFixed(2),
          stock_qq: 0, caja: 0, valor_compras: valor.toFixed(2), promedio_por_qq: qq ? (valor / qq).toFixed(2) : '0.00', gastos: gasto.toFixed(2), parte_del_total_pct: total ? ((valor / total) * 100).toFixed(1) : '0.0' };
      };
      const suma = (l) => l.reduce((a, g) => a + Number(g.monto || 0), 0);
      filasCentros = centros.map((c) => medir(c.nombre, lista.filter((f) => f.sucursal === c.nombre), suma(gastos.filter((g) => g.bodega_id === c.id))));
      centros.forEach((c, i) => { const hoyC = s.find((x) => x.id === c.id); filasCentros[i].stock_qq = Number(hoyC?.stock || 0); filasCentros[i].caja = Number(hoyC?.caja || 0); });
      if (!filtro()) {
        const todo = medir('CONSOLIDADO', lista, suma(gastos));
        todo.stock_qq = filasCentros.reduce((a, f) => a + f.stock_qq, 0);
        todo.caja = filasCentros.reduce((a, f) => a + f.caja, 0);
        filasCentros.push(todo);
      }
      el.querySelector('[data-pcentros]').innerHTML = tabla(['Centro', 'Compras', 'Agricultores', 'Quintales', 'qq secos cacao', 'Valor compras', 'Promedio por qq', 'Gastos', 'Stock qq hoy', 'Caja hoy', '% del total'], filasCentros.map((r) => {
        const n = r.centro === 'CONSOLIDADO' ? 'b' : 'span';
        return `<tr>${[esc(r.centro), r.compras, r.agricultores, num(r.quintales), num(r.quintales_secos_cacao), usd(r.valor_compras), usd(r.promedio_por_qq), usd(r.gastos), num(r.stock_qq), usd(r.caja), `${num(r.parte_del_total_pct, 1)}%`].map((v) => `<td><${n}>${v}</${n}></td>`).join('')}</tr>`;
      }), 'Sin centros.');
    }
    el.querySelector('[data-exp-centros]').addEventListener('click', () => csv('rendimiento_por_centro', filasCentros));
    const porProducto = async () => {
      const zona = el.querySelector('[data-pcentros]');
      const desdeP = el.querySelector('[data-pdesde]').value;
      const hastaP = el.querySelector('[data-phasta]').value;
      if (!desdeP || !hastaP || desdeP > hastaP) { zona.innerHTML = '<p class="suave">Revise las fechas.</p>'; return; }
      try {
        const lista = await window.controlReporte.consultar(desdeP, hastaP, filtro());
        await porCentro(lista, desdeP, hastaP);
      } catch (e) { zona.innerHTML = `<p class="suave">No se pudo cargar: ${esc(e.message)}</p>`; }
    };
    el.querySelector('[data-pdesde]').addEventListener('change', (e) => { panelDesde = e.target.value; porProducto(); });
    el.querySelector('[data-phasta]').addEventListener('change', (e) => { panelHasta = e.target.value; porProducto(); });
    await porProducto();
  }

  // ---------- Sucursales y usuarios ----------
  async function sucursalesUsuarios(el) {
    await cargarSucursales();
    const usuarios = await pedir(db().rpc('listar_usuarios'));
    const selCentro = document.getElementById('nuevoUsuarioCentro');
    const elegido = selCentro.value;
    selCentro.innerHTML = opciones(sucursales.map((x) => [x.id, x.nombre]), elegido, '-- Elige el centro --');
    el.querySelector('[data-zona]').innerHTML = `
      <div id="editorSuc"></div>
      <div class="caja"><h3>Sucursales y centros de acopio</h3>${tabla(['Nombre', 'Tipo', 'Ubicación', 'Usuarios', ''], sucursales.map((s) => `<tr><td><b>${esc(s.nombre)}</b></td><td>${esc(s.tipo)}</td><td>${esc(s.ubicacion || '—')}</td><td>${usuarios.filter((u) => u.bodega_id === s.id).length}</td>
        <td style="white-space:nowrap"><button class="btn" data-editar-s="${s.id}">Editar</button> <button class="btn peligro" data-borrar-s="${s.id}">Eliminar</button></td></tr>`), 'Aún no hay sucursales.')}</div>
      <div class="caja"><h3>Usuarios y permisos</h3><p class="suave">El operador con sucursal asignada ve solo las compras, lotes, gastos y cierres de esa sucursal.</p>${tabla(['Correo', 'Rol', 'Sucursal', ''], usuarios.map((u) => u.rol === 'superadmin'
        ? `<tr><td>${esc(u.correo)}</td><td>Propietario</td><td>${esc(nombreSucursal(u.bodega_id))}</td><td></td></tr>`
        : `<tr data-u="${u.id}"><td>${esc(u.correo)}</td><td><select data-rol>${opciones([['admin', 'Administrador'], ['operador', 'Operador'], ['comprador', 'Comprador / Calificador'], ['tecnico', 'Técnico de campo'], ['consulta', 'Solo consulta']], u.rol)}</select></td>
           <td><select data-suc>${opciones(sucursales.map((s) => [s.id, s.nombre]), u.bodega_id, 'Sin asignar')}</select></td><td><button class="btn" data-guardar-u>Guardar</button></td></tr>`), 'No hay usuarios.')}</div>`;
    el.querySelectorAll('[data-editar-s]').forEach((b) => b.addEventListener('click', () => {
      const s = sucursales.find((x) => x.id === b.dataset.editarS);
      const z = el.querySelector('#editorSuc');
      z.innerHTML = `<form class="caja campos" style="margin-bottom:12px">
        <div><label>Nombre</label><input name="nombre" value="${esc(s.nombre)}" required></div>
        <div><label>Ubicación</label><input name="ubicacion" value="${esc(s.ubicacion)}"></div>
        <div><label>Tipo</label><select name="tipo">${opciones([['ACOPIO', 'Centro de acopio'], ['PLANTA', 'Planta'], ['INSUMOS', 'Bodega de insumos']], s.tipo)}</select></div>
        <div><button class="btn pri" type="submit">Guardar cambios</button> <button class="btn" type="button" data-cerrar>Cancelar</button></div></form>`;
      z.querySelector('[data-cerrar]').addEventListener('click', () => { z.innerHTML = ''; });
      z.querySelector('form').addEventListener('submit', (ev) => {
        ev.preventDefault();
        const d = Object.fromEntries(new FormData(ev.target));
        accion(ev.submitter, async () => {
          await pedir(db().rpc('editar_sucursal', { p_id: s.id, p_nombre: d.nombre, p_ubicacion: d.ubicacion || null, p_tipo: d.tipo }));
          aviso('Sucursal actualizada.');
          await abrir('tabSucursales');
        });
      });
      z.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
    el.querySelectorAll('[data-borrar-s]').forEach((b) => b.addEventListener('click', () => {
      const s = sucursales.find((x) => x.id === b.dataset.borrarS);
      if (!confirm(`¿Eliminar "${s.nombre}"? Si tiene historial se archivará para conservar los registros.`)) return;
      accion(b, async () => {
        const r = await pedir(db().rpc('eliminar_sucursal', { p_id: s.id }));
        aviso(r === 'archivada' ? 'Sucursal archivada: su historial se conserva.' : 'Sucursal eliminada.');
        await abrir('tabSucursales');
      });
    }));
    el.querySelectorAll('[data-guardar-u]').forEach((b) => b.addEventListener('click', () => accion(b, async () => {
      const fila = b.closest('tr');
      await pedir(db().rpc('actualizar_usuario', { p_usuario: fila.dataset.u, p_rol: fila.querySelector('[data-rol]').value, p_bodega: fila.querySelector('[data-suc]').value || null }));
      aviso('Usuario actualizado.');
    })));
  }

  // ---------- Clientes y proveedores (misma ficha, distinto papel) ----------
  const PAPELES = {
    cliente: { tab: 'tabClientes', flag: 'es_cliente', otro: 'es_proveedor', uno: 'cliente', Uno: 'Cliente', titulo: 'Clientes de exportación', clave: 'cliente_id',
      usos: ['ventas_locales', 'contratos', 'exportaciones', 'ventas_chocolate'], enUso: 'ya tiene ventas, contratos o embarques' },
    proveedor: { tab: 'tabProveedores', flag: 'es_proveedor', otro: 'es_cliente', uno: 'proveedor', Uno: 'Proveedor', titulo: 'Proveedores', clave: 'proveedor_id',
      usos: ['gastos', 'exportacion_costos', 'activos_fijos'], enUso: 'ya tiene pagos registrados' },
  };

  // lo pagado a cada proveedor: gastos del centro, gastos de embarque y activos
  async function pagosAProveedores() {
    const leer = (tabla, campos) => pedir(db().from(tabla).select(campos).not('proveedor_id', 'is', null).limit(1000));
    const [g, x, a] = await Promise.all([leer('gastos', 'proveedor_id, fecha, categoria, descripcion, monto'),
      admin() ? leer('exportacion_costos', 'proveedor_id, fecha, tipo, descripcion, monto') : [], leer('activos_fijos', 'proveedor_id, fecha, nombre, valor')]);
    return [...(g || []).map((p) => ({ ...p, que: [p.categoria, p.descripcion].filter(Boolean).join(' · ') })),
      ...(x || []).map((p) => ({ ...p, que: 'Embarque: ' + [p.tipo, p.descripcion].filter(Boolean).join(' · ') })),
      ...(a || []).map((p) => ({ ...p, que: 'Activo: ' + p.nombre, monto: p.valor }))]
      .sort((m, n) => String(n.fecha).localeCompare(String(m.fecha)));
  }

  const clientes = (el) => contactos(el, PAPELES.cliente);
  async function contactos(el, K) {
    const lista = await pedir(db().from('terceros_socios').select('id, identificacion, razon_social, telefono, direccion, es_productor, es_cliente, es_proveedor').eq(K.flag, true).order('razon_social'));
    const pagos = K.flag === 'es_proveedor' ? await pagosAProveedores() : [];
    const pagado = (id) => pagos.filter((p) => p.proveedor_id === id).reduce((t, p) => t + Number(p.monto || 0), 0);
    const botones = (c) => (puedeEditar() ? `<button type="button" class="btn" data-editar="${esc(c.id)}">Editar</button> ` : '') +
      (pagos.some((p) => p.proveedor_id === c.id) ? `<button type="button" class="btn" data-pagos="${esc(c.id)}">Ver pagos</button> ` : '') +
      (esAdmin() ? `<button type="button" class="btn" data-eliminar="${esc(c.id)}">Eliminar</button>` : '');
    el.innerHTML = `<div class="mod-titulo"><h2>${K.titulo}</h2></div>
      ${puedeEditar() ? `<form class="caja campos" id="formCliente">
        <div><label>Nombre o razón social</label><input name="razon_social" required></div>
        <div><label>Identificación fiscal</label><input name="identificacion" required></div>
        <div><label>${K.uno === 'cliente' ? 'País y dirección' : 'Dirección'}</label><input name="direccion"></div>
        <div><label>Teléfono o correo</label><input name="telefono"></div>
        <div><button class="btn pri" type="submit">Guardar ${K.uno}</button> <button type="button" class="btn" data-cancelar style="display:none">Cancelar</button></div>
        <p class="suave" data-nota></p></form>` : ''}
      <div class="caja">${tabla([K.Uno, 'Identificación', 'Dirección', 'Contacto', ...(K.uno === 'proveedor' ? ['Total pagado'] : []), ''], lista.map((c) => `<tr><td><b>${esc(c.razon_social)}</b>${c.es_productor ? ' <span class="suave">(también agricultor)</span>' : ''}</td><td>${esc(c.identificacion)}</td><td>${esc(c.direccion || '—')}</td><td>${esc(c.telefono || '—')}</td>${K.uno === 'proveedor' ? `<td><b>${usd(pagado(c.id))}</b></td>` : ''}<td>${botones(c)}</td></tr>`), `Aún no hay ${K.uno === 'cliente' ? 'clientes' : 'proveedores'}.`)}</div>
      <div data-detalle></div>`;
    el.querySelectorAll('[data-pagos]').forEach((b) => b.addEventListener('click', () => {
      const c = lista.find((x) => x.id === b.dataset.pagos);
      const zona = el.querySelector('[data-detalle]');
      zona.innerHTML = `<div class="caja"><h3>Pagos a ${esc(c.razon_social)}</h3>${tabla(['Fecha', 'Concepto', 'Monto'], pagos.filter((p) => p.proveedor_id === c.id).map((p) => `<tr><td>${fecha(p.fecha)}</td><td>${esc(p.que)}</td><td>${usd(p.monto)}</td></tr>`), '')}</div>`;
      zona.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }));
    const form = el.querySelector('#formCliente');
    let editando = null;
    const modo = (c) => {
      editando = c;
      form.reset();
      ['razon_social', 'identificacion', 'direccion', 'telefono'].forEach((k) => { form.elements[k].value = c?.[k] || ''; });
      // la cédula de un agricultor identifica sus compras: no se cambia desde aquí
      form.elements.identificacion.readOnly = !!c?.es_productor;
      form.querySelector('[type="submit"]').textContent = c ? 'Guardar cambios' : 'Guardar ' + K.uno;
      form.querySelector('[data-cancelar]').style.display = c ? '' : 'none';
      form.querySelector('[data-nota]').textContent = c?.es_productor ? 'También es agricultor: el nombre, la dirección y el teléfono cambian en las dos partes.' : '';
    };
    form?.querySelector('[data-cancelar]').addEventListener('click', () => modo(null));
    el.querySelectorAll('[data-editar]').forEach((b) => b.addEventListener('click', () => {
      modo(lista.find((c) => c.id === b.dataset.editar));
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
    el.querySelectorAll('[data-eliminar]').forEach((b) => b.addEventListener('click', () => accion(b, async () => {
      const c = lista.find((x) => x.id === b.dataset.eliminar);
      const usos = await Promise.all(K.usos.map((t) => pedir(db().from(t).select('id').eq(K.clave, c.id).limit(1))));
      if (usos.some((u) => u?.length)) return aviso(`No se puede eliminar: este ${K.uno} ${K.enUso}. Puede editar sus datos.`, true);
      const sigue = c.es_productor || c[K.otro]; // la misma persona tiene otro papel: solo se le quita este
      if (!confirm(sigue ? `¿Quitar a ${c.razon_social} de la lista? Su ficha se conserva.` : `¿Eliminar a ${c.razon_social}? No se puede deshacer.`)) return;
      const consulta = sigue ? db().from('terceros_socios').update({ [K.flag]: false }) : db().from('terceros_socios').delete();
      const { data, error } = await consulta.eq('id', c.id).select('id');
      if (error) throw new Error(error.code === '23503' ? 'No se puede eliminar: tiene movimientos registrados.' : error.message);
      if (!data?.length) throw new Error('No se pudo eliminar. Revise sus permisos.');
      aviso(sigue ? 'Quitado de la lista.' : K.Uno + ' eliminado.');
      await abrir(K.tab);
    })));
    form?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(ev.target));
      d.identificacion = d.identificacion.trim();
      accion(ev.submitter, async () => {
        const [otro] = await pedir(db().from('terceros_socios').select('id, razon_social, es_cliente, es_proveedor, es_productor').eq('centro_id', centroIdActual).eq('identificacion', d.identificacion).limit(1)) || [];
        if (otro && otro.id !== editando?.id) {
          if (editando || otro[K.flag]) return aviso(`Esa identificación ya es de ${otro.razon_social}.`, true);
          if (!confirm(`${otro.razon_social} ya está registrado como ${otro.es_productor ? 'agricultor' : K.otro === 'es_cliente' ? 'cliente' : 'proveedor'}. ¿Marcarlo también como ${K.uno}?`)) return;
          // se conserva su ficha; solo se completa lo que se escribió aquí
          const extra = Object.fromEntries(['direccion', 'telefono'].filter((k) => d[k]).map((k) => [k, d[k]]));
          const r = await pedir(db().from('terceros_socios').update({ ...extra, [K.flag]: true }).eq('id', otro.id).select('id'));
          if (!r?.length) throw new Error('No se pudo guardar. Revise sus permisos.');
        } else if (editando) {
          const r = await pedir(db().from('terceros_socios').update(d).eq('id', editando.id).select('id'));
          if (!r?.length) throw new Error('No se pudo guardar. Revise sus permisos.');
        } else {
          await pedir(db().from('terceros_socios').insert([{ ...d, centro_id: centroIdActual, [K.flag]: true, es_productor: false }]));
        }
        aviso(K.Uno + ' guardado.');
        await abrir(K.tab);
      });
    });
  }

  // ---------- Calidad y lotes ----------
  let estadoLote = '';
  // [campo, etiqueta, corto, unidad, tipo de límite, paso, máximo]
  const PARAMETROS = [
    ['humedad_pct', 'Humedad', 'H', '%', 'max', '0.01', 100],
    ['impurezas_pct', 'Impurezas', 'Imp', '%', 'max', '0.01', 100],
    ['rendimiento_pct', 'Rendimiento', 'R', '%', 'min', '0.01', 100],
    ['fermentacion_pct', 'Bien fermentados', 'Ferm', '%', 'min', '0.01', 100],
    ['violeta_pct', 'Violetas', 'Viol', '%', 'max', '0.01', 100],
    ['pizarra_pct', 'Pizarrosos', 'Piz', '%', 'max', '0.01', 100],
    ['moho_pct', 'Con moho', 'Moho', '%', 'max', '0.01', 100],
    ['insectos_pct', 'Dañados por insectos', 'Ins', '%', 'max', '0.01', 100],
    ['granos_100g', 'Granos en 100 g (tamaño de pepa)', 'Granos/100g', '', 'max', '1', null],
    ['cadmio_mg_kg', 'Cadmio', 'Cd', 'mg/kg', 'max', '0.001', null],
    ['catacion_puntaje', 'Catación (puntaje)', 'Catación', '', 'min', '0.1', 100],
  ];
  const valorTexto = (p, v) => `${num(v, 3)}${p[3] ? (p[3] === '%' ? '%' : ' ' + p[3]) : ''}`;
  // último valor registrado de cada parámetro (la lista viene del más reciente al más antiguo)
  function ultimos(analisis) {
    const u = {};
    analisis.forEach((a) => PARAMETROS.forEach(([k]) => { if (u[k] == null && a[k] != null) u[k] = Number(a[k]); }));
    return u;
  }
  const fueraDeLimite = (valores, limites) => PARAMETROS.filter(([k, , , , tipo]) => valores[k] != null && limites[k] != null &&
    (tipo === 'max' ? valores[k] > limites[k] : valores[k] < limites[k]));
  const leerLimites = async () => (await pedir(db().from('especificaciones_calidad').select('limites')))[0]?.limites || {};

  async function calidad(el) {
    let q = db().from('v_lotes').select('*').order('creado_en', { ascending: false }).limit(300);
    if (filtro()) q = q.eq('bodega_id', filtro());
    if (estadoLote) q = q.eq('estado', estadoLote);
    const [lotes, analisis, limites, eudr] = await Promise.all([
      pedir(q), pedir(db().from('analisis_calidad').select('*').order('fecha', { ascending: false }).limit(2000)), leerLimites(), window.eudr.mapa('eudr_lotes', 'lote_id'),
    ]);
    const de = {};
    analisis.forEach((a) => (de[a.lote_id] = de[a.lote_id] || []).push(a));
    const resumen = (l) => ({ humedad_pct: l.humedad_pct, impurezas_pct: l.impurezas_pct, ...ultimos(de[l.id] || []) });
    el.innerHTML = `<div class="mod-titulo"><h2>Calidad y lotes</h2><div class="filtros">
        <select id="fEstado">${opciones(Object.entries(ESTADOS_LOTE).map(([k, v]) => [k, v[0]]), estadoLote, 'Todos los estados')}</select>
        ${admin() ? '<button class="btn" id="verLimites">Límites de calidad</button>' : ''}
        <button class="btn" id="csvLotes">Exportar Excel</button></div></div>
      ${admin() ? `<form class="caja campos hidden" id="formLimites">
        <p class="suave" style="grid-column:1/-1">Ponga lo que exige su comprador o su norma. Deje en blanco lo que no quiera controlar.</p>
        ${PARAMETROS.map(([k, t, , u, tipo, paso]) => `<div><label>${t} ${u} (${tipo === 'max' ? 'máximo' : 'mínimo'})</label><input name="${k}" type="number" min="0" step="${paso}" value="${limites[k] ?? ''}"></div>`).join('')}
        <div><button class="btn pri" type="submit">Guardar límites</button></div></form>` : ''}
      <div id="detalleLote"></div>
      <div class="caja">${tabla(['Lote', 'Sucursal', 'Producto', 'Productor', 'Disponible', 'Humedad', 'Fermentación', 'Cadmio', 'Límites', 'Estado', ''], lotes.map((l) => {
        const v = resumen(l);
        const fuera = fueraDeLimite(v, limites);
        const celda = (k) => (v[k] == null ? '—' : valorTexto(PARAMETROS.find((p) => p[0] === k), v[k]));
        return `<tr>
        <td><b>${esc(l.codigo)}</b><br><span class="suave">${fecha(l.creado_en)}</span></td><td>${esc(l.sucursal)}</td><td>${esc(l.producto)}</td><td>${esc(l.productor || '—')}</td>
        <td>${num(l.disponible)} / ${num(l.cantidad)} ${esc(l.unidad)}</td><td>${celda('humedad_pct')}</td><td>${celda('fermentacion_pct')}</td><td>${celda('cadmio_mg_kg')}</td>
        <td>${fuera.length ? `<span class="chip mal" title="${esc(fuera.map((p) => p[1]).join(', '))}">${fuera.length} fuera</span>` : '—'}</td>
        <td>${chip(ESTADOS_LOTE, l.estado)}${eudr?.[l.id] && /cacao|caf[eé]/i.test(l.producto) ? '<br>' + window.eudr.conforme(eudr[l.id].faltas) : ''}</td><td><button class="btn" data-lote="${l.id}">Abrir</button></td></tr>`; }), 'No hay lotes. Cada compra crea uno.')}</div>`;
    el.querySelector('#fEstado').addEventListener('change', (e) => { estadoLote = e.target.value; abrir('tabCalidad'); });
    el.querySelector('#csvLotes').addEventListener('click', () => csv('lotes', lotes.map(({ id, bodega_id, ...r }) => {
      const v = resumen({ ...r, id });
      return { ...r, ...Object.fromEntries(PARAMETROS.map(([k]) => [k, v[k] ?? null])), fuera_de_limite: fueraDeLimite(v, limites).map((p) => p[1]).join('; ') };
    })));
    el.querySelector('#verLimites')?.addEventListener('click', () => el.querySelector('#formLimites').classList.toggle('hidden'));
    el.querySelector('#formLimites')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const nuevos = Object.fromEntries([...new FormData(ev.target)].filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)]));
      accion(ev.submitter, async () => {
        const hay = await pedir(db().from('especificaciones_calidad').select('empresa_id'));
        await pedir(hay.length
          ? db().from('especificaciones_calidad').update({ limites: nuevos, actualizado_en: new Date().toISOString() }).eq('empresa_id', hay[0].empresa_id)
          : db().from('especificaciones_calidad').insert([{ limites: nuevos }]));
        aviso('Límites guardados.');
        await abrir('tabCalidad');
      });
    });
    el.querySelectorAll('[data-lote]').forEach((b) => b.addEventListener('click', () => detalleLote(el, lotes.find((l) => l.id === b.dataset.lote), limites)));
  }

  async function detalleLote(el, l, limites) {
    const [analisis, envios] = await Promise.all([
      pedir(db().from('analisis_calidad').select('*').eq('lote_id', l.id).order('fecha', { ascending: false })),
      pedir(db().from('exportacion_lotes').select('cantidad, exportaciones(codigo, destino, estado)').eq('lote_id', l.id)),
    ]);
    const valores = ultimos(analisis);
    const fuera = fueraDeLimite(valores, limites).map((p) => p[0]);
    const z = el.querySelector('#detalleLote');
    z.innerHTML = `<div class="caja" style="margin-bottom:12px"><div class="mod-titulo"><h3>Trazabilidad del lote ${esc(l.codigo)}</h3><button class="btn" data-cerrar>Cerrar</button></div>
      <div class="dos"><div>
        <div class="fila"><span>Productor</span><b>${esc(l.productor || '—')}</b></div>
        <div class="fila"><span>Finca / GPS</span><b>${esc(l.finca || '—')} ${esc(l.gps || '')}</b></div>
        <div class="fila"><span>Comprobante de compra</span><b>${esc(l.comprobante || '—')}</b></div>
        <div class="fila"><span>Sucursal de ingreso</span><b>${esc(l.sucursal)}</b></div>
        <div class="fila"><span>Costo del lote</span><b>${usd(l.costo_total)}</b></div>
        ${envios.map((x) => `<div class="fila"><span>Embarque ${esc(x.exportaciones?.codigo)} → ${esc(x.exportaciones?.destino || '')}</span><b>${num(x.cantidad)} ${esc(l.unidad)}</b></div>`).join('')}
        <h3 style="margin-top:12px">Resultados vigentes</h3>
        ${PARAMETROS.filter(([k]) => valores[k] != null).map((p) => `<div class="fila"><span>${p[1]}</span><b>${valorTexto(p, valores[p[0]])} ${fuera.includes(p[0]) ? '<span class="chip mal">Fuera de límite</span>' : limites[p[0]] != null ? '<span class="chip ok">Cumple</span>' : ''}</b></div>`).join('') || '<p class="suave">Sin resultados.</p>'}
        <h3 style="margin-top:12px">Historial de análisis</h3>
        ${analisis.map((a) => `<div class="fila"><span>${fechaHora(a.fecha)} · ${PARAMETROS.filter(([k]) => a[k] != null).map((p) => `${p[2]} ${valorTexto(p, a[p[0]])}`).join(' · ')} ${esc(a.catacion_notas || '')} ${esc(a.notas || '')}</span>${chip(ESTADOS_LOTE, a.resultado)}</div>`).join('') || '<p class="suave">Sin análisis.</p>'}
      </div>
      ${puedeEditar() && l.estado !== 'ANULADO' ? `<form id="formAnalisis" class="campos">
        <p class="suave" style="grid-column:1/-1">Llene solo lo que midió. Los resultados de laboratorio (cadmio) se pueden registrar después.</p>
        ${PARAMETROS.map(([k, t, , u, , paso, max]) => `<div><label>${t} ${u}</label><input name="${k}" type="number" step="${paso}" min="0" ${max ? `max="${max}"` : ''}></div>`).join('')}
        <div style="grid-column:1/-1"><label>Notas de catación (aroma, sabor)</label><input name="catacion_notas"></div>
        <div><label>Resultado</label><select name="res">${opciones([['APTO', 'Apto para embarque'], ['EN_PROCESO', 'En secado / proceso'], ['OBSERVADO', 'Observado (bloquear)']], ['APTO', 'EN_PROCESO', 'OBSERVADO'].includes(l.estado) ? l.estado : 'EN_PROCESO')}</select></div>
        <div style="grid-column:1/-1"><label>Observaciones</label><input name="n"></div>
        <div><button class="btn pri" type="submit">Registrar análisis</button></div></form>` : '<div></div>'}
      </div><div id="extraLote"></div></div>`;
    z.querySelector('[data-cerrar]').addEventListener('click', () => { z.innerHTML = ''; });
    await window.extraLote(z.querySelector('#extraLote'), l, () => abrir('tabCalidad'));
    z.querySelector('#formAnalisis')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(ev.target));
      const n = (v) => (v === '' ? null : Number(v));
      const medidos = Object.fromEntries(PARAMETROS.filter(([k]) => d[k] !== '').map(([k]) => [k, Number(d[k])]));
      const granos = ['fermentacion_pct', 'violeta_pct', 'pizarra_pct', 'moho_pct'].reduce((a, k) => a + (medidos[k] || 0), 0);
      if (granos > 100.01) return aviso('Fermentados, violetas, pizarrosos y moho suman más de 100%.', true);
      const malos = fueraDeLimite({ ...valores, ...medidos }, limites);
      if (d.res === 'APTO' && malos.length && !d.n.trim()) return aviso(`Fuera de límite: ${malos.map((p) => p[1]).join(', ')}. Para marcarlo apto, explique por qué en Observaciones.`, true);
      const { humedad_pct, impurezas_pct, rendimiento_pct, ...extra } = medidos;
      accion(ev.submitter, async () => {
        await pedir(db().rpc('registrar_analisis', { p_lote: l.id, p_resultado: d.res, p_humedad: n(d.humedad_pct), p_impurezas: n(d.impurezas_pct), p_rendimiento: n(d.rendimiento_pct), p_notas: d.n || null, p_extra: { ...extra, catacion_notas: d.catacion_notas || null } }));
        aviso('Análisis registrado.');
        await abrir('tabCalidad');
      });
    });
    z.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---------- Bodega ----------
  const UNIDADES = [['UND', 'Unidad'], ['SACO', 'Saco'], ['QQ', 'Quintal'], ['KG', 'Kilo'], ['LB', 'Libra'], ['LT', 'Litro']];
  const MOVIMIENTOS = { COMPRA: 'Compra', VENTA: 'Venta / despacho', TRANSF_ENTRADA: 'Traslado (entra)', TRANSF_SALIDA: 'Traslado (sale)', CONSUMO_PROCESO: 'Consumo en proceso', INGRESO_PROCESO: 'Ingreso de proceso', AJUSTE_MERMA: 'Merma / anulación', ENTRADA_MANUAL: 'Entrada', SALIDA_MANUAL: 'Salida', AJUSTE_ENTRADA: 'Ajuste (+)', AJUSTE_SALIDA: 'Ajuste (−)', AJUSTE_PRECIO: 'Ajuste de precio' };
  let bodegaVista = null;

  async function bodega(el) {
    await cargarSucursales();
    if (!sucursales.length) { el.innerHTML = '<div class="caja"><p>Primero crea una sucursal en "Sucursales y usuarios".</p></div>'; return; }
    if (filtro()) bodegaVista = filtro();
    if (!sucursales.some((s) => s.id === bodegaVista)) {
      const { data } = await db().auth.getUser();
      const perfil = await pedir(db().from('perfiles').select('bodega_id').eq('id', data.user.id).single());
      bodegaVista = sucursales.some((s) => s.id === perfil?.bodega_id) ? perfil.bodega_id : sucursales[0].id;
    }
    const [productos, stock, precios, categorias, movs] = await Promise.all([
      pedir(db().from('productos').select('id, nombre, descripcion, unidad_base, categoria_id, empresa_id, activo').order('nombre')),
      pedir(db().from('stock_bodega').select('producto_id, cantidad_actual, costo_promedio, valor_total').eq('bodega_id', bodegaVista)),
      pedir(db().from('precios_producto').select('producto_id, precio_venta')),
      pedir(db().from('categorias_producto').select('id, nombre').order('nombre')),
      pedir(db().from('kardex_movimientos').select('fecha, producto_id, tipo_movimiento, documento_referencia, entrada_cantidad, salida_cantidad, costo_unitario_mov, saldo_cantidad, observacion').eq('bodega_id', bodegaVista).order('fecha', { ascending: false }).limit(100)),
    ]);
    const existencia = Object.fromEntries(stock.map((s) => [s.producto_id, s]));
    const venta = Object.fromEntries(precios.map((p) => [p.producto_id, Number(p.precio_venta)]));
    const porId = Object.fromEntries(productos.map((p) => [p.id, p]));
    const filas = productos.filter((p) => (p.activo && (p.empresa_id || Number(existencia[p.id]?.cantidad_actual) > 0)) || Number(existencia[p.id]?.cantidad_actual) > 0);
    const valorTotal = stock.reduce((a, s) => a + Number(s.valor_total || 0), 0);

    el.innerHTML = `<div class="mod-titulo"><h2>Bodega</h2><div class="filtros">
        <select id="bBodega">${opciones(sucursales.map((s) => [s.id, s.nombre]), bodegaVista)}</select>
        <input id="bBuscar" placeholder="Buscar producto" style="width:180px">
        ${puedeEditar() ? '<button class="btn" data-mov-libre>Entrada / salida</button>' : ''}
        ${admin() ? '<button class="btn pri" data-nuevo>+ Producto</button>' : ''}
        <button class="btn" data-csv-stock>Excel</button></div></div>
      <div class="kpis"><div class="kpi"><span>Valor almacenado (al costo)</span><b>${usd(valorTotal)}</b></div><div class="kpi"><span>Productos con existencias</span><b>${stock.filter((s) => Number(s.cantidad_actual) > 0).length}</b></div></div>
      <div id="bForm"></div>
      <div class="caja"><h3>Existencias</h3>${tabla(['Producto', 'Cantidad', 'Costo unitario', 'Valor', 'Precio venta', ''], filas.map((p) => {
        const s = existencia[p.id] || {};
        return `<tr data-nombre="${esc((p.nombre + ' ' + (p.descripcion || '')).toLowerCase())}"><td><b>${esc(p.nombre)}</b><br><span class="suave">${esc(p.descripcion || '')}</span></td>
          <td>${num(s.cantidad_actual, 4)} ${esc(p.unidad_base)}</td><td>${usd(s.costo_promedio)}</td><td>${usd(s.valor_total)}</td><td>${venta[p.id] == null ? '—' : usd(venta[p.id])}</td>
          <td style="white-space:nowrap">${puedeEditar() ? `<button class="btn" data-a="ENTRADA" data-p="${p.id}">Entrada</button> <button class="btn" data-a="SALIDA" data-p="${p.id}">Salida</button>` : ''}
          ${admin() ? ` <button class="btn" data-a="CONTEO" data-p="${p.id}">Ajustar stock</button> <button class="btn" data-a="PRECIO" data-p="${p.id}">Ajustar precio</button>${p.empresa_id ? ` <button class="btn" data-a="EDITAR" data-p="${p.id}">Editar</button>` : ''}` : ''}</td></tr>`;
      }), 'Aún no hay productos en esta bodega. Usa "+ Producto" o registra una entrada.')}</div>
      <div class="caja"><h3>Ingresos y salidas (últimos 100)</h3>${tabla(['Fecha', 'Producto', 'Movimiento', 'Entra', 'Sale', 'Saldo', 'Costo unit.', 'Detalle'], movs.map((k) => `<tr><td>${fechaHora(k.fecha)}</td><td>${esc(porId[k.producto_id]?.nombre || '—')}</td><td>${esc(MOVIMIENTOS[k.tipo_movimiento] || k.tipo_movimiento)}</td><td>${Number(k.entrada_cantidad) ? num(k.entrada_cantidad, 4) : ''}</td><td>${Number(k.salida_cantidad) ? num(k.salida_cantidad, 4) : ''}</td><td>${num(k.saldo_cantidad, 4)}</td><td>${usd(k.costo_unitario_mov)}</td><td>${esc(k.observacion || k.documento_referencia)}</td></tr>`), 'Sin movimientos.')}</div>`;

    const zona = el.querySelector('#bForm');
    const recargar = () => abrir('tabBodega');
    pedir(db().from('guias_transferencia').select('id').eq('estado', 'EN_TRANSITO')).then((g) => {
      if (g?.length && puedeEditar()) el.querySelector('.mod-titulo .filtros').insertAdjacentHTML('afterbegin', `<button class="btn" data-ir="tabTraslados">Recibir traslado (${g.length})</button>`);
    }).catch(() => {});
    el.querySelector('#bBodega').addEventListener('change', (e) => { bodegaVista = e.target.value; verSel.value = ''; marcarSucursal(); recargar(); });
    el.querySelector('#bBuscar').addEventListener('input', (e) => {
      const q = e.target.value.toLowerCase();
      el.querySelectorAll('tr[data-nombre]').forEach((tr) => tr.classList.toggle('hidden', !tr.dataset.nombre.includes(q)));
    });
    el.querySelector('[data-csv-stock]').addEventListener('click', () => csv('existencias', filas.map((p) => ({ bodega: nombreSucursal(bodegaVista), producto: p.nombre, descripcion: p.descripcion, unidad: p.unidad_base, cantidad: Number(existencia[p.id]?.cantidad_actual || 0), costo_unitario: Number(existencia[p.id]?.costo_promedio || 0), valor: Number(existencia[p.id]?.valor_total || 0), precio_venta: venta[p.id] ?? '' }))));

    // formulario en la parte superior para la acción elegida
    function formulario(titulo, campos, enviar) {
      zona.innerHTML = `<form class="caja" style="margin-bottom:12px"><h3>${esc(titulo)}</h3><div class="campos">${campos}
        <div><button class="btn pri" type="submit">Guardar</button> <button class="btn" type="button" data-cerrar>Cancelar</button></div></div></form>`;
      zona.querySelector('[data-cerrar]').addEventListener('click', () => { zona.innerHTML = ''; });
      zona.querySelector('form').addEventListener('submit', (ev) => {
        ev.preventDefault();
        const d = Object.fromEntries(new FormData(ev.target));
        accion(ev.submitter, async () => { await enviar(d); aviso('Guardado.'); await recargar(); });
      });
      zona.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    const n = (v) => (v === '' || v == null ? null : Number(v));
    const campo = (nombre, etiqueta, extra = '') => `<div><label>${etiqueta}</label><input name="${nombre}" ${extra}></div>`;
    const cantidad = (nombre, etiqueta, extra = '') => campo(nombre, etiqueta, `type="number" step="0.0001" min="0" ${extra}`);
    const categoriaBase = categorias.find((c) => c.nombre === 'Balanceados e Insumos')?.id || categorias[0]?.id;

    function formProducto(p) {
      formulario(p ? 'Editar producto' : 'Nuevo producto',
        campo('nombre', 'Nombre', `required value="${esc(p?.nombre)}"`) + campo('descripcion', 'Descripción', `value="${esc(p?.descripcion)}"`) +
        `<div><label>Unidad</label><select name="unidad" ${p ? 'disabled' : ''}>${opciones(UNIDADES, p?.unidad_base || 'UND')}</select></div>
         <div><label>Categoría</label><select name="categoria">${opciones(categorias.map((c) => [c.id, c.nombre]), p?.categoria_id || categoriaBase)}</select></div>` +
        (p ? `<div><label>Estado</label><select name="activo">${opciones([['1', 'Activo'], ['0', 'Inactivo']], p.activo ? '1' : '0')}</select></div>`
          : cantidad('cantidad', 'Cantidad inicial') + campo('costo', 'Costo por unidad ($)', 'type="number" step="0.0001" min="0"') + campo('venta', 'Precio de venta ($, opcional)', 'type="number" step="0.01" min="0"')),
        async (d) => {
          if (!p && n(d.cantidad) > 0 && n(d.costo) == null) throw new Error('Indica el costo por unidad.');
          const id = await pedir(db().rpc('guardar_producto', { p_id: p?.id || null, p_nombre: d.nombre, p_descripcion: d.descripcion || null, p_unidad: p?.unidad_base || d.unidad, p_categoria: d.categoria, p_activo: p ? d.activo === '1' : true }));
          if (p) return;
          if (n(d.cantidad) > 0) await pedir(db().rpc('movimiento_bodega', { p_bodega: bodegaVista, p_producto: id, p_tipo: 'ENTRADA', p_cantidad: n(d.cantidad), p_costo: n(d.costo), p_nota: 'Saldo inicial' }));
          if (n(d.venta) != null) await pedir(db().rpc('ajustar_precio', { p_bodega: bodegaVista, p_producto: id, p_costo: null, p_venta: n(d.venta), p_motivo: 'Precio inicial' }));
        });
    }
    function formAccion(tipo, p) {
      const s = existencia[p.id] || {};
      const hay = `${num(s.cantidad_actual, 4)} ${p.unidad_base}`;
      const base = { p_bodega: bodegaVista, p_producto: p.id };
      if (tipo === 'ENTRADA' || tipo === 'SALIDA') {
        formulario(`${tipo === 'ENTRADA' ? 'Entrada' : 'Salida'} de ${p.nombre} (hay ${hay})`,
          cantidad('cantidad', 'Cantidad', 'required') + (tipo === 'ENTRADA' ? campo('costo', 'Costo por unidad ($)', `type="number" step="0.0001" min="0" required value="${Number(s.costo_promedio || 0) || ''}"`) : '') +
          campo('nota', tipo === 'ENTRADA' ? 'Detalle (proveedor, factura)' : 'Motivo / destino', tipo === 'SALIDA' ? 'required' : ''),
          (d) => pedir(db().rpc('movimiento_bodega', { ...base, p_tipo: tipo, p_cantidad: n(d.cantidad), p_costo: n(d.costo), p_nota: d.nota || null })));
      } else if (tipo === 'CONTEO') {
        formulario(`Ajuste de inventario: ${p.nombre} (el sistema dice ${hay})`,
          cantidad('contado', 'Cantidad contada', 'required') + campo('motivo', 'Motivo', 'required'),
          (d) => pedir(db().rpc('ajustar_inventario', { ...base, p_contado: n(d.contado), p_motivo: d.motivo })));
      } else {
        formulario(`Ajuste de precio: ${p.nombre} (costo actual ${usd(s.costo_promedio)})`,
          campo('costo', 'Nuevo costo por unidad ($)', 'type="number" step="0.0001" min="0"') + campo('venta', 'Nuevo precio de venta ($)', `type="number" step="0.01" min="0" placeholder="${venta[p.id] ?? ''}"`) + campo('motivo', 'Motivo', 'required'),
          (d) => pedir(db().rpc('ajustar_precio', { ...base, p_costo: n(d.costo), p_venta: n(d.venta), p_motivo: d.motivo })));
      }
    }
    el.querySelector('[data-nuevo]')?.addEventListener('click', () => formProducto(null));
    el.querySelector('[data-mov-libre]')?.addEventListener('click', () => {
      // permite mover cualquier producto, aunque todavía no tenga existencias aquí
      zona.innerHTML = `<div class="caja campos" style="margin-bottom:12px"><div><label>Producto</label><select id="bProd">${opciones(productos.filter((p) => p.activo).map((p) => [p.id, p.nombre]), '', 'Elige…')}</select></div>
        <div><button class="btn pri" type="button" data-t="ENTRADA">Entrada</button> <button class="btn" type="button" data-t="SALIDA">Salida</button></div></div>`;
      zona.querySelectorAll('[data-t]').forEach((b) => b.addEventListener('click', () => {
        const p = porId[zona.querySelector('#bProd').value];
        if (!p) return aviso('Elige un producto.', true);
        formAccion(b.dataset.t, p);
      }));
    });
    el.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => {
      const p = porId[b.dataset.p];
      if (b.dataset.a === 'EDITAR') formProducto(p); else formAccion(b.dataset.a, p);
    }));
  }

  // ---------- Exportaciones ----------
  let embarqueAbierto = null;
  async function exportaciones(el) {
    const [lista, clientesL] = await Promise.all([
      pedir(db().from('exportaciones').select('*, exportacion_lotes(cantidad, costo, lote_id), exportacion_costos(id, tipo, descripcion, monto, cuenta_id)').order('creado_en', { ascending: false })),
      pedir(db().from('terceros_socios').select('id, razon_social').eq('es_cliente', true).order('razon_social')),
    ]);
    const cliente = (id) => clientesL.find((c) => c.id === id)?.razon_social || '—';
    const margen = (e) => Number(e.ingreso_usd) - e.exportacion_lotes.reduce((a, x) => a + Number(x.costo), 0) - e.exportacion_costos.reduce((a, x) => a + Number(x.monto), 0);
    const bf = window.buscarFechas;
    const campo = bf.por('embarques', 'fecha_embarque');
    const ver = lista.filter((x) => bf.dentro('embarques', x[campo]));
    el.innerHTML = `<div class="mod-titulo"><h2>Exportaciones y despachos</h2><button class="btn" id="csvExp">Exportar Excel</button></div>
      ${admin() ? `<form class="caja campos" id="formExp">
        <div><label>Código del embarque</label><input name="codigo" required placeholder="EXP-2027-001"></div>
        <div><label>Cliente</label><select name="cliente_id">${opciones(clientesL.map((c) => [c.id, c.razon_social]), '', 'Sin asignar')}</select></div>
        <div><label>Destino</label><input name="destino"></div>
        <div><label>Valor de venta (USD)</label><input name="ingreso_usd" type="number" min="0" step="0.01" value="0"></div>
        <div class="checks"><label><input type="checkbox" name="mercado_ue" checked> Va a la Unión Europea (EUDR)</label></div>
        <div><button class="btn pri" type="submit">Crear embarque</button></div></form>` : ''}
      <div id="detalleExp"></div>
      ${bf.html('embarques', `${ver.length} embarque(s) · venta ${usd(ver.filter((x) => x.estado !== 'ANULADO').reduce((a, x) => a + Number(x.ingreso_usd), 0))}. Los que no tienen la fecha elegida no aparecen al buscar.`, [['fecha_embarque', 'Fecha de embarque'], ['eta', 'Llegada estimada (ETA)'], ['creado_en', 'Fecha de registro']])}
      <div class="caja">${tabla(['Embarque', 'Cliente', 'Destino', 'ETA', 'Venta', 'Margen', 'Estado', ''], ver.map((e) => `<tr><td><b>${esc(e.codigo)}</b></td><td>${esc(cliente(e.cliente_id))}</td><td>${esc(e.destino || '—')}</td><td>${fecha(e.eta)}</td><td>${usd(e.ingreso_usd)}</td><td>${e.estado === 'ANULADO' ? '—' : usd(margen(e))}</td><td>${chip(ESTADOS_EXP, e.estado)}</td><td><button class="btn" data-exp="${e.id}">Abrir</button></td></tr>`), bf.activo('embarques') ? 'No hay embarques en esas fechas.' : 'Aún no hay embarques.')}</div>`;
    bf.conectar(el, 'embarques', () => abrir('tabExportaciones'));
    el.querySelector('#csvExp').addEventListener('click', () => csv('exportaciones', ver.map((e) => ({ codigo: e.codigo, cliente: cliente(e.cliente_id), destino: e.destino, estado: e.estado, fecha_embarque: e.fecha_embarque, eta: e.eta, venta: Number(e.ingreso_usd), margen: margen(e) }))));
    el.querySelector('#formExp')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(ev.target));
      accion(ev.submitter, async () => {
        const [nuevo] = await pedir(db().from('exportaciones').insert([{ codigo: d.codigo.trim(), cliente_id: d.cliente_id || null, destino: d.destino || null, ingreso_usd: Number(d.ingreso_usd || 0), mercado_ue: Boolean(d.mercado_ue) }]).select('id'));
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
    const cuentas = await window.cuentasDePago();
    const proveedores = await pedir(db().from('terceros_socios').select('id, razon_social').eq('es_proveedor', true).order('razon_social'));
    const armando = admin() && ['PREPARACION', 'EN_ADUANA'].includes(e.estado);
    const libres = lotes.filter((l) => Number(l.disponible) > 0 && l.estado !== 'OBSERVADO' && !e.exportacion_lotes.some((x) => x.lote_id === l.id));
    const eudr = e.mercado_ue ? await window.eudr.mapa('eudr_lotes', 'lote_id') : null;
    const noConforme = (id) => Boolean(eudr?.[id]?.faltas.length);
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
          <div><label>Lote disponible</label><select name="lote" required>${opciones(libres.map((l) => [l.id, `${noConforme(l.id) ? '✗ NO CONFORME UE · ' : ''}${l.codigo} · ${l.producto} · ${num(l.disponible)} qq · ${l.sucursal}`]), '', 'Elige…')}</select></div>
          <div><label>Cantidad (qq)</label><input name="cant" type="number" step="0.0001" min="0.0001" required></div>
          <div><button class="btn pri" type="submit">Asignar</button></div></form>` : ''}
      </div><div>
        <h3>Costos de exportación</h3>
        ${e.exportacion_costos.map((c) => `<div class="fila"><span>${esc(c.tipo)} ${esc(c.descripcion || '')}${c.cuenta_id ? ` <span class="suave">(pagado de ${esc(cuentas.nombre(c.cuenta_id))})</span>` : ''}</span><b>${usd(c.monto)}</b>${admin() && abierto ? `<button type="button" class="btn" data-quitar-costo="${esc(c.id)}">Quitar</button>` : ''}</div>`).join('') || '<p class="suave">Sin costos.</p>'}
        ${admin() && abierto ? `<form id="formCosto" class="campos" style="margin-top:10px">
          <div><label>Tipo</label><select name="tipo">${opciones(['Flete', 'Seguro', 'Inspección', 'Puerto / naviera', 'Aduana', 'Otros'].map((t) => [t, t]), 'Flete')}</select></div>
          <div><label>Detalle</label><input name="descripcion"></div>
          <div><label>Monto (USD)</label><input name="monto" type="number" step="0.01" min="0.01" required></div>
          <div><label>Proveedor (opcional)</label><select name="proveedor_id">${opciones((proveedores || []).map((p) => [p.id, p.razon_social]), '', 'Sin proveedor')}</select></div>
          <div><label>¿De dónde sale el dinero?</label><select name="cuenta_id" required>${cuentas.opciones}</select></div>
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
      <h3 style="margin-top:12px">Fotos del despacho</h3><div data-evid="despacho" data-ref="${e.id}"></div>
      <div id="extraExp"></div>
      <div id="eudrExp"></div>
    </div>`;
    const recargar = () => abrir('tabExportaciones');
    window.evidencia?.pintar(z);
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
      const cuenta = d.cuenta_id === 'no' ? null : d.cuenta_id;
      if (cuenta && !confirm(`¿Sacar ${usd(d.monto)} de ${cuentas.nombre(cuenta)}?`)) return;
      accion(ev.submitter, async () => { await pedir(db().from('exportacion_costos').insert([{ exportacion_id: e.id, tipo: d.tipo, descripcion: d.descripcion || null, monto: Number(d.monto), cuenta_id: cuenta, proveedor_id: d.proveedor_id || null }])); await recargar(); });
    });
    z.querySelectorAll('[data-quitar-costo]').forEach((b) => b.addEventListener('click', () => {
      const c = e.exportacion_costos.find((x) => x.id === b.dataset.quitarCosto);
      if (!confirm('¿Quitar este gasto?' + (c.cuenta_id ? ' El pago se anula y el dinero vuelve a la cuenta.' : ''))) return;
      accion(b, async () => {
        const borrado = await pedir(db().from('exportacion_costos').delete().eq('id', c.id).select('id'));
        if (!borrado?.length) throw new Error('No se pudo quitar. Revise sus permisos.');
        await recargar();
      });
    }));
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
    await window.extraExpediente(z.querySelector('#extraExp'), e, porId, { editable: admin() && abierto, recargar, docs: DOCS });
    await window.eudr.embarque(z.querySelector('#eudrExp'), e, porId, { admin: admin(), recargar });
  }

  // ---------- Reportes y auditoría ----------
  const TABLAS = { ventas_locales: 'Venta local', ventas_locales_cobros: 'Cobro de venta local', recepciones_comprador: 'Recepción de comprador', productos: 'Producto', precios_producto: 'Precio de venta', documentos_comerciales: 'Compra', gastos: 'Gasto', cierres_caja: 'Cierre de caja', movimientos_tesoreria: 'Movimiento de dinero', lotes: 'Lote', analisis_calidad: 'Análisis de calidad', labores_lote: 'Labor de lote', contratos: 'Contrato', cobros_exportacion: 'Cobro', apoyos_productor: 'Apoyo a productor', exportaciones: 'Embarque', exportacion_lotes: 'Lote en embarque', exportacion_costos: 'Costo de exportación', finca_documentos: 'Documento de finca', agricultor_cuentas: 'Cuenta bancaria de agricultor', produccion_chocolate: 'Lote de chocolate', guias_transferencia: 'Traslado', sri_config: 'Datos SRI', sri_comprobantes: 'Comprobante SRI', agencias_bodegas: 'Sucursal', perfiles: 'Usuario', terceros_socios: 'Productor / cliente' };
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
    const compradas = await window.controlReporte.consultar(desde, hasta, filtro());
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
      <div class="caja"><div class="mod-titulo"><h3>Cierre del periodo por sucursal</h3><div class="filtros"><button class="btn" data-csv="resumen">Resumen Excel</button><button class="btn" data-csv="compras">Compras Excel</button><button class="btn" data-csv="gastos">Gastos Excel</button></div></div>
        ${tabla(['Sucursal', 'Compras', 'Total pagado', 'Retenciones', 'Gastos', 'Anuladas'], porSucursal.map((r) => `<tr><td><b>${esc(r.sucursal)}</b></td><td>${r.compras}</td><td>${usd(r.total)}</td><td>${usd(r.retenciones)}</td><td>${usd(r.gastos)}</td><td>${r.anuladas}</td></tr>`), 'Sin sucursales.')}
        ${docs.length === 1000 || gastos.length === 1000 ? '<p class="suave">Se muestran los primeros 1.000 registros; acorta el periodo.</p>' : ''}</div>
      <div class="caja"><div class="mod-titulo"><h3>Bitácora de auditoría (últimos 200 del periodo)</h3><button class="btn" data-csv="auditoria">Auditoría Excel</button></div>
        ${tabla(['Fecha', 'Usuario', 'Acción', 'Registro', 'Detalle', 'Sucursal'], registro.map((r) => `<tr><td>${fechaHora(r.fecha)}</td><td>${esc(quien(r.usuario_id))}</td><td>${ACCIONES[r.accion] || r.accion}</td><td>${esc(TABLAS[r.tabla] || r.tabla)}</td><td>${detalle(r)}</td><td>${esc(r.bodega_id ? nombreSucursal(r.bodega_id) : '—')}</td></tr>`), 'Sin movimientos en el periodo.')}</div>`;
    el.querySelector('#rDesde').addEventListener('change', (e) => { desde = e.target.value; abrir('tabReportes'); });
    el.querySelector('#rHasta').addEventListener('change', (e) => { hasta = e.target.value; abrir('tabReportes'); });
    const datos = {
      resumen: () => porSucursal,
      productos: () => window.controlReporte.resumenPorProducto(compradas).map((r) => ({ producto: r.producto, compras: r.compras, quintales: r.quintales, valor: r.valor, por_centro: r.centros.map(([c, q]) => `${c}: ${q.toFixed(2)} qq`).join('; ') })),
      compras: () => docs.map(({ bodega_id, ...d }) => ({ sucursal: nombreSucursal(bodega_id), ...d })),
      gastos: () => gastos.map(({ bodega_id, ...g }) => ({ sucursal: nombreSucursal(bodega_id), ...g })),
      auditoria: () => registro.map((r) => ({ fecha: r.fecha, usuario: quien(r.usuario_id), accion: r.accion, registro: r.tabla, id: r.registro_id, antes: r.antes, despues: r.despues })),
    };
    el.querySelectorAll('[data-csv]').forEach((b) => b.addEventListener('click', () => csv(b.dataset.csv, datos[b.dataset.csv]())));
  }

  // ---------- navegación ----------
  const MODULOS = { tabProveedores: (el) => contactos(el, PAPELES.proveedor), tabProyeccion: (el) => window.moduloProyeccion(el), tabBolsa: (el) => window.moduloBolsa(el), tabUtilidad: (el) => window.moduloUtilidad(el), tabVentas: (el) => window.moduloVentas(el), tabTraslados: (el) => window.moduloTraslados(el), tabSri: (el) => window.moduloSri(el), tabPanel: panel, tabSucursales: sucursalesUsuarios, tabClientes: clientes, tabCalidad: calidad, tabTrazabilidad: (el) => window.moduloTrazabilidad(el), tabBodega: bodega, tabExportaciones: exportaciones, tabChocolate: (el) => window.moduloChocolate(el), tabReportes: reportes, tabAnticipos: (el) => window.moduloAnticipos(el), tabContratos: (el) => window.moduloContratos(el), tabCuentas: (el) => window.moduloCuentas(el), tabApoyos: (el) => window.moduloApoyos(el), tabFirma: (el) => window.moduloFirma(el), tabRecepcion: (el) => window.moduloRecepcion(el), tabCampo: (el) => window.moduloCampo(el) };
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
    if (navigator.onLine === false && tab !== 'tabCampo') { zona.innerHTML = '<div class="caja"><p>Sin conexión. Puedes seguir registrando compras, gastos y agricultores; esta vista se carga al volver Internet.</p></div>'; return; }
    try {
      if (!sucursales.length && tab !== 'tabCampo') await cargarSucursales();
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

  // Los sueldos van junto a los empleados, y las cuentas bancarias junto a sus saldos
  const tarjeta = (id) => document.getElementById(id)?.closest('.card');
  const roles = tarjeta('formCrearRol');
  if (roles) document.getElementById('seccionNomina').appendChild(roles);
  const banco = tarjeta('btnCrearBanco');
  if (banco) document.getElementById('seccionTesoreriaNomina').insertBefore(banco, tarjeta('formMovTesoreria'));
  document.getElementById('btnCrearBanco')?.addEventListener('click', () => setTimeout(() => document.getElementById('btnRefrescarTesoreria')?.click(), 1500));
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
  verSel.addEventListener('change', () => {
    marcarSucursal();
    if (actual) abrir(actual); else nav.querySelector('[aria-current="page"]')?.click(); // recarga la pantalla en la que se está
  });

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
    document.getElementById('tabTraslados').style.display = '';
    document.getElementById('tabSri').style.display = '';
    ['tabSucursales', 'tabReportes', 'tabFirma', 'tabChocolate'].forEach((id) => { document.getElementById(id).style.display = admin() ? '' : 'none'; });
    ['tabExportaciones', 'tabContratos', 'tabClientes', 'tabTesoreriaNomina', 'tabNomina', 'tabActivos'].forEach((id) => { document.getElementById(id).style.display = rolUsuario === 'operador' ? 'none' : ''; });
    if (rolUsuario === 'operador') cargarSucursales().catch(() => {});
    document.getElementById('tabRecepcion').style.display = rolUsuario === 'consulta' ? 'none' : '';
    document.getElementById('tabVentas').style.display = '';
    document.getElementById('tabUtilidad').style.display = admin() || rolUsuario === 'consulta' ? '' : 'none';
    document.body.classList.toggle('solo-compras', soloCompras);
    if (soloCompras) document.querySelectorAll('#appNav button').forEach((b) => { if (!['tabComprar', 'tabAgricultores', 'tabCaja'].includes(b.id)) b.style.display = 'none'; });
    document.body.classList.toggle('solo-campo', soloCampo);
    document.getElementById('tabCampo').style.display = soloCampo || admin() ? '' : 'none';
    if (soloCampo) document.querySelectorAll('#appNav button').forEach((b) => { b.style.display = ['tabCampo', 'tabTrazabilidad', 'tabApoyos'].includes(b.id) ? '' : 'none'; });
  };

  // al entrar: panel consolidado (o el acceso directo pedido por la URL)
  const tabOriginal = window.mostrarTab;
  let primera = true;
  window.mostrarTab = function (nombre) {
    if (primera) {
      primera = false;
      window.aplicarPermisosUI();
      const pedido = { '#comprar': 'tabComprar', '#facturas': 'tabFacturas', '#caja': 'tabCaja' }[location.hash];
      const destino = soloCampo ? 'tabCampo' : soloCompras ? (location.hash === '#caja' ? 'tabCaja' : 'tabComprar') : pedido || (navigator.onLine === false ? 'tabComprar' : 'tabPanel');
      return document.getElementById(destino).click();
    }
    tabOriginal(nombre);
  };
  // si la sesión se resolvió antes de cargar este archivo
  if (centroIdActual) window.mostrarTab('Control');
})();
