/* ═══════════════════════════════════════════════════════════════════
   ZORVIX · NAVEGACIÓN ENTRE APPS  (zorvix-nav.js)

   Botón flotante que vive en todas las apps del personal y abre un panel
   para saltar de una a otra sin regresar al portal.

   Se incluye en cada módulo con UNA línea, justo antes de </body>:
       <script src="../zorvix-nav.js" defer></script>
   Opcional:  data-abajo="96"  → separación inferior en px (p. ej. Caja,
              que tiene barra de pestañas fija abajo).

   De dónde sale la lista:
   1. sessionStorage 'zx_apps' (la deja el portal al pintar sus mosaicos,
      o este mismo script la última vez que preguntó), si tiene < 15 min.
   2. Si no, se la pide al gateway del portal (acción 'portal.apps') con la
      misma credencial de Google que ya comparten las apps ('zx_token').
      Así respeta la hoja Permisos del núcleo: sólo salen las apps a las que
      la persona tiene acceso.
   3. Si no hay credencial o el gateway no contesta, una lista fija de
      respaldo. Cada app se protege sola, así que el respaldo no abre nada
      que el backend no deje abrir.

   Todo vive dentro de un Shadow DOM: el CSS de cada app no lo toca y él no
   toca el de la app. No depende de librerías ni de fuentes de íconos.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  if (window.__zxNav) return;           // por si alguien lo incluye dos veces
  window.__zxNav = true;

  var GATEWAY = 'https://script.google.com/macros/s/AKfycbyf-Kl0VuSmdRu2oetyVPp_7ztjqX77mNZ41jEJYTrtnR4aTSOdSX0KiJmQVGUuCaxO/exec';
  var LLAVE_APPS = 'zx_apps';
  var VIGENCIA_MS = 15 * 60 * 1000;

  var yo = document.currentScript;
  var RAIZ = new URL('./', (yo && yo.src) || location.href);   // raíz del sitio Zorvix
  var ABAJO = Number((yo && yo.getAttribute('data-abajo')) || 22);

  /* Respaldo: mismo orden y rutas que la hoja Apps del núcleo. */
  var RESPALDO = [
    { url: 'cirugias/',   nombre: 'Cirugías',   descripcion: 'Agenda, quirófanos y casos' },
    { url: 'expediente/', nombre: 'Expediente', descripcion: 'Expediente clínico' },
    { url: 'comercial/',  nombre: 'Comercial',  descripcion: 'Pacientes, cotizador y cobros' },
    { url: 'cirujanos/',  nombre: 'Cirujanos',  descripcion: 'Credenciales y equipo' },
    { url: 'caja/',       nombre: 'Caja',       descripcion: 'Caja chica y comprobantes' }
  ];

  /* Íconos propios (trazo 1.6, 24×24). Se eligen por la ruta de la app. */
  var P = {
    portal:     '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>',
    cirugias:   '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M12 13v4M10 15h4"/>',
    expediente: '<path d="M7 3h7l5 5v11.5A1.5 1.5 0 0 1 17.5 21h-10A1.5 1.5 0 0 1 6 19.5v-15A1.5 1.5 0 0 1 7.5 3z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
    comercial:  '<rect x="3" y="6" width="18" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6.5 9.5v5M17.5 9.5v5"/>',
    cirujanos:  '<rect x="4" y="3.5" width="16" height="17" rx="2.5"/><circle cx="12" cy="10" r="2.8"/><path d="M7.5 17c.9-2 2.5-3 4.5-3s3.6 1 4.5 3"/>',
    caja:       '<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6H18a2 2 0 0 1 2 2v1.5"/><rect x="4" y="8.5" width="16" height="11" rx="2.5"/><path d="M15 14h2.5"/>',
    almacen:    '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
    compras:    '<path d="M4 5h2l2 10h10l2-7H7"/><circle cx="9.5" cy="19" r="1.3"/><circle cx="16.5" cy="19" r="1.3"/>',
    pulso:      '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
    otro:       '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v4l2.5 2"/>'
  };
  function clave(url) {
    try {
      var u = new URL(url, RAIZ), r = u.pathname.replace(RAIZ.pathname, '');
      var k = (r.split('/')[0] || '').toLowerCase();
      if (u.origin === RAIZ.origin && !k) return 'portal';
      if (P[k]) return k;
      var h = u.hostname.split('.')[0];
      return P[h] ? h : 'otro';
    } catch (e) { return 'otro'; }
  }
  function svg(k, t) {
    return '<svg viewBox="0 0 24 24" width="' + (t || 19) + '" height="' + (t || 19) + '" fill="none" stroke="currentColor" ' +
           'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[k] || P.otro) + '</svg>';
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* ── Sesión ──────────────────────────────────────────────────────── */
  function token() { try { return sessionStorage.getItem('zx_token'); } catch (e) { return null; } }
  function hayCaja() { try { return !!localStorage.getItem('zvx_caja_sesion'); } catch (e) { return false; } }
  function carga() {
    var t = token();
    if (!t) return {};
    try { return JSON.parse(decodeURIComponent(escape(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))) || {}; }
    catch (e) { return {}; }
  }
  function correo() { return (carga().email || '').toLowerCase(); }
  function nombreQuien() { var p = carga(); return p.given_name || p.name || p.email || ''; }
  function conSesion() {
    // Caja lleva su propia sesión: ahí manda la suya, no la credencial de Google
    if (/\/caja\//.test(location.pathname)) return hayCaja();
    return !!token();
  }

  /* ── Lista de apps ───────────────────────────────────────────────── */
  function leeCache() {
    try {
      var c = JSON.parse(sessionStorage.getItem(LLAVE_APPS) || 'null');
      // la lista es de UNA persona: en la computadora compartida otro puede
      // entrar en la misma pestaña, y no debe heredar los permisos del anterior
      if (c && c.apps && Date.now() - c.t < VIGENCIA_MS && c.e === correo()) return c.apps;
    } catch (e) {}
    return null;
  }
  function guardaCache(apps) {
    try { sessionStorage.setItem(LLAVE_APPS, JSON.stringify({ t: Date.now(), e: correo(), apps: apps })); } catch (e) {}
  }
  var pidiendo = null;
  function obtenApps() {
    var c = leeCache();
    if (c) return Promise.resolve({ apps: c, fuente: 'cache' });
    var t = token();
    if (!t) return Promise.resolve({ apps: RESPALDO, fuente: 'respaldo' });
    if (pidiendo) return pidiendo;
    pidiendo = fetch(GATEWAY, {
      method: 'POST', credentials: 'omit', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'portal.apps', token: t })
    }).then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.ok || !Array.isArray(j.data)) throw new Error('sin datos');
        var apps = j.data.filter(function (a) { return a.nivel; });
        guardaCache(apps);
        return { apps: apps, fuente: 'gateway' };
      })
      .catch(function () { return { apps: RESPALDO, fuente: 'respaldo' }; })
      .then(function (r) { pidiendo = null; return r; });
    return pidiendo;
  }

  /* ── Tema: sigue al de la app ───────────────────────────────────── */
  function oscuro() {
    var h = document.documentElement;
    var t = h.getAttribute('data-tema') || h.getAttribute('data-theme');
    if (t === 'oscuro' || t === 'dark') return true;
    if (t === 'claro' || t === 'light') return false;
    return !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  }

  /* ── Estilos (dentro del Shadow DOM) ────────────────────────────── */
  var CSS = '' +
