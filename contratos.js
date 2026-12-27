// Contratos de venta (precio fijo o bolsa + diferencial), avance de entrega y datos de embarque.
(function () {
  'use strict';

  const db = () => supabaseClient;
  const KG_QQ = 45.36;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 3) => Number(v || 0).toLocaleString('es-EC', { maximumFractionDigits: d });
  const usd = (v) => '$' + Number(v || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fecha = (v) => (v ? v.split('-').reverse().join('/') : '—');
  const toneladas = (qq) => (qq * KG_QQ) / 1000;
  const chip = (t, c) => `<span class="chip ${c}">${esc(t)}</span>`;
  const ESTADOS = { ABIERTO: ['Abierto', 'info'], CERRADO: ['Cerrado', 'ok'], ANULADO: ['Anulado', 'mal'] };
  // USD por tonelada; null mientras la bolsa no esté fijada
  const precio = (c) => (c.tipo_precio === 'FIJO' ? Number(c.precio_fijo) : c.precio_bolsa == null ? null : Number(c.precio_bolsa) + Number(c.diferencial));
  const precioTexto = (c) => (c.tipo_precio === 'FIJO' ? `${usd(c.precio_fijo)}/t fijo`
    : `${c.bolsa} ${c.mes_bolsa || ''} ${Number(c.diferencial) < 0 ? '−' : '+'} ${usd(Math.abs(c.diferencial))} · ${precio(c) == null ? 'sin fijar' : usd(precio(c)) + '/t'}`);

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
  async function enviar(boton, fn) {
    if (navigator.onLine === false) return aviso('Sin conexión: esta acción necesita Internet.', true);
    if (boton) boton.disabled = true;
    try { await fn(); } catch (e) { aviso(e.message, true); if (boton) boton.disabled = false; }
  }
  const leerEmbarques = () => pedir(db().from('exportaciones').select('contrato_id, estado, exportacion_lotes(cantidad)').neq('estado', 'ANULADO'));
  function avance(c, embarques) {
    const t = (lista) => toneladas(lista.reduce((a, e) => a + (e.exportacion_lotes || []).reduce((s, x) => s + Number(x.cantidad), 0), 0));
    const suyos = embarques.filter((e) => e.contrato_id === c.id);
    return { despachado: t(suyos.filter((e) => ['EN_TRANSITO', 'ENTREGADO'].includes(e.estado))), preparado: t(suyos.filter((e) => ['PREPARACION', 'EN_ADUANA'].includes(e.estado))) };
  }

  window.moduloContratos = async function moduloContratos(el) {
    const [contratos, clientes, embarques] = await Promise.all([
      pedir(db().from('contratos').select('*').order('creado_en', { ascending: false })),
      pedir(db().from('terceros_socios').select('id, razon_social').eq('es_cliente', true).order('razon_social')),
      leerEmbarques(),
    ]);
    const cliente = (id) => clientes.find((c) => c.id === id)?.razon_social || '—';
    const hoy = fechaLocalEcuador();
    const productos = Array.from(document.querySelectorAll('#gridProductos .prod-btn')).map((b) => b.dataset.prod);
    const bf = window.buscarFechas;
    const ver = contratos.filter((c) => (bf.por('contratos', 'entrega') === 'entrega' ? bf.dentro('contratos', c.entrega_desde, c.entrega_hasta) : bf.dentro('contratos', c.creado_en)));
    const abiertos = ver.filter((c) => c.estado === 'ABIERTO');
    const porEntregar = abiertos.reduce((a, c) => a + Math.max(0, Number(c.toneladas) - avance(c, embarques).despachado), 0);
    el.innerHTML = `<div class="mod-titulo"><h2>Contratos de venta</h2></div>
      <div class="kpis"><div class="kpi"><span>Contratos abiertos</span><b>${abiertos.length}</b></div><div class="kpi"><span>Por despachar</span><b>${num(porEntregar)} t</b><small>${num((porEntregar * 1000) / KG_QQ, 0)} qq</small></div></div>
      ${esAdmin() ? `<form class="caja campos" id="formContrato">
        <div><label>Número de contrato</label><input name="codigo" required></div>
        <div><label>Cliente</label><select name="cliente_id" required><option value="">Elija un cliente</option>${clientes.map((c) => `<option value="${esc(c.id)}">${esc(c.razon_social)}</option>`).join('')}</select></div>
        <div><label>Producto</label><input name="producto" list="cProductos" required><datalist id="cProductos">${productos.map((p) => `<option value="${esc(p)}">`).join('')}</datalist></div>
        <div><label>Toneladas métricas</label><input name="toneladas" type="number" min="0.001" step="0.001" required></div>
        <div><label>Tipo de precio</label><select name="tipo_precio"><option value="DIFERENCIAL">Bolsa + diferencial</option><option value="FIJO">Precio fijo</option></select></div>
        <div data-fijo class="hidden"><label>Precio fijo (USD/t)</label><input name="precio_fijo" type="number" min="0.01" step="0.01"></div>
        <div data-bolsa><label>Bolsa</label><select name="bolsa"><option>ICE Nueva York</option><option>ICE Londres</option></select></div>
        <div data-bolsa><label>Mes de referencia</label><input name="mes_bolsa" placeholder="Ej.: marzo 2027"></div>
        <div data-bolsa><label>Diferencial (USD/t, puede ser negativo)</label><input name="diferencial" type="number" step="0.01"></div>
        <div><label>Incoterm</label><select name="incoterm">${['FOB', 'CFR', 'CIF', 'FCA', 'DAP', 'Otro'].map((t) => `<option>${t}</option>`).join('')}</select></div>
        <div><label>Entrega desde</label><input name="entrega_desde" type="date"></div>
        <div><label>Entrega hasta</label><input name="entrega_hasta" type="date"></div>
        <div><button class="btn pri" type="submit">Crear contrato</button></div></form>` : ''}
      ${bf.html('contratos', 'Las cifras de arriba y la lista siguen la búsqueda.', [['entrega', 'Plazo de entrega'], ['creado', 'Fecha de registro']])}
      <div class="caja">${ver.length ? `<div class="tabla"><table><thead><tr><th>Contrato</th><th>Producto</th><th>Precio</th><th>Entrega</th><th>Avance</th><th>Estado</th><th></th></tr></thead><tbody>${ver.map((c) => {
        const a = avance(c, embarques);
        const atrasado = c.estado === 'ABIERTO' && c.entrega_hasta && c.entrega_hasta < hoy && a.despachado < Number(c.toneladas);
        return `<tr><td><b>${esc(c.codigo)}</b><br><span class="suave">${esc(cliente(c.cliente_id))}</span></td><td>${esc(c.producto)}<br><span class="suave">${num(c.toneladas)} t · ${esc(c.incoterm || '')}</span></td>
          <td>${esc(precioTexto(c))}</td><td>${fecha(c.entrega_desde)} – ${fecha(c.entrega_hasta)} ${atrasado ? chip('Atrasado', 'mal') : ''}</td>
          <td><progress value="${a.despachado}" max="${Number(c.toneladas)}" style="width:110px"></progress><br><span class="suave">${num(a.despachado)} t despachadas · ${num(a.preparado)} t en preparación</span></td>
          <td>${chip(...ESTADOS[c.estado])}</td><td>${esAdmin() && c.estado === 'ABIERTO' ? `${c.tipo_precio === 'DIFERENCIAL' ? `<button type="button" class="btn" data-fijar="${c.id}">Fijar precio</button> ` : ''}<button type="button" class="btn" data-cerrar="${c.id}">Cerrar</button> <button type="button" class="btn peligro" data-anular="${c.id}">Anular</button>` : ''}</td></tr>`;
      }).join('')}</tbody></table></div>` : `<p class="suave">${bf.activo('contratos') ? 'No hay contratos en esas fechas.' : 'Aún no hay contratos. Registre antes el cliente en "Proveedores y clientes".'}</p>`}</div>`;
    bf.conectar(el, 'contratos', () => moduloContratos(el));

    const f = el.querySelector('#formContrato');
    const recargar = () => moduloContratos(el);
    const ajustar = () => {
      const fijo = f.tipo_precio.value === 'FIJO';
      f.querySelector('[data-fijo]').classList.toggle('hidden', !fijo);
      f.querySelectorAll('[data-bolsa]').forEach((d) => d.classList.toggle('hidden', fijo));
      f.precio_fijo.required = fijo;
      f.diferencial.required = !fijo;
    };
    if (f) {
      f.tipo_precio.addEventListener('change', ajustar);
      ajustar();
      f.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const d = Object.fromEntries(new FormData(f));
        const fijo = d.tipo_precio === 'FIJO';
        enviar(ev.submitter, async () => {
          await pedir(db().from('contratos').insert([{
            codigo: d.codigo.trim(), cliente_id: d.cliente_id, producto: d.producto.trim(), toneladas: Number(d.toneladas), tipo_precio: d.tipo_precio,
            precio_fijo: fijo ? Number(d.precio_fijo) : null, bolsa: fijo ? null : d.bolsa, mes_bolsa: fijo ? null : d.mes_bolsa || null, diferencial: fijo ? null : Number(d.diferencial),
            incoterm: d.incoterm, entrega_desde: d.entrega_desde || null, entrega_hasta: d.entrega_hasta || null,
          }]));
          aviso('Contrato creado.');
          await recargar();
        });
      });
    }
    const cambiar = (b, id, cambio, mensaje) => enviar(b, async () => { await pedir(db().from('contratos').update(cambio).eq('id', id)); aviso(mensaje); await recargar(); });
    el.querySelectorAll('[data-fijar]').forEach((b) => b.addEventListener('click', () => {
      const c = contratos.find((x) => x.id === b.dataset.fijar);
      const v = prompt(`Precio de ${c.bolsa} fijado, en USD por tonelada${c.bolsa === 'ICE Londres' ? ' (Londres cotiza en libras: convierta a dólares)' : ''}:`, c.precio_bolsa ?? '');
      if (v === null) return;
      const n = Number(v.replace(',', '.'));
      if (!(n > 0)) return aviso('Escriba un precio mayor a cero, sin separador de miles.', true);
      cambiar(b, c.id, { precio_bolsa: n, fecha_fijacion: hoy }, `Precio fijado: ${usd(n + Number(c.diferencial))}/t.`);
    }));
    el.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', () => { if (confirm('¿Cerrar este contrato?')) cambiar(b, b.dataset.cerrar, { estado: 'CERRADO' }, 'Contrato cerrado.'); }));
    el.querySelectorAll('[data-anular]').forEach((b) => b.addEventListener('click', () => { if (confirm('¿Anular este contrato?')) cambiar(b, b.dataset.anular, { estado: 'ANULADO' }, 'Contrato anulado.'); }));
  };

  function listaEmpaque(e, filas, cliente, contrato) {
    const w = window.open('', '_blank');
    if (!w) return aviso('Permita las ventanas emergentes para imprimir la lista.', true);
    const qq = filas.reduce((a, x) => a + x.qq, 0);
    const dato = (t, v) => `<tr><th>${t}</th><td>${esc(v || '—')}</td></tr>`;
    w.document.write(`<!doctype html><meta charset="utf-8"><title>Lista de empaque ${esc(e.codigo)}</title>
      <style>body{font:13px sans-serif;margin:24px}table{border-collapse:collapse;width:100%;margin-bottom:16px}th,td{border:1px solid #999;padding:5px 8px;text-align:left}</style>
      <h2>${esc(typeof nombreTicket === 'string' ? nombreTicket : '')}</h2><h3>LISTA DE EMPAQUE / PACKING LIST · ${esc(e.codigo)}</h3>
      <table>${dato('Cliente', cliente)}${dato('Contrato', contrato)}${dato('Destino', e.destino)}${dato('Puerto de salida', e.puerto)}${dato('Naviera', e.naviera)}${dato('Booking', e.booking)}${dato('Contenedor', e.contenedor)}${dato('Sello', e.sello)}${dato('Sacos', e.sacos)}</table>
      <table><tr><th>Lote</th><th>Producto</th><th>Quintales</th><th>Peso neto (kg)</th></tr>${filas.map((x) => `<tr><td>${esc(x.codigo)}</td><td>${esc(x.producto)}</td><td>${num(x.qq, 4)}</td><td>${num(x.qq * KG_QQ, 2)}</td></tr>`).join('')}
      <tr><th colspan="2">Total</th><th>${num(qq, 4)}</th><th>${num(qq * KG_QQ, 2)}</th></tr></table>`);
    w.document.close();
    w.print();
  }

  // Bloque adicional del expediente de un embarque
  window.extraExpediente = async function extraExpediente(z, e, lotes, { editable, recargar, docs }) {
    const ids = e.exportacion_lotes.map((x) => x.lote_id);
    const [contratos, embarques, clientes, labores] = await Promise.all([
      pedir(db().from('contratos').select('*').order('codigo')),
      leerEmbarques(),
      pedir(db().from('terceros_socios').select('id, razon_social').eq('es_cliente', true)),
      ids.length ? pedir(db().from('labores_lote').select('lote_id, tipo, fecha, dias_carencia').in('lote_id', ids)) : [],
    ]);
    const enEspera = window.lotesEnCarencia(labores);
    const contrato = contratos.find((c) => c.id === e.contrato_id);
    const cliente = clientes.find((c) => c.id === e.cliente_id)?.razon_social;
    const filas = e.exportacion_lotes.map((x) => ({ codigo: lotes[x.lote_id]?.codigo || '—', producto: lotes[x.lote_id]?.producto || '—', qq: Number(x.cantidad) }));
    const t = toneladas(filas.reduce((a, x) => a + x.qq, 0));
    const p = contrato ? precio(contrato) : null;
    const otroProducto = contrato ? filas.filter((x) => x.producto.toLowerCase() !== contrato.producto.toLowerCase()) : [];
    const elegibles = contratos.filter((c) => c.id === e.contrato_id || (c.estado === 'ABIERTO' && (!e.cliente_id || c.cliente_id === e.cliente_id)));
    const dis = editable ? '' : 'disabled';
    let resumen = '';
    if (contrato) {
      const a = avance(contrato, embarques);
      resumen = `<p class="suave">${esc(precioTexto(contrato))} · ${num(a.despachado)} de ${num(contrato.toneladas)} t despachadas. Este embarque: ${num(t)} t${p == null ? '' : `, valor según contrato ${usd(t * p)}`}.</p>
        ${otroProducto.length ? `<p>${chip(`${otroProducto.length} lote(s) no son ${contrato.producto}`, 'aviso')}</p>` : ''}
        ${editable && p != null && t > 0 && Math.abs(t * p - Number(e.ingreso_usd)) > 0.005 ? `<button type="button" class="btn" data-valor>Usar ${usd(t * p)} como valor de venta</button>` : ''}`;
    }
    z.innerHTML = `<form class="campos" style="margin-top:14px">
        <div><label>Contrato</label><select name="contrato_id" ${dis}><option value="">Sin contrato</option>${elegibles.map((c) => `<option value="${c.id}" ${c.id === e.contrato_id ? 'selected' : ''}>${esc(c.codigo)} · ${esc(c.producto)} · ${num(c.toneladas)} t</option>`).join('')}</select></div>
        <div><label>Booking</label><input name="booking" value="${esc(e.booking)}" ${dis}></div>
        <div><label>Puerto de salida</label><input name="puerto" list="cPuertos" value="${esc(e.puerto)}" ${dis}><datalist id="cPuertos"><option value="Guayaquil"><option value="Posorja"><option value="Manta"><option value="Puerto Bolívar"></datalist></div>
        <div><label>Sello del contenedor</label><input name="sello" value="${esc(e.sello)}" ${dis}></div>
        <div><label>Número de sacos</label><input name="sacos" type="number" min="0" step="1" value="${esc(e.sacos)}" ${dis}></div>
        ${Object.entries(docs).map(([k, t2]) => `<div><label>N.º ${esc(t2)}</label><input data-numero="${k}" value="${esc(e.documentos_datos?.[k])}" ${dis}></div>`).join('')}
        ${editable ? '<div><button class="btn" type="submit">Guardar contrato y documentos</button></div>' : ''}</form>
      ${resumen}
      ${enEspera.map((x) => `<p>${chip(`Lote ${lotes[x.lote_id]?.codigo || ''} en espera por fumigación hasta ${fecha(x.hasta)}`, 'aviso')}</p>`).join('')}
      <div class="filtros" style="margin-top:8px"><button type="button" class="btn" data-empaque ${filas.length ? '' : 'disabled'}>Imprimir lista de empaque</button></div>`;
    const actualizar = (boton, cambio, mensaje) => enviar(boton, async () => { await pedir(db().from('exportaciones').update(cambio).eq('id', e.id)); aviso(mensaje); await recargar(); });
    z.querySelector('form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(ev.target));
      const elegido = contratos.find((c) => c.id === d.contrato_id);
      const numeros = Object.fromEntries(Array.from(z.querySelectorAll('[data-numero]')).filter((i) => i.value.trim()).map((i) => [i.dataset.numero, i.value.trim()]));
      actualizar(ev.submitter, {
        contrato_id: d.contrato_id || null, booking: d.booking || null, puerto: d.puerto || null, sello: d.sello || null,
        sacos: d.sacos ? Number(d.sacos) : null, documentos_datos: numeros, ...(elegido && !e.cliente_id ? { cliente_id: elegido.cliente_id } : {}),
      }, 'Datos guardados.');
    });
    z.querySelector('[data-valor]')?.addEventListener('click', (ev) => actualizar(ev.currentTarget, { ingreso_usd: Math.round(t * p * 100) / 100 }, 'Valor de venta actualizado.'));
    z.querySelector('[data-empaque]').addEventListener('click', () => listaEmpaque(e, filas, cliente, contrato?.codigo));
  };
})();
