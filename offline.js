// ============================================================
// AcopioCacao — Offline + Cola de sincronización manual (3B.5/3B.6)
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

  // Obtener cliente Supabase de forma robusta (const en script global no es window.*)
  function getSupabase() {
    if (window.supabaseClient) return window.supabaseClient;
    try {
      // Si el script de dashboard.html declaró const supabaseClient en scope global
      if (typeof supabaseClient !== 'undefined') return supabaseClient;
    } catch (e) {}
    return null;
  }

  async function encolar(tipo, payload, meta = {}) {
    const id = meta.id || (crypto.randomUUID
      ? crypto.randomUUID()
      : (tipo + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8)));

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
        const arr = (req.result || []).sort(
          (a, b) => new Date(a.creado_en) - new Date(b.creado_en)
        );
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

  async function limpiarTodo() {
    await dbTx('readwrite', (store) => store.clear());
    await refrescarBarra();
  }

  // ---------- BARRA DE ESTADO ----------
    async function refrescarBarra(syncing = false) {
    const bar = window.__syncBar;
    if (!bar) return;
    const online = navigator.onLine !== false;
    let pending = 0;
    try { pending = await contarPendientes(); } catch (e) {}
    if (!online || pending > 0 || syncing) {
      bar.setState({ online, pending, syncing });
    } else {
      bar.setState({ online: true, pending: 0, syncing: false });
    }
  }

  window.refrescarSyncBar = () => refrescarBarra(false);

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

    const sb = getSupabase();
    if (!sb) {
      alert('Supabase no está inicializado. Recarga la página.');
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
    let ultimoError = '';

    for (const item of pendientes) {
      try {
        if (item.tipo === 'factura') {
          const { data, error } = await sb.rpc('guardar_factura_completa', {
            p_factura: item.payload.factura,
            p_items: item.payload.items,
            p_reemplaza_id: item.payload.reemplaza_id || null,
            p_centro_id: item.payload.centro_id || null
          });
          if (error) throw error;
          if (data && data.ok === false) throw new Error(data.error || 'RPC devolvió ok=false');
        } else if (item.tipo === 'gasto') {
          const { error } = await sb.from('gastos').insert([item.payload]);
          if (error && error.code !== '23505') throw error;
        } else if (item.tipo === 'agricultor') {
          const { error } = await sb.from('agricultores').upsert([item.payload], { onConflict: 'id' });
          if (error) throw error;
        } else {
          throw new Error('Tipo desconocido: ' + item.tipo);
        }
        await borrar(item.id);
        ok++;
      } catch (e) {
        fail++;
        ultimoError = e && e.message ? e.message : String(e);
        await marcarError(item.id, ultimoError);
        console.warn('[offline] fallo al sincronizar', item.tipo, e);
      }
    }

    sincronizando = false;
    await refrescarBarra(false);

    const msg = `Sincronización terminada: ${ok} enviadas, ${fail} con error.` +
      (fail && ultimoError ? `\nÚltimo error: ${ultimoError}` : '');
    alert(msg);

    if (typeof window.refrescarPantallaActual === 'function') {
      try { window.refrescarPantallaActual(); } catch (e) {}
    }
  }

  // ---------- PRUEBA SEGURA (NO ENVÍA A SUPABASE) ----------
  async function probarCola() {
    const id = 'TEST-' + Date.now();
    const res = await encolar('gasto', {
      id,
      centro_id: '2e20c0d7-5808-4259-ae5a-a600229d5b1e',
      monto: 1,
      categoria: 'Otros',
      descripcion: 'PRUEBA OFFLINE (no sincronizar)'
    });
    console.log('Encolado de prueba:', res);
    alert('Registro de prueba encolado. Revisa la barra amarilla arriba.');
    return res;
  }

  // ---------- BOTONES ----------
  document.addEventListener('DOMContentLoaded', () => {
    const btnBar = document.getElementById('btnSyncNow');
    if (btnBar) btnBar.addEventListener('click', sincronizarAhora);

    const btnAjustes = document.getElementById('btnSincronizarAhora');
    if (btnAjustes) btnAjustes.addEventListener('click', sincronizarAhora);

    refrescarBarra(false);
  });