':host{all:initial}' +
'*{box-sizing:border-box}' +
'.raiz{--v9:#33236B;--v7:#5B3EAD;--v5:#7B5FC7;--v3:#A98FE0;--lav:#D9CBFA;' +
  '--fondo:rgba(255,255,255,.86);--fondo-2:#F7F6FB;--borde:rgba(91,62,173,.16);--txt:#1C1B22;--txt-2:#6E6980;--txt-3:#9A95AA;' +
  '--hover:rgba(123,95,199,.08);--sombra:0 24px 60px -18px rgba(51,35,107,.38),0 2px 8px rgba(28,27,34,.08);' +
  'font-family:var(--zx-texto,Inter),system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--txt);-webkit-font-smoothing:antialiased}' +
'.raiz.os{--fondo:rgba(18,14,30,.84);--fondo-2:rgba(255,255,255,.04);--borde:rgba(217,203,250,.14);--txt:#F1EDFB;--txt-2:#B3ABCB;--txt-3:#7E7796;' +
  '--hover:rgba(217,203,250,.07);--sombra:0 28px 70px -20px rgba(0,0,0,.75),0 0 0 .5px rgba(217,203,250,.08)}' +

/* Botón flotante */
'.fab{position:fixed;right:22px;bottom:var(--abajo);z-index:45;width:54px;height:54px;border-radius:50%;border:0;padding:0;cursor:pointer;' +
  'display:grid;place-items:center;color:#fff;' +
  'background:radial-gradient(120% 120% at 25% 15%,#9C84E0 0%,#6B51B8 38%,#33236B 100%);' +
  'box-shadow:0 14px 32px -10px rgba(51,35,107,.7),0 2px 6px rgba(28,27,34,.18),inset 0 1px 0 rgba(255,255,255,.35),inset 0 -2px 6px rgba(0,0,0,.25);' +
  'transition:transform .22s cubic-bezier(.22,.61,.36,1),box-shadow .22s,opacity .25s;opacity:0;transform:scale(.6) translateY(10px);pointer-events:none}' +
