// ============================================================
// AcopioCacao — Offline + Cola de sincronización manual (3B.5/3B.6)
// - Guarda operaciones en IndexedDB cuando no hay red
// - Sincroniza SOLO cuando el usuario pulsa "Sincronizar ahora"
// - UUID generado en cliente para evitar duplicados
// - Usa window.__syncBar (barra superior) para mostrar estado
// ============================================================

(function () {
  'use strict';

  const DB_NAME = 'acopiocacao_offline';
  const DB_VERSION = 1;
  const STORE = 'cola';

  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: 'id' });
          store.createIndex('estado', 'estado', { unique: false });
          store.createIndex('tipo', 'tipo', { unique: false });
          store.createIndex('creado_en', 'creado_en', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function dbTx(mode, fn) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const store = tx.objectStore(STORE);
      let result;
      try {
        result = fn(store);
      } catch (e) {
        reject(e);
        return;
      }
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async function encolar(tipo, payload, meta = {}) {
    const id = (meta.id || (crypto.randomUUID ? crypto.randomUUID() : (tipo + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8))));
    const registro = {
      id,
      tipo,
      payload,
      meta,
      estado: 'pendiente',
      intentos: 0,
      error: null,
      creado_en: new Date().toISOString(),
      actualizado_en: new Date().toISOString()
    };
    await dbTx('readwrite', (store) => store.put(registro));
    await refrescarBarra();
    return registro;
  }

  async function listarPendientes() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const store = tx.objectStore(STORE);
      const idx = store.index('estado');
      const req = idx.getAll('pendiente');
      req.onsuccess = () => {
        const arr = (req.result || []).sort((a, b) => new Date(a.creado_en) - new Date(b.creado_en));
        resolve(arr);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function contarPendientes() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const store = tx.objectStore(STORE);
      const idx = store.index('estado');
      const req = idx.count('pendiente');
      req.onsuccess = () => resolve(req.result || 0);
      req.onerror = () => reject(req.error);
    });
  }

  async function marcarError(id, mensaje) {
    await dbTx('readwrite', (store) => {
      const req = store.get(id);
      req.onsuccess = () => {
        const r = req.result;
        if (!r) return;
        r.intentos = (r.intentos || 0) + 1;
        r.error = mensaje || 'Error desconocido';
        r.actualizado_en = new Date().toISOString();
        store.put(r);
      };
    });
  }

  async function borrar(id) {
    await dbTx('readwrite', (store) => store.delete(id));
  }

  // ---------- BARRA DE ESTADO ----------
  async function refrescarBarra(syncing = false) {
    const bar = window.__syncBar;
    if (!bar) return;
    const online = navigator.onLine;
    let pending = 0;
    try { pending = await contarPendientes(); } catch (e) {}
    bar.setState({ online, pending, syncing });
  }

  window.addEventListener('online', () => refrescarBarra(false));
  window.addEventListener('offline', () => refrescarBarra(false));

  // ---------- SINCRONIZACIÓN MANUAL ----------
  let sincronizando = false;

  async function sincronizarAhora() {
    if (sincronizando) return;
    if (!navigator.onLine) {
      alert('Sin conexión a internet. Conéctate para sincronizar.');
      return;
    }
    if (!window.supabaseClient) {
      alert('Supabase no está inicializado.');
      return;
    }

    sincronizando = true;
    await refrescarBarra(true);

    const pendientes = await listarPendientes();
    if (!pendientes.length) {
      sincronizando = false;
      await refrescarBarra(false);
      alert('No hay operaciones pendientes por sincronizar.');
      return;
    }

    let ok = 0;
    let fail = 0;

    for (const item of pendientes) {
      try {
        if (item.tipo === 'factura') {
          const { data, error } = await window.supabaseClient.rpc('guardar_factura_completa', {
            p_factura: item.payload.factura,
            p_items: item.payload.items,
            p_reemplaza_id: item.payload.reemplaza_id || null,
            p_centro_id: item.payload.centro_id || null
          });
          if (error) throw error;
          if (data && data.ok === false) throw new Error(data.error || 'RPC devolvió ok=false');
        } else if (item.tipo === 'gasto') {
          const { error } = await window.supabaseClient.from('gastos').insert([item.payload]);
          if (error && error.code !== '23505') throw error;
        } else if (item.tipo === 'agricultor') {
          const { error } = await window.supabaseClient.from('agricultores').upsert([item.payload], { onConflict: 'id' });
          if (error) throw error;
        } else {
          throw new Error('Tipo desconocido: ' + item.tipo);
        }
        await borrar(item.id);
        ok++;
      } catch (e) {
        fail++;
        await marcarError(item.id, e && e.message ? e.message : String(e));
        console.warn('[offline] fallo al sincronizar', item.tipo, e);
      }
    }

    sincronizando = false;
    await refrescarBarra(false);
    alert(`Sincronización terminada: ${ok} enviadas, ${fail} con error.`);
    if (typeof window.refrescarPantallaActual === 'function') {
      try { window.refrescarPantallaActual(); } catch (e) {}
    }
  }

  // ---------- BOTONES ----------
  document.addEventListener('DOMContentLoaded', () => {
    const btnBar = document.getElementById('btnSyncNow');
    if (btnBar) btnBar.addEventListener('click', sincronizarAhora);

    const btnAjustes = document.getElementById('btnSincronizarAhora');
    if (btnAjustes) btnAjustes.addEventListener('click', sincronizarAhora);

    refrescarBarra(false);
  });

  // ---------- API GLOBAL ----------
  window.offline = {
    encolar,
    listarPendientes,
    contarPendientes,
    sincronizarAhora,
    refrescarBarra
  };

  // Al cargar, refrescar barra
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(() => refrescarBarra(false), 500);
  } else {
    window.addEventListener('load', () => refrescarBarra(false));
  }
})();
