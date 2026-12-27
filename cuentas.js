// Cuentas por pagar (compras), cuentas por cobrar (embarques), labores por lote y apoyo a productores.
(function () {
  'use strict';

  const db = () => supabaseClient;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 4) => Number(v || 0).toLocaleString('es-EC', { maximumFractionDigits: d });
  const usd = (v) => '$' + Number(v || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fecha = (v) => (v ? new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'short' }).format(new Date(String(v).length === 10 ? v + 'T12:00:00-05:00' : v)) : '—');
  const chip = (t, c) => `<span class="chip ${c}">${esc(t)}</span>`;
  const tabla = (cab, filas, vacio) => (filas.length ? `<div class="tabla"><table><thead><tr>${cab.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${filas.join('')}</tbody></table></div>` : `<p class="suave">${esc(vacio)}</p>`);
  const hoy = () => fechaLocalEcuador();

  async function pedir(consulta) {
    const { data, error } = await consulta;
    if (error) throw new Error(error.message);
    return data;
  }
  function aviso(texto, mal) {
    const a = document.getElementById('modAviso');
    a.textContent = texto;
    a.className = mal ? 'mal' : '';
    setTimeout(() => { if (a.textContent === texto) a.textContent = ''; }, 7000);
  }
  // La misma operación reintentada usa la misma solicitud, para no pagar dos veces
  const solicitudes = new Map();
  const solicitud = (clave) => { if (!solicitudes.has(clave)) solicitudes.set(clave, crypto.randomUUID()); return solicitudes.get(clave); };
  async function enviar(boton, fn) {
    if (navigator.onLine === false) return aviso('Sin conexión: esta acción necesita Internet.', true);
    if (boton) boton.disabled = true;
    try { await fn(); } catch (e) { aviso(e.message, true); if (boton) boton.disabled = false; }
  }
  const alEnviar = (form, fn) => form?.addEventListener('submit', (ev) => { ev.preventDefault(); enviar(ev.submitter, () => fn(Object.fromEntries(new FormData(form)))); });

  // ---------- Cuentas por pagar y cobrar ----------
  window.moduloCuentas = async function moduloCuentas(el) {
    const verCobros = rolUsuario !== 'operador';
    const [pagar, embarques, cobros, clientes] = await Promise.all([
      pedir(db().rpc('cuentas_por_pagar')),
      verCobros ? pedir(db().from('exportaciones').select('id, codigo, cliente_id, ingreso_usd, estado, forma_cobro, cobro_vence').neq('estado', 'ANULADO').order('creado_en')) : [],
      verCobros ? pedir(db().from('cobros_exportacion').select('*').order('creado_en', { ascending: false })) : [],
      verCobros ? pedir(db().from('terceros_socios').select('id, razon_social').eq('es_cliente', true)) : [],
    ]);
    const cobrado = (id) => cobros.filter((c) => c.exportacion_id === id && !c.anulado).reduce((a, c) => a + Number(c.monto), 0);
    const porCobrar = embarques.map((e) => ({ ...e, saldo: Math.round((Number(e.ingreso_usd) - cobrado(e.id)) * 100) / 100 })).filter((e) => e.saldo > 0);
    const cliente = (id) => clientes.find((c) => c.id === id)?.razon_social || '—';
    const paga = rolUsuario !== 'consulta';
    el.innerHTML = `<div class="mod-titulo"><h2>Cuentas por pagar y cobrar</h2></div>
      <div class="kpis"><div class="kpi"><span>Por pagar a agricultores</span><b>${usd(pagar.reduce((a, p) => a + Number(p.saldo), 0))}</b><small>${pagar.length} compra(s)</small></div>
        ${verCobros ? `<div class="kpi"><span>Por cobrar a clientes</span><b>${usd(porCobrar.reduce((a, e) => a + e.saldo, 0))}</b><small>${porCobrar.filter((e) => e.cobro_vence && e.cobro_vence < hoy()).length} vencido(s)</small></div>` : ''}</div>
      <div id="zPago"></div>
      <div class="caja"><h3>Por pagar</h3>${tabla(['Compra', 'Agricultor', 'Neto', 'Anticipo', 'Pagado', 'Saldo', ''], pagar.map((p) => `<tr><td><b>${esc(p.numero)}</b><br><span class="suave">${fecha(p.fecha)} · ${esc(p.sucursal)}</span></td><td>${esc(p.productor)}</td><td>${usd(p.neto)}</td><td>${usd(p.anticipo)}</td><td>${usd(p.pagado)}</td><td><b>${usd(p.saldo)}</b></td><td>${paga ? `<button type="button" class="btn" data-pagar="${p.documento_id}">Pagar</button>` : ''}</td></tr>`), 'No hay compras pendientes de pago.')}</div>
      ${verCobros ? `<div id="zCobro"></div>
      <div class="caja"><h3>Por cobrar</h3>${tabla(['Embarque', 'Cliente', 'Venta', 'Saldo', 'Vence', ''], porCobrar.map((e) => `<tr><td><b>${esc(e.codigo)}</b><br><span class="suave">${esc(e.forma_cobro || '')}</span></td><td>${esc(cliente(e.cliente_id))}</td><td>${usd(e.ingreso_usd)}</td><td><b>${usd(e.saldo)}</b></td><td>${fecha(e.cobro_vence)} ${e.cobro_vence && e.cobro_vence < hoy() ? chip('Vencido', 'mal') : ''}</td><td>${esAdmin() ? `<button type="button" class="btn" data-cobrar="${e.id}">Cobrar</button>` : ''}</td></tr>`), 'No hay ventas pendientes de cobro.')}</div>
      <div class="caja"><h3>Cobros registrados</h3>${tabla(['Fecha', 'Embarque', 'Monto', 'Comisión', 'Referencia', ''], cobros.map((c) => `<tr><td>${fecha(c.creado_en)}</td><td>${esc(embarques.find((e) => e.id === c.exportacion_id)?.codigo || '—')}</td><td>${usd(c.monto)}</td><td>${usd(c.comision)}</td><td>${esc(c.referencia)}</td><td>${c.anulado ? chip('Anulado', 'mal') : esAdmin() ? `<button type="button" class="btn peligro" data-anular="${c.id}">Anular</button>` : ''}</td></tr>`), 'Aún no hay cobros.')}</div>` : ''}`;
    const recargar = () => moduloCuentas(el);

    el.querySelectorAll('[data-pagar]').forEach((b) => b.addEventListener('click', () => {
      const p = pagar.find((x) => x.documento_id === b.dataset.pagar);
      const z = el.querySelector('#zPago');
      z.innerHTML = `<form class="caja campos"><h3 style="grid-column:1/-1">Pagar ${esc(p.numero)} · ${esc(p.productor)}</h3>
        <div><label>Monto (saldo ${usd(p.saldo)})</label><input name="monto" type="number" step="0.01" min="0.01" max="${Number(p.saldo)}" value="${Number(p.saldo).toFixed(2)}" required></div>
        <div><label>Forma</label><select name="forma"><option value="TRANSFERENCIA">Transferencia</option><option value="EFECTIVO">Efectivo de la caja</option></select></div>
        <div><label>Voucher / referencia</label><input name="ref"></div><div><button class="btn pri" type="submit">Registrar pago</button></div></form>`;
      alEnviar(z.querySelector('form'), async (d) => {
        if (d.forma === 'TRANSFERENCIA' && !d.ref.trim()) throw new Error('Escriba el número de voucher.');
        const clave = JSON.stringify([p.documento_id, d, p.saldo]);
        const r = await pedir(db().rpc('pagar_compra', { p_doc: p.documento_id, p_monto: Number(d.monto), p_forma: d.forma, p_referencia: d.ref, p_solicitud: solicitud(clave) }));
        solicitudes.delete(clave);
        aviso(r.repetida ? 'Ese pago ya estaba registrado.' : `Pago registrado. Saldo: ${usd(r.saldo)}.`);
        await recargar();
      });
      z.scrollIntoView({ block: 'start' });
    }));
    el.querySelectorAll('[data-cobrar]').forEach((b) => b.addEventListener('click', () => {
      const e = porCobrar.find((x) => x.id === b.dataset.cobrar);
      const z = el.querySelector('#zCobro');
      z.innerHTML = `<div class="caja" style="margin-bottom:12px"><h3>Embarque ${esc(e.codigo)} · saldo ${usd(e.saldo)}</h3>
        <form class="campos" data-cond><div><label>Forma de cobro</label><select name="forma">${['Transferencia anticipada', 'Carta de crédito', 'Cobranza documentaria', 'Crédito directo'].map((t) => `<option ${t === e.forma_cobro ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
          <div><label>Fecha límite de cobro</label><input name="vence" type="date" value="${esc(e.cobro_vence)}"></div><div><button class="btn" type="submit">Guardar condición</button></div></form>
        <form class="campos" data-abono style="margin-top:10px"><div><label>Monto recibido</label><input name="monto" type="number" step="0.01" min="0.01" max="${e.saldo}" value="${e.saldo.toFixed(2)}" required></div>
          <div><label>Comisión bancaria</label><input name="comision" type="number" step="0.01" min="0" value="0"></div><div><label>Referencia (SWIFT, carta de crédito)</label><input name="ref" required></div>
          <div><button class="btn pri" type="submit">Registrar cobro en el banco</button></div></form></div>`;
      alEnviar(z.querySelector('[data-cond]'), async (d) => {
        await pedir(db().from('exportaciones').update({ forma_cobro: d.forma, cobro_vence: d.vence || null }).eq('id', e.id));
        aviso('Condición guardada.');
        await recargar();
      });
      alEnviar(z.querySelector('[data-abono]'), async (d) => {
        const clave = JSON.stringify([e.id, d, e.saldo]);
        const r = await pedir(db().rpc('registrar_cobro', { p_exportacion: e.id, p_monto: Number(d.monto), p_comision: Number(d.comision || 0), p_referencia: d.ref, p_solicitud: solicitud(clave) }));
        solicitudes.delete(clave);
        aviso(r.repetida ? 'Ese cobro ya estaba registrado.' : `Cobro registrado. Saldo: ${usd(r.saldo)}.`);
        await recargar();
      });
      z.scrollIntoView({ block: 'start' });
    }));
    el.querySelectorAll('[data-anular]').forEach((b) => b.addEventListener('click', () => {
      const motivo = prompt('Motivo de la anulación:');
      if (!motivo?.trim()) return;
      enviar(b, async () => { await pedir(db().rpc('anular_cobro', { p_cobro: b.dataset.anular, p_motivo: motivo.trim() })); aviso('Cobro anulado.'); await recargar(); });
    }));
  };

  // ---------- Labores de un lote ----------
  const LABORES = { SECADO: 'Secado', LIMPIEZA: 'Limpieza', CLASIFICACION: 'Clasificación', MERMA: 'Merma (pérdida de peso)', ENSACADO: 'Ensacado', FUMIGACION: 'Fumigación' };
  const CAMBIAN = ['SECADO', 'LIMPIEZA', 'CLASIFICACION', 'MERMA'];
  const finCarencia = (l) => { const d = new Date(new Date(l.fecha).getTime() + Number(l.dias_carencia || 0) * 86400000); return fechaLocalEcuador(d); };
  window.lotesEnCarencia = (labores) => labores.filter((l) => l.tipo === 'FUMIGACION' && l.dias_carencia > 0 && finCarencia(l) > hoy()).map((l) => ({ lote_id: l.lote_id, hasta: finCarencia(l) }));

  window.extraLote = async function extraLote(z, lote, recargar) {
    const [labores, productos] = await Promise.all([
      pedir(db().from('labores_lote').select('*').eq('lote_id', lote.id).order('fecha', { ascending: false })),
      pedir(db().from('app_productos').select('nombre_app, producto_id')),
    ]);
    const carencia = window.lotesEnCarencia(labores)[0];
    const editable = rolUsuario !== 'consulta' && lote.estado !== 'ANULADO';
    z.innerHTML = `<h3 style="margin-top:14px">Secado, ensacado y fumigación</h3>
      ${carencia ? `<p>${chip(`En espera por fumigación hasta ${fecha(carencia.hasta)}`, 'aviso')}</p>` : ''}
      ${labores.map((l) => `<div class="fila"><span>${fecha(l.fecha)} · <b>${LABORES[l.tipo]}</b> ${l.qq_despues != null ? `${num(l.qq_antes)} → ${num(l.qq_despues)} qq (merma ${num(((l.qq_antes - l.qq_despues) / l.qq_antes) * 100, 1)}%)` : ''} ${l.sacos ? `${l.sacos} sacos ${esc(l.tipo_saco)}` : ''} ${esc(l.insumo)} ${esc(l.dosis)} ${esc(l.responsable)} ${esc(l.notas)}</span></div>`).join('') || '<p class="suave">Sin labores registradas.</p>'}
      ${editable ? `<form class="campos" style="margin-top:10px">
        <div><label>Labor</label><select name="tipo">${Object.entries(LABORES).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></div>
        <div data-para="cambio"><label>Peso final (qq; hoy ${num(lote.cantidad)})</label><input name="qq_despues" type="number" step="0.0001" min="0.0001" max="${Number(lote.cantidad)}"></div>
        <div data-para="cambio"><label>Queda como</label><select name="producto_despues"><option value="">El mismo (${esc(lote.producto)})</option>${productos.map((p) => `<option value="${p.producto_id}">${esc(p.nombre_app)}</option>`).join('')}</select></div>
        <div data-para="cambio"><label>Humedad final %</label><input name="humedad_pct" type="number" step="0.01" min="0" max="100"></div>
        <div data-para="ENSACADO"><label>Sacos</label><input name="sacos" type="number" min="1" step="1"></div>
        <div data-para="ENSACADO"><label>Tipo de saco</label><select name="tipo_saco"><option>Yute</option><option>Big bag</option><option>Polipropileno</option></select></div>
        <div data-para="FUMIGACION"><label>Producto usado</label><input name="insumo"></div>
        <div data-para="FUMIGACION"><label>Dosis</label><input name="dosis"></div>
        <div data-para="FUMIGACION"><label>Días de espera (según la etiqueta)</label><input name="dias_carencia" type="number" min="0" step="1"></div>
        <div><label>Responsable</label><input name="responsable"></div><div><label>Notas</label><input name="notas"></div>
        <div><button class="btn pri" type="submit">Registrar labor</button></div></form>` : ''}`;
    const form = z.querySelector('form');
    if (!form) return;
    const ajustar = () => {
      const t = form.tipo.value;
      form.querySelectorAll('[data-para]').forEach((d) => d.classList.toggle('hidden', d.dataset.para !== (CAMBIAN.includes(t) ? 'cambio' : t)));
    };
    form.tipo.addEventListener('change', ajustar);
    ajustar();
    alEnviar(form, async (d) => {
      if (CAMBIAN.includes(d.tipo)) {
        if (!d.qq_despues) throw new Error('Escriba el peso final.');
        if (!confirm(`El lote pasará de ${num(lote.cantidad)} a ${num(d.qq_despues)} qq y el inventario se ajustará. No se puede deshacer. ¿Continuar?`)) { form.querySelector('[type=submit]').disabled = false; return; }
      }
      await pedir(db().rpc('registrar_labor', { p_lote: lote.id, p: d }));
      aviso('Labor registrada.');
      await recargar();
    });
  };

  // ---------- Apoyo a productores ----------
  const APOYOS = { CAPACITACION: 'Capacitación', VISITA_TECNICA: 'Visita técnica', INSUMO: 'Insumos entregados', PRIMA: 'Prima por certificación', BIENESTAR: 'Bienestar social', OTRO: 'Otro' };
  window.moduloApoyos = async function moduloApoyos(el) {
    const [agricultores, apoyos] = await Promise.all([
      pedir(db().from('agricultores').select('id, nombre, codigo_finca').eq('centro_id', centroIdActual).order('nombre')),
      pedir(db().from('apoyos_productor').select('*').order('fecha', { ascending: false }).limit(500)),
    ]);
    const de = (id) => agricultores.find((a) => a.id === id);
    el.innerHTML = `<div class="mod-titulo"><h2>Apoyo a productores</h2><button type="button" class="btn" data-csv>Exportar CSV</button></div>
      <div class="kpis"><div class="kpi"><span>Apoyos registrados</span><b>${apoyos.length}</b><small>${new Set(apoyos.map((a) => a.tercero_id)).size} agricultor(es)</small></div><div class="kpi"><span>Valor entregado</span><b>${usd(apoyos.reduce((s, a) => s + Number(a.valor || 0), 0))}</b></div></div>
      ${rolUsuario !== 'consulta' ? `<form class="caja campos"><div><label>Agricultor</label><select name="tercero_id" required><option value="">Elija un agricultor</option>${agricultores.map((a) => `<option value="${a.id}">${esc(a.nombre)} · ${esc(a.codigo_finca)}</option>`).join('')}</select></div>
        <div><label>Tipo</label><select name="tipo">${Object.entries(APOYOS).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></div>
        <div><label>Detalle</label><input name="descripcion" required></div><div><label>Valor (USD, opcional)</label><input name="valor" type="number" min="0" step="0.01"></div>
        <div><label>Fecha</label><input name="fecha" type="date" value="${hoy()}" required></div><div><button class="btn pri" type="submit">Registrar</button></div></form>
        <p class="suave">Este registro no mueve dinero de la caja. Si paga algo, anótelo también como gasto.</p>` : ''}
      <div class="caja">${tabla(['Fecha', 'Agricultor', 'Tipo', 'Detalle', 'Valor', ''], apoyos.map((a) => `<tr><td>${fecha(a.fecha)}</td><td>${esc(de(a.tercero_id)?.nombre || '—')}</td><td>${APOYOS[a.tipo]}</td><td>${esc(a.descripcion)}</td><td>${a.valor == null ? '—' : usd(a.valor)}</td><td>${esAdmin() ? `<button type="button" class="btn peligro" data-borrar="${a.id}">Borrar</button>` : ''}</td></tr>`), 'Aún no hay apoyos registrados.')}</div>`;
    const recargar = () => moduloApoyos(el);
    alEnviar(el.querySelector('form'), async (d) => {
      await pedir(db().from('apoyos_productor').insert([{ ...d, valor: d.valor === '' ? null : Number(d.valor) }]));
      aviso('Apoyo registrado.');
      await recargar();
    });
    el.querySelectorAll('[data-borrar]').forEach((b) => b.addEventListener('click', () => { if (confirm('¿Borrar este registro?')) enviar(b, async () => { await pedir(db().from('apoyos_productor').delete().eq('id', b.dataset.borrar)); await recargar(); }); }));
    el.querySelector('[data-csv]').addEventListener('click', () => {
      if (!apoyos.length) return aviso('No hay datos para exportar.', true);
      const celda = (v) => { let t = String(v ?? ''); if (/^[=+\-@]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
      descargarCSV(`apoyos_${hoy()}.csv`, ['fecha,agricultor,codigo_finca,tipo,detalle,valor', ...apoyos.map((a) => [a.fecha, de(a.tercero_id)?.nombre, de(a.tercero_id)?.codigo_finca, APOYOS[a.tipo], a.descripcion, a.valor].map(celda).join(','))].join('\n'));
    });
  };
})();
