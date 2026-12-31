// Precio sugerido para el cacao seco a partir de la cotización de la bolsa de Nueva York.
(function () {
  'use strict';

  const TONELADAS_POR_QQ = 0.045359237; // un quintal de 100 libras
  const CAMPOS = { bolsa: 'sugBolsa', diferencial: 'sugDiferencial', gastos: 'sugGastos', ganancia: 'sugGanancia' };
  const usd = (v) => '$' + Number(v).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function calcular({ bolsa, diferencial = 0, gastos = 0, ganancia = 0 }) {
    const t = Number(bolsa) || 0;
    if (t <= 0) return null;
    const referencia = (t + (Number(diferencial) || 0)) * TONELADAS_POR_QQ;
    const sugerido = Math.round((referencia - (Number(gastos) || 0) - (Number(ganancia) || 0)) * 100) / 100;
    return { referencia, sugerido };
  }

  const el = (id) => document.getElementById(id);
  const leer = () => Object.fromEntries(Object.entries(CAMPOS).map(([k, id]) => [k, parseFloat(el(id)?.value) || 0]));

  function pintar() {
    const r = calcular(leer());
    const sirve = r && r.sugerido > 0;
    el('sugResultado').textContent = !r ? 'Escriba la cotización de la bolsa.'
      : sirve ? `El quintal vale ${usd(r.referencia)} en bolsa. Precio sugerido a pagar: ${usd(r.sugerido)}`
        : 'Los gastos y la ganancia superan el valor de bolsa. Revise las cifras.';
    el('sugUsar').disabled = !sirve;
  }

  // lo que se guarda con los ajustes del centro y lo que se vuelve a mostrar
  const datos = () => (leer().bolsa > 0 ? { ...leer(), fecha: el('sugBolsa').dataset.fecha || new Date().toISOString() } : null);
  function cargar(guardado) {
    Object.entries(CAMPOS).forEach(([k, id]) => { el(id).value = guardado?.[k] || ''; });
    el('sugBolsa').dataset.fecha = guardado?.fecha || '';
    el('sugFecha').textContent = guardado?.fecha ? 'Cotización anotada el ' + new Date(guardado.fecha).toLocaleDateString('es-EC', { timeZone: 'America/Guayaquil' }) : '';
    pintar();
  }

  if (typeof document !== 'undefined') {
    Object.values(CAMPOS).forEach((id) => el(id)?.addEventListener('input', () => {
      if (id === CAMPOS.bolsa) { el(id).dataset.fecha = ''; el('sugFecha').textContent = ''; }
      pintar();
    }));
    el('sugUsar')?.addEventListener('click', () => {
      el('cfgPrecioBase').value = calcular(leer()).sugerido.toFixed(2);
      el('sugResultado').textContent += ' · Copiado al precio base del cacao: toque «Guardar ajustes».';
    });
  }

  window.precioSugerido = { calcular, datos, cargar };
})();