// ---------- PUENTE NATIVO ANDROID (window.AndroidApp) ----------
  function isNativeAndroidApp() {
    return Boolean(
      window.AndroidApp &&
      typeof window.AndroidApp.isNativeApp === 'function' &&
      window.AndroidApp.isNativeApp()
    );
  }

  function getAndroidBridge() {
    return isNativeAndroidApp() ? window.AndroidApp : null;
  }

  function getPlatformInfo() {
    const bridge = getAndroidBridge();
    if (!bridge) {
      return { isNative: false, platform: 'web', sdkInt: null };
    }
    try {
      if (typeof bridge.getPlatformInfo === 'function') {
        const info = JSON.parse(bridge.getPlatformInfo());
        return { isNative: true, platform: 'android', ...info };
      }
    } catch (e) {
      console.warn('[android] error leyendo getPlatformInfo:', e);
    }
    return { isNative: true, platform: 'android', sdkInt: null };
  }

  function solicitarPermisosBluetooth(mostrarAlertaSiWeb = true) {
    const bridge = getAndroidBridge();
    if (!bridge) {
      if (mostrarAlertaSiWeb) {
        alert('"Impresora Bluetooth" solo está disponible en la aplicación móvil (APK).');
      }
      return false;
    }
    if (typeof bridge.requestBluetoothPermissions === 'function') {
      bridge.requestBluetoothPermissions();
      return true;
    }
    return false;
  }

  function obtenerDispositivosBluetooth(mostrarAlertaSiWeb = false) {
    const bridge = getAndroidBridge();
    if (!bridge) {
      if (mostrarAlertaSiWeb) {
        alert('"Impresora Bluetooth" solo está disponible en la aplicación móvil (APK).');
      }
      return [];
    }
    if (typeof bridge.getPairedBluetoothDevices !== 'function') {
      return [];
    }
    try {
      const raw = bridge.getPairedBluetoothDevices();
      const parsed = JSON.parse(raw || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      console.error('[android] error parseando dispositivos Bluetooth:', e);
      return [];
    }
  }

  function imprimirTextoBluetooth(macAddress, text, mostrarAlertaSiWeb = true) {
    const bridge = getAndroidBridge();
    if (!bridge) {
      if (mostrarAlertaSiWeb) {
        alert('"Impresora Bluetooth" solo está disponible en la aplicación móvil (APK).');
      }
      return false;
    }
    if (!macAddress) {
      alert('Selecciona primero una impresora Bluetooth emparejada.');
      return false;
    }
    if (typeof bridge.printRawText === 'function') {
      bridge.printRawText(macAddress, String(text || ''));
      return true;
    }
    return false;
  }

  window.onBluetoothPermissionResult = function (payload) {
    const normalizado = typeof payload === 'boolean' ? { granted: payload } : (payload || {});
    console.log('[android] onBluetoothPermissionResult:', normalizado);
    window.dispatchEvent(new CustomEvent('android:bluetooth-permission', { detail: normalizado }));
  };

  window.onPrintResult = function (payload) {
    const normalizado = typeof payload === 'boolean' ? { ok: payload } : (payload || {});
    console.log('[android] onPrintResult:', normalizado);
    window.dispatchEvent(new CustomEvent('android:print-result', { detail: normalizado }));
  };
  // ---------- API GLOBAL ----------
 window.offline = {
    encolar,
    listarPendientes,
    contarPendientes,
    sincronizarAhora,
    refrescarBarra,
    limpiarTodo,
    probarCola,
    isNativeAndroidApp,
    getAndroidBridge,
    getPlatformInfo,
    solicitarPermisosBluetooth,
    obtenerDispositivosBluetooth,
    imprimirTextoBluetooth
  };

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(() => refrescarBarra(false), 500);
  } else {
    window.addEventListener('load', () => refrescarBarra(false));
  }
})();
