// Cuenta bancaria de cada agricultor y lista de pagos pendientes para transferir en el banco.
(function () {
  'use strict';

  const db = () => supabaseClient;
  const BANCOS = ['Banco Pichincha', 'Banco Guayaquil', 'Banco del Pacífico', 'Produbanco', 'Banco Bolivariano', 'Banco Internacional', 'BanEcuador', 'Banco del Austro', 'Banco de Loja', 'Banco de Machala', 'Cooperativa JEP', 'Cooperativa 29 de Octubre'];
  const el = (tag, props = {}, hijos = []) => { const e = Object.assign(document.createElement(tag), props); e.append(...hijos); return e; };
  const campo = (texto, control) => el('label', { className: 'block text-xs' }, [texto, control]);

  async function ficha(zona, agricultor, puedeEditar) {
    const { data: c, error } = await db().from('agricultor_cuentas').select('banco, tipo, numero, titular, cedula_titular').eq('tercero_id', agricultor.id).maybeSingle();
    if (error) { zona.textContent = navigator.onLine === false ? 'La cuenta bancaria se ve con Internet.' : 'No se pudo leer la cuenta: ' + error.message; return; }
    const resumen = el('p', { className: 'text-sm', textContent: c ? `${c.banco} · ${c.tipo} ${c.numero} · a nombre de ${c.titular} (${c.cedula_titular})` : 'Sin cuenta registrada.' });
    zona.replaceChildren(el('h4', { className: 'font-bold text-sm', textContent: 'Cuenta para pagos' }), resumen);
    if (!puedeEditar) return;
    const abrir = el('button', { type: 'button', className: 'btn-outline px-3 py-1.5 text-xs', textContent: c ? 'Cambiar cuenta' : 'Agregar cuenta' });
    zona.append(abrir);
    abrir.addEventListener('click', () => {
      const banco = el('input', { name: 'banco', required: true, maxLength: 80, value: c?.banco || '', placeholder: 'Elija o escriba' });
      banco.setAttribute('list', 'bancosEc');
      const tipo = el('select', { name: 'tipo' }, ['Ahorros', 'Corriente'].map((t) => el('option', { textContent: t })));
      tipo.value = c?.tipo || 'Ahorros';
      const numero = el('input', { name: 'numero', required: true, inputMode: 'numeric', maxLength: 30, value: c?.numero || '' });
      const titular = el('input', { name: 'titular', required: true, maxLength: 120, value: c?.titular || agricultor.nombre || '' });
      const cedula = el('input', { name: 'cedula', required: true, inputMode: 'numeric', maxLength: 13, value: c?.cedula_titular || agricultor.cedula || '' });
      const msg = el('p', { className: 'text-xs text-red-600' });
      const form = el('form', { className: 'space-y-2 text-left' }, [
        campo('Banco', banco), el('datalist', { id: 'bancosEc' }, BANCOS.map((b) => el('option', { value: b }))),
        campo('Tipo de cuenta', tipo), campo('Número de cuenta', numero), campo('Nombre del titular', titular), campo('Cédula o RUC del titular', cedula),
        el('button', { type: 'submit', className: 'btn-primary w-full py-2', textContent: 'Guardar cuenta' }), msg]);
      abrir.replaceWith(form);
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const dato = { tercero_id: agricultor.id, banco: banco.value.trim(), tipo: tipo.value, numero: numero.value.replace(/[\s.-]/g, ''), titular: titular.value.trim(), cedula_titular: cedula.value.replace(/[\s.-]/g, '') };
        if (!/^\d{5,20}$/.test(dato.numero)) { msg.textContent = 'El número de cuenta debe tener solo números (de 5 a 20).'; return; }
        if (!/^(\d{10}|\d{13})$/.test(dato.cedula_titular)) { msg.textContent = 'La cédula tiene 10 números y el RUC 13.'; return; }
        if (navigator.onLine === false) { msg.textContent = 'Sin conexión: la cuenta necesita Internet.'; return; }
        ev.submitter.disabled = true;
        const r = await db().from('agricultor_cuentas').upsert(dato, { onConflict: 'tercero_id' });
        if (r.error) { msg.textContent = 'No se pudo guardar: ' + r.error.message; ev.submitter.disabled = false; return; }
        await ficha(zona, agricultor, puedeEditar);
      });
    });
  }

  // una fila por agricultor, con la suma de lo que se le debe; los que no tienen cuenta van al final
  async function listaDePagos(pendientes) {
    const porAgricultor = new Map();
    pendientes.forEach((p) => {
      const g = porAgricultor.get(p.tercero) || { tercero: p.tercero, nombre: p.productor, centavos: 0, compras: [] };
      g.centavos += Math.round(Number(p.saldo) * 100);
      g.compras.push(p.numero);
      porAgricultor.set(p.tercero, g);
    });
    const ids = [...porAgricultor.keys()];
    const cuentas = new Map();
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await db().from('agricultor_cuentas').select('tercero_id, banco, tipo, numero, titular, cedula_titular').in('tercero_id', ids.slice(i, i + 100));
      if (error) throw new Error(error.message);
      data.forEach((c) => cuentas.set(c.tercero_id, c));
    }
    const filas = [...porAgricultor.values()].map((g) => {
      const c = cuentas.get(g.tercero);
      return { agricultor: g.nombre, banco: c?.banco || 'SIN CUENTA', tipo_de_cuenta: c?.tipo || '', numero_de_cuenta: c?.numero || '', titular: c?.titular || '', cedula_titular: c?.cedula_titular || '', monto: (g.centavos / 100).toFixed(2), compras: g.compras.join(' / ') };
    }).sort((a, b) => (a.banco === 'SIN CUENTA') - (b.banco === 'SIN CUENTA') || a.banco.localeCompare(b.banco) || String(a.agricultor).localeCompare(String(b.agricultor)));
    return { filas, sinCuenta: filas.filter((f) => f.banco === 'SIN CUENTA').length };
  }

  window.cuentaAgricultor = { ficha, listaDePagos };
})();