'.fab.ver{opacity:1;transform:none;pointer-events:auto}' +
'.fab::before{content:"";position:absolute;inset:-3px;border-radius:50%;padding:1.5px;' +
  'background:conic-gradient(from 210deg,#F2ECFD,#7F62C4,#BEAEE3,#8F75CC,#D6CAEF,#8468C7,#F2ECFD);' +
  '-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;opacity:.9}' +
'.fab:hover{transform:translateY(-2px) scale(1.04);box-shadow:0 20px 40px -12px rgba(51,35,107,.8),0 2px 6px rgba(28,27,34,.2),inset 0 1px 0 rgba(255,255,255,.4)}' +
'.fab:active{transform:scale(.96)}' +
'.fab:focus-visible{outline:2px solid var(--v3);outline-offset:4px}' +
'.fab .i{transition:transform .3s cubic-bezier(.22,.61,.36,1),opacity .2s;position:absolute;display:grid}' +
'.fab .x{opacity:0;transform:rotate(-90deg) scale(.6)}' +
'.abierto .fab .g{opacity:0;transform:rotate(90deg) scale(.6)}' +
'.abierto .fab .x{opacity:1;transform:none}' +

/* Velo */
'.velo{position:fixed;inset:0;z-index:2147481999;background:rgba(10,7,20,.18);opacity:0;pointer-events:none;transition:opacity .25s}' +
'.abierto .velo{opacity:1;pointer-events:auto}' +
'.abierto .fab{z-index:2147482001}' +

/* Panel */
'.panel{position:fixed;right:22px;bottom:calc(var(--abajo) + 68px);z-index:2147482000;width:340px;max-height:min(560px,calc(100vh - var(--abajo) - 100px));' +
  'display:flex;flex-direction:column;border-radius:20px;background:var(--fondo);border:.5px solid var(--borde);box-shadow:var(--sombra);' +
  '-webkit-backdrop-filter:blur(22px) saturate(1.6);backdrop-filter:blur(22px) saturate(1.6);overflow:hidden;' +
  'transform-origin:calc(100% - 27px) calc(100% + 40px);opacity:0;transform:translateY(10px) scale(.96);pointer-events:none;' +
  'transition:opacity .2s,transform .28s cubic-bezier(.22,.61,.36,1)}' +
'.abierto .panel{opacity:1;transform:none;pointer-events:auto}' +
'.cab{padding:16px 18px 12px;display:flex;align-items:flex-end;gap:10px;border-bottom:.5px solid var(--borde)}' +
'.ceja{font-family:var(--zx-mono,"JetBrains Mono"),ui-monospace,monospace;font-size:9.5px;letter-spacing:.24em;text-transform:uppercase;color:var(--v5)}' +
'.os .ceja{color:var(--v3)}' +
'.tit{font-family:var(--zx-display,"Space Grotesk"),system-ui,sans-serif;font-size:17px;font-weight:600;letter-spacing:-.01em;margin-top:3px}' +
'.quien{margin-left:auto;font-size:10.5px;color:var(--txt-3);text-align:right;max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
'.lista{list-style:none;margin:0;padding:8px;overflow-y:auto}' +
'.app{display:flex;align-items:center;gap:12px;width:100%;padding:9px 10px;border-radius:13px;text-decoration:none;color:inherit;' +
  'transition:background .15s,transform .15s;outline:none}' +
