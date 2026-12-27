// Búsqueda por fechas para las pantallas de anticipos, contratos, embarques y cuentas
(() => {
  const estado = {};
  const de = (clave) => (estado[clave] ||= { desde: '', hasta: '', por: '' });
  const dia = (v) => (String(v).length === 10 ? String(v) : new Date(v).toLocaleDateString('en-CA', { timeZone: 'America/Guayaquil' }));
  const activo = (clave) => Boolean(de(clave).desde || de(clave).hasta);
  const dentro = (clave, inicio, fin = inicio) => {
    const { desde, hasta } = de(clave);
    if (!desde && !hasta) return true;
    if (!inicio && !fin) return false;
    // con dos fechas (un plazo) basta con que se cruce con el rango buscado
    return (!desde || dia(fin || inicio) >= desde) && (!hasta || dia(inicio || fin) <= hasta);
  };

  window.buscarFechas = {
    activo,
    dentro,
    rango: (clave) => de(clave),
    // qué fecha se busca cuando la pantalla ofrece más de una
    por: (clave, porDefecto) => de(clave).por || porDefecto,
    html(clave, nota, opciones) {
      const f = de(clave);
      return `<form class="caja campos" data-fechas="${clave}">
        ${opciones ? `<div><label>Buscar por</label><select name="por">${opciones.map(([v, t]) => `<option value="${v}" ${v === f.por ? 'selected' : ''}>${t}</option>`).join('')}</select></div>` : ''}
        <div><label>Desde</label><input name="desde" type="date" value="${f.desde}"></div>
        <div><label>Hasta</label><input name="hasta" type="date" value="${f.hasta}"></div>
        <div class="filtros"><button class="btn pri" type="submit">Buscar</button><button class="btn" type="button" data-mes>Este mes</button><button class="btn" type="button" data-todo>Todo</button></div>
        <p class="suave" style="grid-column:1/-1">${activo(clave) ? '<b>Mostrando solo las fechas buscadas.</b> ' : ''}${nota}</p></form>`;
    },
    conectar(el, clave, recargar) {
      const form = el.querySelector(`[data-fechas="${clave}"]`);
      const aplicar = (cambio) => { Object.assign(de(clave), cambio); recargar(); };
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(form));
        if (d.desde && d.hasta && d.desde > d.hasta) return alert('"Desde" debe ser anterior o igual a "Hasta".');
        aplicar(d);
      });
      form.querySelector('[data-mes]').addEventListener('click', () => { const h = fechaLocalEcuador(); aplicar({ desde: h.slice(0, 8) + '01', hasta: h }); });
      form.querySelector('[data-todo]').addEventListener('click', () => aplicar({ desde: '', hasta: '' }));
    },
  };
})();
