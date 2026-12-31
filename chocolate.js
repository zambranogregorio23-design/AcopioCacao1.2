// Producción de chocolate: cada lote guarda el grano usado, la merma, la receta, el % de cacao y las fincas de origen.
(function () {
  'use strict';

  const db = () => supabaseClient;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 2) => Number(v || 0).toLocaleString('es-EC', { maximumFractionDigits: d });
  const dia = (v) => String(v || '').slice(0, 10).split('-').reverse().join('/');
  const chip = (t, c) => `<span class="chip ${c}">${esc(t)}</span>`;

  async function pedir(consulta) {
    const { data, error } = await consulta;
    if (error) throw new Error(error.message);
    return data;
  }
  function aviso(texto, mal) {
    const a = document.getElementById('modAviso');
    a.textContent = texto;
    a.className = mal ? 'mal' : '';
    setTimeout(() => { if (a.textContent === texto) a.textContent = ''; }, 8000);
  }
  async function hacer(boton, fn) {
    if (navigator.onLine === false) return aviso('Sin conexión: esta acción necesita Internet.', true);
    if (boton) boton.disabled = true;
    try { await fn(); } catch (e) { aviso(e.message, true); } finally { if (boton) boton.disabled = false; }
  }
  const fincasDe = (p) => [...new Map(p.insumos.filter((i) => i.finca).map((i) => [i.finca.codigo, { ...i.finca, codigo_finca: i.finca.codigo }])).values()];
  const filas = (p) => p.insumos.map((i) => ({
    lote_chocolate: p.codigo, fecha: p.fecha, producto: p.producto, porcentaje_cacao: Number(p.cacao_pct), receta: p.receta,
    kg_grano_total: Number(p.kg_grano), kg_merma: Number(p.kg_merma), kg_chocolate: Number(p.kg_producido), unidades: p.unidades,
    lote_grano: i.lote, kg_grano: i.kg, finca: i.finca?.codigo, agricultor: i.finca?.nombre, finca_conforme_eudr: i.conforme ? 'Sí' : 'No',
  }));

  const usd = (v) => '$' + Number(v || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // costo completo del lote y lo que queda en bodega después de las ventas
  function cuentasDe(p, ventas) {
    const grano = p.insumos.reduce((a, i) => a + Number(i.costo || 0), 0);
    const otros = Number(p.costo_azucar || 0) + Number(p.costo_empaque || 0) + Number(p.costo_mano_obra || 0);
    const propias = ventas.filter((v) => v.produccion_id === p.id);
    const vivas = propias.filter((v) => !v.anulada);
    const kg = Math.max(0, Number(p.kg_producido) - vivas.reduce((a, v) => a + Number(v.kg), 0));
    const porUnidad = p.unidades ? Number(p.kg_producido) / p.unidades : 0;
    return { grano, otros, total: grano + otros, propias, kg, unidades: porUnidad ? Math.floor(kg / porUnidad + 0.001) : null,
      costoKg: (grano + otros) / Number(p.kg_producido), costoUnidad: p.unidades ? (grano + otros) / p.unidades : null,
      vendido: vivas.reduce((a, v) => a + Number(v.total), 0), ganancia: vivas.reduce((a, v) => a + Number(v.total) - Number(v.costo), 0) };
  }

  window.moduloChocolate = async function moduloChocolate(el) {
    const [ventas, clientes, cuentas] = await Promise.all([
      pedir(db().from('ventas_chocolate').select('*').order('creado_en', { ascending: false }).limit(1000)),
      pedir(db().from('terceros_socios').select('id, razon_social').eq('es_cliente', true).order('razon_social')),
      window.cuentasDePago(),
    ]);
    const cliente = (id) => clientes.find((c) => c.id === id)?.razon_social || 'Consumidor final';
    const [lista, lotes] = await Promise.all([
      pedir(db().from('produccion_chocolate').select('*').order('fecha', { ascending: false }).order('creado_en', { ascending: false }).limit(200)),
      pedir(db().from('v_lotes').select('*').neq('estado', 'ANULADO').order('creado_en')),
    ]);
    const grano = lotes.filter((l) => Number(l.disponible) > 0 && l.estado !== 'OBSERVADO' && /cacao/i.test(l.producto));
    el.innerHTML = `<div class="mod-titulo"><h2>Chocolate</h2></div>
      <form class="caja" id="fChoc"><h3>Nuevo lote de chocolate</h3>
        <div class="campos">
          <div><label>Código del lote</label><input name="codigo" required placeholder="CH-2027-001"></div>
          <div><label>Fecha</label><input name="fecha" type="date" required value="${fechaLocalEcuador()}" max="${fechaLocalEcuador()}"></div>
          <div><label>Producto</label><input name="producto" required placeholder="Chocolate 70 %"></div>
          <div><label>% de cacao</label><input name="cacao_pct" type="number" min="1" max="100" step="0.1" required></div>
          <div><label>Chocolate producido (kg)</label><input name="kg_producido" type="number" min="0.01" step="0.01" required></div>
          <div><label>Merma: cascarilla y pérdidas (kg)</label><input name="kg_merma" type="number" min="0" step="0.01"></div>
          <div><label>Unidades (opcional)</label><input name="unidades" type="number" min="0" step="1"></div>
        </div>
        <h3 style="margin-top:10px">Otros costos del lote</h3>
        <div class="campos">
          <div><label>Azúcar y otros ingredientes (USD)</label><input name="costo_azucar" type="number" min="0" step="0.01"></div>
          <div><label>Empaque (USD)</label><input name="costo_empaque" type="number" min="0" step="0.01"></div>
          <div><label>Mano de obra (USD)</label><input name="costo_mano_obra" type="number" min="0" step="0.01"></div>
          <div><label>¿De dónde sale ese dinero?</label><select name="cuenta_id">${cuentas.opciones}</select></div>
        </div>
        <p class="suave">El costo del cacao se calcula solo. No anote estos costos además como gasto, ni la mano de obra que ya paga en sueldos.</p>
        <label>Receta</label><textarea name="receta" rows="3" style="width:100%" placeholder="Licor de cacao, manteca, azúcar… con sus porcentajes"></textarea>
        <h3 style="margin-top:10px">Grano usado</h3>
        <div data-grano></div>
        <button type="button" class="btn" data-mas>+ Otro lote de grano</button>
        <div style="margin-top:10px"><button class="btn pri" type="submit">Registrar lote de chocolate</button></div>
        ${grano.length ? '' : '<p class="suave">No hay lotes de cacao disponibles.</p>'}
      </form>
      <div class="caja"><h3>Lotes producidos</h3>${lista.map((p) => {
        const c = cuentasDe(p, ventas);
        return `<div style="border-top:1px solid #e4e7ec;padding:10px 0">
        <p><b>${esc(p.codigo)}</b> · ${esc(p.producto)} · ${num(p.cacao_pct, 1)} % cacao · ${dia(p.fecha)} ${p.anulado ? chip('Anulado', 'mal') : p.insumos.every((i) => i.conforme) ? chip('Grano conforme EUDR', 'ok') : chip('Grano no conforme EUDR', 'aviso')}</p>
        <p class="suave">Grano ${num(p.kg_grano)} kg · merma ${num(p.kg_merma)} kg · chocolate ${num(p.kg_producido)} kg${p.unidades ? ' · ' + num(p.unidades, 0) + ' unidades' : ''}</p>
        <p class="suave">Costo: cacao ${usd(c.grano)} + otros ${usd(c.otros)} = <b>${usd(c.total)}</b> · ${usd(c.costoKg)} por kg${c.costoUnidad ? ' · ' + usd(c.costoUnidad) + ' por unidad' : ''}</p>
        ${p.anulado ? '' : `<p><b>En bodega: ${num(c.kg, 3)} kg${c.unidades != null ? ' (' + num(c.unidades, 0) + ' unidades)' : ''}</b>${c.vendido ? ` · vendido ${usd(c.vendido)} · ganancia <b style="color:${c.ganancia < 0 ? '#b91c1c' : '#15803d'}">${usd(c.ganancia)}</b>` : ''}</p>`}
        <p class="suave">Origen: ${p.insumos.map((i) => `${esc(i.lote)} (${num(i.kg)} kg${i.finca ? ', finca ' + esc(i.finca.codigo) + ' ' + esc(i.finca.nombre) : ', sin agricultor'})`).join('; ')}</p>
        ${p.receta ? `<p class="suave">Receta: ${esc(p.receta)}</p>` : ''}
        ${!p.anulado && c.kg > 0.001 ? `<details><summary style="cursor:pointer;font-weight:700">Vender</summary>
          <form class="campos" data-venta="${p.id}">
            <div><label>Vender por</label><select name="unidad">${p.unidades ? '<option value="unidades">Unidades</option>' : ''}<option value="kg">Kilos</option></select></div>
            <div><label>Cantidad</label><input name="cantidad" type="number" min="0.001" step="0.001" required></div>
            <div><label>Precio por unidad o kilo (USD)</label><input name="precio" type="number" min="0.0001" step="0.0001" required></div>
            <div><label>Cliente</label><select name="cliente_id"><option value="">Consumidor final</option>${clientes.map((x) => `<option value="${esc(x.id)}">${esc(x.razon_social)}</option>`).join('')}</select></div>
            <div><label>¿Dónde entra el dinero?</label><select name="cuenta_id" required><option value="">Elija caja o banco</option>${cuentas.lista.map((x) => `<option value="${esc(x.id)}">${esc(x.nombre)}</option>`).join('')}</select></div>
            <div><button class="btn pri" type="submit">Registrar venta</button></div></form></details>` : ''}
        ${c.propias.map((v) => `<div class="fila"><span>${dia(v.fecha)} · ${esc(cliente(v.cliente_id))} · ${num(v.cantidad, 3)} ${v.unidad === 'kg' ? 'kg' : 'unidades'} a ${usd(v.precio)}${v.anulada ? ' ' + chip('Anulada', 'mal') : ''}</span><b>${usd(v.total)}</b>${v.anulada ? '' : `<button type="button" class="btn" data-anular-venta="${v.id}">Anular venta</button>`}</div>`).join('')}
        <div class="filtros"><button type="button" class="btn" data-hoja="${p.id}">Excel</button><button type="button" class="btn" data-geo="${p.id}">GeoJSON de las fincas</button>
          ${p.anulado ? '' : `<button type="button" class="btn peligro" data-anular="${p.id}">Anular lote</button>`}</div></div>`;
      }).join('') || '<p class="suave">Todavía no hay lotes de chocolate.</p>'}</div>`;

    const zona = el.querySelector('[data-grano]');
    const fila = () => {
      const d = document.createElement('div');
      d.className = 'campos';
      d.innerHTML = `<div><label>Lote de cacao</label><select data-lote required><option value="">Elige…</option>${grano.map((l) => `<option value="${esc(l.id)}">${esc(l.codigo)} · ${esc(l.productor || 'sin agricultor')} · ${num(l.disponible)} qq</option>`).join('')}</select></div>
        <div><label>Cantidad (qq)</label><input data-qq type="number" step="0.0001" min="0.0001" required></div>`;
      zona.appendChild(d);
    };
    fila();
    el.querySelector('[data-mas]').addEventListener('click', fila);
    el.querySelector('#fChoc').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(ev.target));
      d.lotes = Array.from(zona.children, (c) => ({ lote_id: c.querySelector('[data-lote]').value, qq: Number(c.querySelector('[data-qq]').value) }));
      const otros = ['costo_azucar', 'costo_empaque', 'costo_mano_obra'].reduce((a, k) => a + (Number(d[k]) || 0), 0);
      if (otros > 0 && !d.cuenta_id) return aviso('Elija de dónde sale el dinero de los otros costos.', true);
      const pago = otros > 0 && d.cuenta_id !== 'no' ? ` Se sacarán ${usd(otros)} de ${cuentas.nombre(d.cuenta_id)}.` : '';
      if (!confirm('El grano usado se descontará de la bodega.' + pago + ' ¿Registrar el lote?')) return;
      hacer(ev.submitter, async () => {
        await pedir(db().rpc('registrar_produccion', { p: d }));
        aviso('Lote de chocolate registrado.');
        await moduloChocolate(el);
      });
    });
    const de = (id) => lista.find((p) => p.id === id);
    el.querySelectorAll('[data-venta]').forEach((f) => f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      const total = Math.round(Number(d.cantidad) * Number(d.precio) * 100) / 100;
      if (!confirm(`Venta de ${d.cantidad} ${d.unidad === 'kg' ? 'kg' : 'unidades'} por ${usd(total)}. ¿Registrar?`)) return;
      hacer(ev.submitter, async () => {
        await pedir(db().rpc('vender_chocolate', { p: { ...d, produccion_id: f.dataset.venta } }));
        aviso('Venta registrada.');
        await moduloChocolate(el);
      });
    }));
    el.querySelectorAll('[data-anular-venta]').forEach((b) => b.addEventListener('click', () => {
      const motivo = prompt('Motivo de la anulación de la venta:');
      if (!motivo) return;
      hacer(b, async () => {
        await pedir(db().rpc('anular_venta_chocolate', { p_id: b.dataset.anularVenta, p_motivo: motivo }));
        aviso('Venta anulada; el chocolate volvió a bodega.');
        await moduloChocolate(el);
      });
    }));
    el.querySelectorAll('[data-hoja]').forEach((b) => b.addEventListener('click', () => { const p = de(b.dataset.hoja); window.eudrHoja(`chocolate_${p.codigo}`, filas(p)); }));
    el.querySelectorAll('[data-geo]').forEach((b) => b.addEventListener('click', () => { const p = de(b.dataset.geo); window.eudrGeojson(`chocolate_${p.codigo}`, fincasDe(p)); }));
    el.querySelectorAll('[data-anular]').forEach((b) => b.addEventListener('click', () => {
      const motivo = prompt('Motivo de la anulación:');
      if (!motivo) return;
      hacer(b, async () => {
        await pedir(db().rpc('anular_produccion', { p_id: b.dataset.anular, p_motivo: motivo }));
        aviso('Producción anulada; el grano volvió a la bodega.');
        await moduloChocolate(el);
      });
    }));
  };
})();
