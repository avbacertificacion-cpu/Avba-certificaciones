/**
 * AVBA — Utilidades compartidas
 */

/* ══════════════════════════════════════════
   VALIDACIÓN MATEMÁTICA DE CURP
   Algoritmo oficial RENAPO (dígito verificador)
══════════════════════════════════════════ */

const CURP_TABLA = '0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';

/**
 * Valida la CURP: formato + dígito verificador matemático.
 * @param {string} curp
 * @returns {{ valida: boolean, error?: string }}
 */
function validarCURPCompleta(curp) {
  curp = (curp || '').toUpperCase().trim();

  if (curp.length !== 18) {
    return { valida: false, error: 'La CURP debe tener exactamente 18 caracteres.' };
  }

  if (!/^[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d$/.test(curp)) {
    return { valida: false, error: 'El formato de la CURP no es válido.' };
  }

  // Calcular dígito verificador (posiciones 0–16)
  let suma = 0;
  for (let i = 0; i < 17; i++) {
    const val = CURP_TABLA.indexOf(curp[i]);
    if (val < 0) return { valida: false, error: 'Carácter no reconocido en la CURP.' };
    suma += val * (18 - i);
  }
  const digitoEsperado = (10 - (suma % 10)) % 10;
  const digitoReal = parseInt(curp[17], 10);

  if (digitoEsperado !== digitoReal) {
    return {
      valida: false,
      error: `CURP inválida: el dígito verificador no corresponde (esperado ${digitoEsperado}).`
    };
  }

  return { valida: true };
}

/* ══════════════════════════════════════════
   BÚSQUEDA DE EMPRESA (autocomplete)
   Uso: empresaSearch(inputEl, hiddenEl, options)
══════════════════════════════════════════ */

/**
 * Inicializa el autocomplete de empresa en un campo de texto.
 * @param {HTMLInputElement} inputEl   - Input de texto visible
 * @param {HTMLInputElement} hiddenEl  - Input oculto que guarda primera_parte (ID 5 dígitos)
 * @param {object}           opts
 *   opts.token        {string}   - Token de sesión para la API
 *   opts.apiUrl       {string}   - URL base de la API (default 'api/index.php')
 *   opts.onSelect     {Function} - Callback(empresa) cuando el usuario selecciona
 *   opts.dropdownId   {string}   - ID del div dropdown a crear/usar
 *   opts.textoSinCoincidencias {string} - Aviso cuando no hay empresas con ese nombre
 *                                  (pnd.html pide confirmar el alta en lugar de crearla)
 */
function initEmpresaSearch(inputEl, hiddenEl, opts = {}) {
  const apiUrl    = opts.apiUrl || 'api/index.php';
  const token     = () => opts.token || (JSON.parse(localStorage.getItem('avba_session') || '{}').token || '');
  let timer       = null;
  let dropdown    = null;

  // Crear dropdown si no existe
  const dropId = opts.dropdownId || ('emp-drop-' + Math.random().toString(36).slice(2, 7));
  dropdown = document.getElementById(dropId);
  if (!dropdown) {
    dropdown = document.createElement('div');
    dropdown.id = dropId;
    // Aspecto de la capa común (css/avba-ui.css). Cada variable trae su valor
    // de respaldo: la lista se ve igual en las pantallas que no enlazan la capa.
    dropdown.style.cssText = [
      'position:absolute','z-index:9999','background:var(--avba-superficie, #fff)',
      'border:1px solid var(--avba-borde-fuerte, #c5d0dd)','border-radius:var(--avba-radio-sm, 8px)',
      'box-shadow:var(--avba-sombra-2, 0 8px 24px rgba(11,37,69,.14))',
      'max-height:240px','overflow-y:auto','-webkit-overflow-scrolling:touch','overscroll-behavior:contain',
      'display:none','width:100%','margin-top:4px','padding:4px 0','text-align:left',
      'font-family:var(--avba-fuente, inherit)'
    ].join(';');
    // Wrap input in relative container if needed
    const wrap = inputEl.parentElement;
    const wrapStyle = getComputedStyle(wrap).position;
    if (wrapStyle === 'static') wrap.style.position = 'relative';
    wrap.appendChild(dropdown);
  }

  // Lista con teclado (patrón «combobox» de ARIA): flechas para recorrer las
  // empresas, Enter para elegir la marcada y Escape para cerrar la lista. Antes
  // sólo se podía elegir con el mouse o el dedo: con el teclado el ID de la
  // empresa quedaba vacío. El lector de pantalla anuncia la opción marcada.
  dropdown.setAttribute('role', 'listbox');
  dropdown.setAttribute('aria-label', 'Empresas encontradas');
  inputEl.setAttribute('role', 'combobox');
  inputEl.setAttribute('aria-autocomplete', 'list');
  inputEl.setAttribute('aria-controls', dropId);
  inputEl.setAttribute('aria-expanded', 'false');

  let opciones = [];      // [{ emp, el }] de la lista abierta
  let activa   = -1;      // índice de la opción marcada con el teclado (o el puntero)

  // Renglones de 44 px en pantallas táctiles (DISENO §6.4); 40 px con mouse.
  function altoRenglon() {
    try { return window.matchMedia && window.matchMedia('(pointer: coarse)').matches ? 44 : 40; }
    catch (e) { return 40; }
  }

  function marcar(i) {
    if (activa >= 0 && opciones[activa]) {
      opciones[activa].el.style.background = '';
      opciones[activa].el.setAttribute('aria-selected', 'false');
    }
    activa = (i >= 0 && i < opciones.length) ? i : -1;
    if (activa < 0) { inputEl.removeAttribute('aria-activedescendant'); return; }
    const el = opciones[activa].el;
    el.style.background = 'var(--avba-azul-claro, #e8f1fb)';
    el.setAttribute('aria-selected', 'true');
    inputEl.setAttribute('aria-activedescendant', el.id);
    // Que la opción marcada se vea dentro de la lista (sin mover la página).
    // La primera y la última llegan al borde, con el relleno de la lista incluido.
    const arriba = activa === 0 ? 0 : el.offsetTop;
    const abajo = activa === opciones.length - 1 ? dropdown.scrollHeight : el.offsetTop + el.offsetHeight;
    if (arriba < dropdown.scrollTop) dropdown.scrollTop = arriba;
    else if (abajo > dropdown.scrollTop + dropdown.clientHeight) dropdown.scrollTop = abajo - dropdown.clientHeight;
  }

  function cerrarDropdown() {
    dropdown.style.display = 'none';
    dropdown.innerHTML = '';
    opciones = [];
    activa = -1;
    inputEl.setAttribute('aria-expanded', 'false');
    inputEl.removeAttribute('aria-activedescendant');
  }

  function seleccionar(empresa) {
    inputEl.value  = empresa.nombre_cliente;
    hiddenEl.value = empresa.primera_parte || '';
    cerrarDropdown();
    if (opts.onSelect) opts.onSelect(empresa);
  }

  function renderDropdown(resultados) {
    dropdown.innerHTML = '';
    opciones = [];
    activa = -1;
    inputEl.removeAttribute('aria-activedescendant');
    if (!resultados.length) {
      dropdown.innerHTML = '<div role="option" aria-disabled="true" aria-selected="false" style="padding:10px 14px;font-size:13px;line-height:1.4;color:var(--avba-texto-sub, #475569)">'
        + escHtmlUtil(opts.textoSinCoincidencias || 'Sin coincidencias — se creará empresa nueva') + '</div>';
      dropdown.style.display = 'block';
      inputEl.setAttribute('aria-expanded', 'true');
      return;
    }
    const alto = altoRenglon();
    resultados.forEach((emp, i) => {
      const item = document.createElement('div');
      item.id = dropId + '-op-' + i;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', 'false');
      item.style.cssText = 'display:flex;align-items:center;min-height:' + alto + 'px;padding:8px 14px;cursor:pointer;'
        + 'font-size:13.5px;line-height:1.35;border-bottom:1px solid var(--avba-borde-suave, #e9eef4)';
      item.innerHTML = `<strong style="flex:1 1 auto;min-width:0;font-weight:600;color:var(--avba-texto, #14213d);overflow-wrap:anywhere;word-break:break-word">${escHtmlUtil(emp.nombre_cliente)}</strong>
        <span style="flex:none;margin-left:10px;padding:1px 8px;border-radius:999px;background:var(--avba-superficie-3, #eef2f7);font-size:11.5px;font-weight:600;color:var(--avba-texto-hint, #5b6576);white-space:nowrap">ID ${escHtmlUtil(emp.primera_parte)}</span>`;
      item.addEventListener('mousedown', e => { e.preventDefault(); seleccionar(emp); });
      item.addEventListener('mouseover', () => marcar(i));
      item.addEventListener('mouseout',  () => { if (activa === i) marcar(-1); });
      dropdown.appendChild(item);
      opciones.push({ emp: emp, el: item });
    });
    dropdown.style.display = 'block';
    inputEl.setAttribute('aria-expanded', 'true');
  }

  async function buscar(q) {
    if (q.length < 2) { cerrarDropdown(); hiddenEl.value = ''; return; }
    try {
      const res = await fetch(`${apiUrl}?action=BUSCAR_CLIENTE&q=${encodeURIComponent(q)}`, {
        headers: { 'X-Token': token() }
      });
      const data = await res.json();
      if (data.status === 'success') renderDropdown(data.clientes || []);
    } catch(e) { cerrarDropdown(); }
  }

  inputEl.addEventListener('input', () => {
    hiddenEl.value = ''; // reset ID cuando el usuario escribe
    clearTimeout(timer);
    timer = setTimeout(() => buscar(inputEl.value.trim()), 280);
  });

  inputEl.addEventListener('keydown', e => {
    if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
    const abierta = dropdown.style.display === 'block';
    const k = e.key;
    if (k === 'ArrowDown' || k === 'Down') {
      e.preventDefault();
      if (!abierta) {                       // abre la lista otra vez con lo escrito
        const q = inputEl.value.trim();
        if (q.length >= 2) buscar(q);
        return;
      }
      if (opciones.length) marcar(activa < opciones.length - 1 ? activa + 1 : 0);
    } else if (k === 'ArrowUp' || k === 'Up') {
      if (!abierta || !opciones.length) return;
      e.preventDefault();
      marcar(activa > 0 ? activa - 1 : opciones.length - 1);
    } else if (k === 'Enter') {
      // Sólo si hay una empresa marcada: si no, Enter hace lo de siempre.
      if (abierta && activa >= 0 && opciones[activa]) {
        e.preventDefault();
        seleccionar(opciones[activa].emp);
      }
    } else if (k === 'Escape' || k === 'Esc') {
      // Cierra sólo la lista; preventDefault avisa a js/movil.js que la tecla
      // ya se usó, para que no cierre también la ventana donde está el campo.
      if (abierta) { e.preventDefault(); cerrarDropdown(); }
    }
  });

  inputEl.addEventListener('blur', () => {
    setTimeout(cerrarDropdown, 180);
  });

  inputEl.addEventListener('focus', () => {
    if (inputEl.value.trim().length >= 2) buscar(inputEl.value.trim());
  });
}

/* Escapa texto para HTML, también dentro de atributos (comillas incluidas). */
function escHtmlUtil(s) {
  return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