'.app:hover,.app:focus-visible{background:var(--hover)}' +
'.app:active{transform:scale(.985)}' +
'.anillo{flex:none;width:38px;height:38px;border-radius:11px;display:grid;place-items:center;color:var(--v7);' +
  'background:linear-gradient(145deg,rgba(123,95,199,.14),rgba(123,95,199,.04));box-shadow:inset 0 0 0 .5px rgba(123,95,199,.28)}' +
'.os .anillo{color:var(--lav);background:linear-gradient(145deg,rgba(217,203,250,.14),rgba(217,203,250,.03));box-shadow:inset 0 0 0 .5px rgba(217,203,250,.22)}' +
'.txt{min-width:0;flex:1}' +
'.nom{font-size:13.5px;font-weight:600;line-height:1.2}' +
'.des{font-size:11.5px;color:var(--txt-2);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
'.flecha{flex:none;color:var(--txt-3);opacity:0;transform:translateX(-4px);transition:opacity .15s,transform .15s}' +
'.app:hover .flecha,.app:focus-visible .flecha{opacity:1;transform:none}' +
'.aqui{cursor:default}' +
'.aqui .anillo{color:#fff;background:radial-gradient(120% 120% at 25% 15%,#9C84E0,#6B51B8 45%,#33236B);box-shadow:0 6px 14px -6px rgba(51,35,107,.6)}' +
'.aqui:hover{background:transparent}' +
'.pill{flex:none;font-family:var(--zx-mono,"JetBrains Mono"),ui-monospace,monospace;font-size:9px;letter-spacing:.12em;text-transform:uppercase;' +
  'padding:4px 7px;border-radius:99px;color:var(--v7);background:rgba(123,95,199,.12)}' +
'.os .pill{color:var(--lav);background:rgba(217,203,250,.12)}' +
'.sep{height:.5px;background:var(--borde);margin:6px 10px}' +
'.pie{display:flex;align-items:center;gap:8px;padding:10px 18px 12px;border-top:.5px solid var(--borde);font-size:10.5px;color:var(--txt-3)}' +
'.pie kbd{font-family:var(--zx-mono,"JetBrains Mono"),ui-monospace,monospace;font-size:9.5px;padding:2px 5px;border-radius:5px;border:.5px solid var(--borde);background:var(--fondo-2)}' +
'.cargando{padding:22px;text-align:center;font-size:12px;color:var(--txt-3)}' +
'@keyframes entra{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}' +
'.abierto .lista li{animation:entra .32s cubic-bezier(.22,.61,.36,1) both}' +

/* Celular: hoja inferior a todo lo ancho */
'@media (max-width:560px){' +
  '.fab{right:16px;width:50px;height:50px}' +
  '.panel{left:10px;right:10px;width:auto;bottom:calc(var(--abajo) + 62px);border-radius:22px}' +
