/* Explora Isleta - CIFP Tony Gallardo */
(() => {
  'use strict';

  // ---------- Configuración ----------
  const API = 'api.php';
  const STORE_KEY = 'exploraIsleta.user';
  const ISLETA_CENTER = [28.1525, -15.4235];
  const ISLETA_ZOOM = 16;
  // Zona visible del mapa y zona donde se permite poner marcas
  const MAP_BOUNDS = L.latLngBounds([28.128, -15.465], [28.200, -15.385]);
  const PIN_BOUNDS = L.latLngBounds([28.140, -15.455], [28.195, -15.395]);
  const REFRESH_MS = 20000;

  const TYPES = window.EXPLORA_TYPES;

  // ---------- Estado ----------
  let user = loadUser();          // { name, key, admin }
  let pins = [];                  // datos del servidor
  const markers = new Map();      // id -> marcador
  const hidden = new Set();       // tipos ocultos
  let newLatLng = null, tempMarker = null, selectedType = null, photoBlob = null;
  let editingPin = null, removeOldPhoto = false;   // modo administrador: marca en edición
  let myPos = null, myMarker = null, myAccuracy = null, watchId = null, followMe = false;
  let refreshTimer = null;

  const $ = (id) => document.getElementById(id);

  // ---------- Usuario ----------
  function loadUser() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || null; } catch { return null; }
  }
  function saveUser(u) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(u)); } catch { /* modo privado */ }
  }
  function clearUser() {
    try { localStorage.removeItem(STORE_KEY); } catch { /* nada */ }
  }

  // ---------- API ----------
  async function api(action, body) {
    const opts = { headers: { [user && user.admin ? 'X-Admin-Key' : 'X-App-Key']: user ? user.key : '' } };
    if (body) { opts.method = 'POST'; opts.body = body; }
    const res = await fetch(`${API}?action=${action}`, opts);
    let data;
    try { data = await res.json(); } catch { throw new Error('Error del servidor'); }
    if (!res.ok || !data.ok) {
      const err = new Error(data.error || 'Error');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // ---------- Mapa ----------
  const map = L.map('map', {
    center: ISLETA_CENTER, zoom: ISLETA_ZOOM, minZoom: 14, maxZoom: 19,
    maxBounds: MAP_BOUNDS, maxBoundsViscosity: 0.8, zoomControl: false,
  });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, maxNativeZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  function pinIcon(type, temp = false) {
    const t = TYPES[type] || { color: '#555', icon: '📍' };
    return L.divIcon({
      className: 'pin-wrap',
      html: `<div class="pin${temp ? ' temp' : ''}" style="--c:${t.color}"><span>${t.icon}</span></div>`,
      iconSize: [32, 32], iconAnchor: [16, 38],
    });
  }

  function renderPins() {
    const seen = new Set();
    for (const p of pins) {
      seen.add(p.id);
      const sig = JSON.stringify(p);
      const old = markers.get(p.id);
      if (old && old.sig === sig) continue;
      if (old) old.remove();   // la marca se ha editado: se vuelve a crear
      const m = L.marker([p.lat, p.lng], { icon: pinIcon(p.type), title: TYPES[p.type]?.name || '' });
      m.on('click', (e) => { L.DomEvent.stopPropagation(e); openView(p); });
      m.pinType = p.type;
      m.sig = sig;
      markers.set(p.id, m);
    }
    for (const [id, m] of markers) {
      if (!seen.has(id)) { m.remove(); markers.delete(id); }
    }
    for (const m of markers.values()) {
      if (hidden.has(m.pinType)) m.remove(); else if (!map.hasLayer(m)) m.addTo(map);
    }
    renderLegend();
  }

  async function loadPins() {
    try {
      const data = await api('list');
      pins = data.pins;
      renderPins();
    } catch (e) {
      if (e.status === 401) return logout();
      toast('No se pudieron cargar las marcas');
    }
  }

  // ---------- Navegación ----------
  document.querySelectorAll('[data-pan]').forEach((b) => {
    b.addEventListener('click', () => {
      const d = 120;
      const v = { up: [0, -d], down: [0, d], left: [-d, 0], right: [d, 0] }[b.dataset.pan];
      followMe = false; updateLocateBtn();
      map.panBy(v);
    });
  });
  $('btnZoomIn').onclick = () => map.zoomIn();
  $('btnZoomOut').onclick = () => map.zoomOut();
  $('btnHome').onclick = () => { followMe = false; updateLocateBtn(); map.flyTo(ISLETA_CENTER, ISLETA_ZOOM); };
  $('btnLocate').onclick = () => {
    if (!navigator.geolocation) return toast('Tu navegador no permite la ubicación');
    if (!myPos) { startWatch(true); toast('Buscando tu ubicación…'); return; }
    if (!PIN_BOUNDS.contains(myPos)) return toast('Ahora mismo no estás en La Isleta');
    followMe = true; updateLocateBtn();
    map.flyTo(myPos, Math.max(map.getZoom(), 17));
  };
  map.on('dragstart', () => { followMe = false; updateLocateBtn(); });

  function updateLocateBtn() { $('btnLocate').classList.toggle('active', followMe); }

  // ---------- Ubicación en tiempo real ----------
  function startWatch(centerWhenFound = false) {
    if (!navigator.geolocation || watchId !== null) return;
    let first = true;
    watchId = navigator.geolocation.watchPosition((pos) => {
      myPos = L.latLng(pos.coords.latitude, pos.coords.longitude);
      const inside = PIN_BOUNDS.contains(myPos);
      if (!myMarker) {
        myMarker = L.marker(myPos, {
          icon: L.divIcon({ className: 'pin-wrap', html: '<div class="me-dot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }),
          interactive: false, zIndexOffset: 1000,
        });
        myAccuracy = L.circle(myPos, { radius: pos.coords.accuracy, color: '#1a73e8', weight: 1, fillOpacity: 0.1, interactive: false });
      }
      myMarker.setLatLng(myPos);
      myAccuracy.setLatLng(myPos).setRadius(Math.min(pos.coords.accuracy, 300));
      // Solo mostramos el punto si estamos en La Isleta
      if (inside) { myMarker.addTo(map); myAccuracy.addTo(map); }
      else { myMarker.remove(); myAccuracy.remove(); }

      if (first && centerWhenFound) {
        if (inside) { followMe = true; updateLocateBtn(); map.flyTo(myPos, 17); }
        else toast('Ahora mismo no estás en La Isleta');
      } else if (followMe && inside) {
        map.panTo(myPos);
      }
      first = false;
    }, (err) => {
      if (centerWhenFound || err.code === 1) {
        toast(err.code === 1 ? 'Permiso de ubicación denegado' : 'No se pudo obtener tu ubicación');
      }
      navigator.geolocation.clearWatch(watchId); watchId = null;
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  }

  // ---------- Nueva marca ----------
  map.on('click', (e) => {
    if (!PIN_BOUNDS.contains(e.latlng)) return toast('Las marcas tienen que estar en La Isleta');
    closeSheets();
    newLatLng = e.latlng;
    selectedType = null;
    tempMarker = L.marker(newLatLng, { icon: pinIcon(null, true), interactive: false }).addTo(map);
    $('newDesc').value = '';
    $('newError').textContent = '';
    setPhoto(null);
    setEditMode(null);
    renderTypeGrid();
    show('newSheet');
    $('hint').classList.add('hidden');
    // Desplazamos el mapa para que la marca quede visible encima de la hoja
    const pt = map.latLngToContainerPoint(newLatLng);
    const target = map.getSize().y * 0.1 + 40;
    if (pt.y > target) map.panBy([0, pt.y - target]);
  });

  // Misma hoja para crear y (modo admin) editar una marca
  function setEditMode(p) {
    editingPin = p;
    removeOldPhoto = false;
    $('newTitle').textContent = p ? `Editar marca de ${p.author}` : 'Nueva marca';
    $('newSubmit').textContent = p ? 'Guardar cambios' : 'Guardar marca';
  }

  function openEdit(p) {
    closeSheets();
    setEditMode(p);
    selectedType = p.type;
    $('newDesc').value = p.description;
    $('newError').textContent = '';
    setPhoto(null, p.thumb);
    renderTypeGrid();
    show('newSheet');
  }

  function renderTypeGrid() {
    const grid = $('typeGrid');
    grid.replaceChildren();
    for (const [key, t] of Object.entries(TYPES)) {
      const b = typeButton(t);
      b.type = 'button';
      if (key === selectedType) b.classList.add('selected');
      b.onclick = () => {
        selectedType = key;
        grid.querySelectorAll('.type-btn').forEach((x) => x.classList.toggle('selected', x === b));
        if (tempMarker) tempMarker.setIcon(pinIcon(key, true));
        $('newError').textContent = '';
      };
      grid.appendChild(b);
    }
  }

  function typeButton(t, extra) {
    const b = document.createElement('button');
    b.className = 'type-btn';
    b.style.setProperty('--c', t.color);
    const dot = document.createElement('span'); dot.className = 'dot'; dot.textContent = t.icon;
    const txt = document.createElement('span');
    const s = document.createElement('strong'); s.textContent = t.name;
    const sm = document.createElement('small'); sm.textContent = t.hint;
    txt.append(s, sm);
    b.append(dot, txt);
    if (extra) b.append(extra);
    return b;
  }

  // Foto: se reduce en el móvil antes de enviarla (el servidor la vuelve a comprimir)
  async function onPhoto(input) {
    const f = input.files && input.files[0];
    input.value = '';
    if (!f) return;
    try {
      setPhoto(await compressImage(f, 1280, 0.75));
    } catch {
      toast('No se pudo leer la foto');
    }
  }
  $('photoCamera').onchange = (e) => onPhoto(e.target);
  $('photoGallery').onchange = (e) => onPhoto(e.target);
  $('photoRemove').onclick = () => {
    if (editingPin && editingPin.photo) removeOldPhoto = true;
    setPhoto(null);
  };

  // blob: foto nueva; url: foto que ya tenía la marca (al editar)
  function setPhoto(blob, url) {
    photoBlob = blob;
    const box = $('photoPreview');
    const img = box.querySelector('img');
    if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
    if (blob) { img.src = URL.createObjectURL(blob); box.classList.remove('hidden'); }
    else if (url) { img.src = url; box.classList.remove('hidden'); }
    else { img.removeAttribute('src'); box.classList.add('hidden'); }
  }

  function compressImage(file, max, quality) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/jpeg', quality);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('img')); };
      img.src = url;
    });
  }

  $('newForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!selectedType) { $('newError').textContent = 'Elige qué tipo de marca es'; return; }
    if (editingPin) return saveEdit();
    const fd = new FormData();
    fd.append('type', selectedType);
    fd.append('lat', newLatLng.lat.toFixed(6));
    fd.append('lng', newLatLng.lng.toFixed(6));
    fd.append('description', $('newDesc').value.trim());
    fd.append('author', user.name);
    if (photoBlob) fd.append('photo', photoBlob, 'foto.jpg');
    const btn = $('newSubmit');
    btn.disabled = true; btn.textContent = 'Guardando…';
    try {
      const data = await api('create', fd);
      pins.push(data.pin);
      closeSheets();
      renderPins();
      toast('¡Marca guardada! Gracias por mejorar La Isleta');
    } catch (err) {
      if (err.status === 401) return logout();
      $('newError').textContent = err.message || 'No se pudo guardar';
    } finally {
      btn.disabled = false; btn.textContent = 'Guardar marca';
    }
  });

  async function saveEdit() {
    const p = editingPin;
    const fd = new FormData();
    fd.append('id', p.id);
    fd.append('type', selectedType);
    fd.append('description', $('newDesc').value.trim());
    fd.append('author', p.author);
    if (photoBlob) fd.append('photo', photoBlob, 'foto.jpg');
    else if (removeOldPhoto) fd.append('remove_photo', '1');
    const btn = $('newSubmit');
    btn.disabled = true; btn.textContent = 'Guardando…';
    try {
      const data = await api('admin_update', fd);
      pins = pins.map((x) => (x.id === data.pin.id ? data.pin : x));
      closeSheets();
      renderPins();
      toast('Cambios guardados');
    } catch (err) {
      if (err.status === 401) return logout();
      $('newError').textContent = err.message || 'No se pudo guardar';
    } finally {
      btn.disabled = false; btn.textContent = 'Guardar cambios';
    }
  }

  // ---------- Ver marca ----------
  function openView(p) {
    closeSheets();
    const t = TYPES[p.type] || { name: p.type, icon: '', color: '#555' };
    $('viewType').textContent = `${t.icon} ${t.name}`;
    $('viewType').style.color = t.color;
    $('viewMeta').textContent = `Por ${p.author} · ${formatDate(p.created_at)}`;
    $('viewDesc').textContent = p.description || 'Sin descripción.';
    const tb = $('viewThumbBtn');
    if (p.thumb) {
      $('viewThumb').src = p.thumb;
      tb.classList.remove('hidden');
      tb.onclick = () => { $('lightboxImg').src = p.photo; show('lightbox'); };
    } else {
      tb.classList.add('hidden');
    }
    const del = $('viewDelete');
    const mine = p.author.toLowerCase() === user.name.toLowerCase();
    del.classList.toggle('hidden', !mine && !user.admin);
    del.textContent = mine ? 'Borrar mi marca' : 'Borrar marca (admin)';
    $('viewEdit').classList.toggle('hidden', !user.admin);
    $('viewEdit').onclick = () => openEdit(p);
    del.onclick = async () => {
      if (!confirm('¿Borrar esta marca? No se puede deshacer.')) return;
      const fd = new FormData();
      if (user.admin) fd.append('ids', p.id);
      else { fd.append('id', p.id); fd.append('author', user.name); }
      try {
        await api(user.admin ? 'admin_delete' : 'delete', fd);
        pins = pins.filter((x) => x.id !== p.id);
        closeSheets(); renderPins(); toast('Marca borrada');
      } catch (err) { toast(err.message); }
    };
    show('viewSheet');
  }

  function formatDate(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  // ---------- Filtros ----------
  function renderLegend() {
    const list = $('legendList');
    list.replaceChildren();
    for (const [key, t] of Object.entries(TYPES)) {
      const count = document.createElement('span');
      count.className = 'count';
      count.textContent = pins.filter((p) => p.type === key).length;
      const b = typeButton(t, count);
      b.classList.toggle('off', hidden.has(key));
      b.onclick = () => {
        if (hidden.has(key)) hidden.delete(key); else hidden.add(key);
        renderPins();
      };
      list.appendChild(b);
    }
  }
  $('btnLegend').onclick = () => { const open = !$('legend').classList.contains('hidden'); closeSheets(); if (!open) show('legend'); };

  // ---------- Cambiar contraseñas (modo admin) ----------
  $('btnKeys').onclick = () => {
    closeSheets();
    $('keyApp').value = ''; $('keyAdmin').value = ''; $('keysError').textContent = '';
    show('keysSheet');
  };
  $('keyShow').onchange = () => {
    const type = $('keyShow').checked ? 'text' : 'password';
    $('keyApp').type = type; $('keyAdmin').type = type;
  };
  $('keysForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const app = $('keyApp').value, admin = $('keyAdmin').value;
    if (!app && !admin) { $('keysError').textContent = 'Escribe al menos una contraseña nueva'; return; }
    if (app && admin && app === admin) { $('keysError').textContent = 'Las dos contraseñas tienen que ser distintas'; return; }
    if (app && !confirm('Todo el alumnado tendrá que volver a entrar con la nueva contraseña. ¿Seguir?')) return;
    const fd = new FormData();
    fd.append('app_password', app);
    fd.append('admin_password', admin);
    const btn = $('keysSubmit');
    btn.disabled = true;
    try {
      await api('admin_passwords', fd);
      if (admin) { user.key = admin; saveUser(user); }
      closeSheets();
      toast('Contraseñas cambiadas. Apúntalas en un sitio seguro.');
    } catch (err) {
      if (err.status === 401) return logout();
      $('keysError').textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });

  // ---------- Hojas / avisos ----------
  function show(id) { $(id).classList.remove('hidden'); }
  function closeSheets() {
    ['newSheet', 'viewSheet', 'legend', 'lightbox', 'keysSheet'].forEach((id) => $(id).classList.add('hidden'));
    if (tempMarker) { tempMarker.remove(); tempMarker = null; }
  }
  document.querySelectorAll('[data-close]').forEach((b) => {
    b.addEventListener('click', () => {
      const id = b.dataset.close;
      if (id === 'lightbox') $('lightbox').classList.add('hidden'); else closeSheets();
    });
  });
  $('lightbox').addEventListener('click', (e) => { if (e.target.id === 'lightbox') $('lightbox').classList.add('hidden'); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('lightbox').classList.contains('hidden')) $('lightbox').classList.add('hidden'); else closeSheets();
  });

  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), 3000);
  }

  // ---------- Entrar / Salir ----------
  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('loginName').value.trim();
    const key = $('loginPass').value;
    if (!name) return;
    // Nombre "admin" + contraseña de administración = modo administrador
    const admin = name.toLowerCase() === 'admin';
    user = { name: admin ? 'admin' : name, key, admin };
    try {
      await api(admin ? 'admin_login' : 'list');
      saveUser(user);
      start();
    } catch (err) {
      user = null;
      $('loginError').textContent = err.status === 401 ? 'Contraseña incorrecta' : 'No se pudo conectar';
    }
  });

  $('btnLogout').onclick = () => { if (confirm('¿Salir? Se borrará tu nombre de este móvil.')) logout(); };

  function logout() {
    clearUser();
    user = null;
    clearInterval(refreshTimer);
    if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    closeSheets();
    $('loginPass').value = '';
    $('loginError').textContent = '';
    document.body.classList.remove('admin-mode');
    show('login');
  }

  function start() {
    $('login').classList.add('hidden');
    $('userLabel').textContent = user.admin ? 'Modo administrador · puedes editar todas' : `Hola, ${user.name}`;
    document.body.classList.toggle('admin-mode', !!user.admin);
    $('hint').classList.remove('hidden');
    setTimeout(() => map.invalidateSize(), 50);
    loadPins();
    clearInterval(refreshTimer);
    refreshTimer = setInterval(() => { if (!document.hidden) loadPins(); }, REFRESH_MS);
    startWatch(false);
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden && user) loadPins(); });

  if (user) start(); else show('login');
})();
