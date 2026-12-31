// Precios sugeridos del cacao: los de referencia (pagados con una bolsa conocida) ajustados a la bolsa de hoy.
(function () {
  'use strict';

  // promedio de Valle Hermoso (233; 67…89) y El Recreo (220; 63…88), con la bolsa en 5.700
  const BASE = { bolsa: 5700, precios: { seco: 226.5, semiseco: 215, d0: 65, d1: 76, d2: 79, d3: 82, d4: 85, d5: 88.5 } };
  const FILAS = [['seco', 'Cacao seco (0 %)'], ['semiseco', 'Cacao semiseco (solo El Recreo)'], ['d0', 'En baba, cogido el mismo día'], ['d1', '1 día de cogido'], ['d2', '2 días de cogido'], ['d3', '3 días de cogido'], ['d4', '4 días de cogido'], ['d5', '5 días de cogido']];
  const usd = (v) => '$' + Number(v).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // sube o baja en la misma proporción que la bolsa
  function calcular(hoy, refBolsa, referencias) {
    const h = Number(hoy) || 0, r = Number(refBolsa) || 0;
    if (h <= 0 || r <= 0) return null;
    return Object.fromEntries(Object.entries(referencias).map(([k, v]) => [k, Math.round((Number(v) || 0) * h / r * 100) / 100]));
  }

  const el = (id) => document.getElementById(id);
  const referencias = () => Object.fromEntries(FILAS.map(([k]) => [k, parseFloat(el('sugRef_' + k).value) || 0]));
  const sugeridos = () => calcular(el('sugBolsa').value, el('sugRefBolsa').value, referencias());

  function pintar() {
    const s = sugeridos();
    FILAS.forEach(([k]) => { el('sugHoy_' + k).textContent = s && s[k] > 0 ? usd(s[k]) : '—'; });
    el('sugUsar').disabled = !(s && s.seco > 0);
    el('sugResultado').textContent = s ? '' : 'Escriba la cotización de la bolsa de hoy.';
  }

  // lo que se guarda con los ajustes del centro y lo que se vuelve a mostrar
  function datos() {
    return { bolsa: parseFloat(el('sugBolsa').value) || 0, refBolsa: parseFloat(el('sugRefBolsa').value) || BASE.bolsa, ref: referencias(), fecha: el('sugBolsa').dataset.fecha || new Date().toISOString() };
  }
  function cargar(guardado) {
    el('sugBolsa').value = guardado?.bolsa || '';
    el('sugRefBolsa').value = guardado?.refBolsa || BASE.bolsa;
    FILAS.forEach(([k]) => { el('sugRef_' + k).value = guardado?.ref?.[k] || BASE.precios[k]; });
    const fecha = guardado?.bolsa ? guardado.fecha : '';
    el('sugBolsa').dataset.fecha = fecha || '';
    el('sugFecha').textContent = fecha ? 'Cotización anotada el ' + new Date(fecha).toLocaleDateString('es-EC', { timeZone: 'America/Guayaquil' }) : '';
    pintar();
  }

  if (typeof document !== 'undefined' && el('sugTabla')) {
    el('sugTabla').innerHTML = FILAS.map(([k, t]) => `<tr><td class="py-1 pr-2">${t}</td><td><input type="number" min="0" step="0.01" id="sugRef_${k}" aria-label="Referencia ${t}" style="width:90px"></td><td class="pl-2 text-right font-semibold" id="sugHoy_${k}">—</td></tr>`).join('');
    cargar();
    el('sugCaja').addEventListener('input', (e) => {
      if (e.target.id === 'sugBolsa') { e.target.dataset.fecha = ''; el('sugFecha').textContent = ''; }
      pintar();
    });
    el('sugUsar').addEventListener('click', () => {
      const s = sugeridos();
      [['seco', 'cfgPrecioBase'], ['semiseco', 'cfgPrecio_semiseco'], ['d0', 'cfgPrecio_baba']].forEach(([k, id]) => { if (s[k] > 0) el(id).value = s[k].toFixed(2); });
      el('sugResultado').textContent = 'Copiados a los precios de seco, semiseco y baba: toque «Guardar ajustes».';
    });
  }

  window.precioSugerido = { calcular, datos, cargar, BASE };
})();