'}' +
'@media (hover:none){.pie{display:none}}' +
'@media (prefers-reduced-motion:reduce){.fab,.panel,.fab .i,.abierto .lista li{transition:none;animation:none}}' +
'@media print{.raiz{display:none}}';

  /* ── Construcción ───────────────────────────────────────────────── */
  var host, raiz, fab, panel, lista, quienEl, abierto = false;

  function montar() {
    host = document.createElement('div');
    host.id = 'zorvix-nav';
    host.setAttribute('data-html2canvas-ignore', '');
    var sr = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
    sr.innerHTML =
      '<style>' + CSS + '</style>' +
      '<div class="raiz" style="--abajo:' + ABAJO + 'px">' +
        '<div class="velo"></div>' +
        '<div class="panel" role="dialog" aria-modal="false" aria-label="Ir a otra app de Zorvix">' +
          '<div class="cab"><div><div class="ceja">Zorvix</div><div class="tit">Ir a otra app</div></div>' +
          '<div class="quien"></div></div>' +
          '<ul class="lista"></ul>' +
          '<div class="pie"><span><kbd>Alt</kbd> + <kbd>Z</kbd> abre y cierra</span><span style="margin-left:auto"><kbd>Esc</kbd> cierra</span></div>' +
        '</div>' +
        '<button class="fab" type="button" aria-label="Ir a otra app de Zorvix" aria-expanded="false" title="Ir a otra app">' +
          '<span class="i g">' + svg('portal', 21) + '</span>' +
          '<span class="i x"><svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></span>' +
        '</button>' +
      '</div>';
    raiz = sr.querySelector('.raiz');
    fab = sr.querySelector('.fab');
    panel = sr.querySelector('.panel');
    lista = sr.querySelector('.lista');
    quienEl = sr.querySelector('.quien');
    document.body.appendChild(host);

    fab.addEventListener('click', function () { abierto ? cerrar() : abrir(); });
    sr.querySelector('.velo').addEventListener('click', cerrar);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && abierto) { e.stopPropagation(); cerrar(); fab.focus(); }
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyZ') && fab.classList.contains('ver')) {
        e.preventDefault(); abierto ? cerrar() : abrir();
      }
    }, true);
    lista.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      var as = [].slice.call(lista.querySelectorAll('a.app'));
      var i = as.indexOf((host.shadowRoot || document).activeElement);
      e.preventDefault();
      var n = e.key === 'ArrowDown' ? Math.min(as.length - 1, i + 1) : Math.max(0, i - 1);
      if (as[n]) as[n].focus();
    });

    vigila();
    setInterval(vigila, 1200);
  }

  function aqui(url) {
    try {
      var u = new URL(url, RAIZ);
      if (u.origin !== location.origin) return false;
      if (u.pathname === RAIZ.pathname) return false;          // el portal nunca es "aquí" dentro de un módulo
      return location.pathname.indexOf(u.pathname) === 0;
    } catch (e) { return false; }
  }

  function fila(a, i) {
    var k = clave(a.url), href = new URL(a.url, RAIZ).href, yaAqui = aqui(a.url);
    var d = 'style="animation-delay:' + (40 + i * 28) + 'ms"';
    if (yaAqui) {
      return '<li ' + d + '><div class="app aqui" aria-current="page"><span class="anillo">' + svg(k) + '</span>' +
        '<span class="txt"><div class="nom">' + esc(a.nombre) + '</div><div class="des">' + esc(a.descripcion || '') + '</div></span>' +
        '<span class="pill">Aquí</span></div></li>';
    }
    return '<li ' + d + '><a class="app" href="' + esc(href) + '"><span class="anillo">' + svg(k) + '</span>' +
      '<span class="txt"><div class="nom">' + esc(a.nombre) + '</div><div class="des">' + esc(a.descripcion || '') + '</div></span>' +
      '<span class="flecha"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></span></a></li>';
  }

  function pinta(apps) {
    var portal = { url: './', nombre: 'Portal', descripcion: 'Todas las apps de Zorvix' };
    var html = apps.map(function (a, i) { return fila(a, i); }).join('');
    html += '<li class="sep" aria-hidden="true"></li>' + fila(portal, apps.length);
    lista.innerHTML = html;
  }


  function abrir() {
    abierto = true;
    raiz.classList.toggle('os', oscuro());
    raiz.classList.add('abierto');
    fab.setAttribute('aria-expanded', 'true');
    quienEl.textContent = nombreQuien();
    var c = leeCache();
    if (c) pinta(c); else lista.innerHTML = '<li class="cargando">Cargando tus apps…</li>';
    obtenApps().then(function (r) {
      if (!abierto) return;
      pinta(r.apps);
      var primero = lista.querySelector('a.app');
      if (primero && document.activeElement === host) primero.focus();
    });
  }

  function cerrar() {
    abierto = false;
    raiz.classList.remove('abierto');
    fab.setAttribute('aria-expanded', 'false');
  }

  /* Aparece sólo con sesión iniciada; desaparece al cerrar sesión. Si las
     apps permitidas no dan para navegar (un médico con una sola puerta),
     tampoco aparece. */
  var ultimo = null;
  function vigila() {
    var ok = conSesion();
    if (ok === ultimo) return;
    ultimo = ok;
    if (!ok) { cerrar(); fab.classList.remove('ver'); return; }
    obtenApps().then(function (r) {
      var otras = r.apps.filter(function (a) { return !aqui(a.url); });
      var ver = conSesion() && (r.fuente === 'respaldo' || otras.length >= 1);
      fab.classList.toggle('ver', ver);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montar);
  else montar();
})();
