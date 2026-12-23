let session, content, sha, schema, busy = false, previewSelection = null, activeEditorPlacement = null;
const previewOriginals = new WeakMap();
const previewHrefOriginals = new WeakMap();
const visualDocs = new WeakSet();
const draftImageURLs = new Map();
const status = document.querySelector('#status');
const previewFrame = document.querySelector('#site-preview');
const previewTarget = document.querySelector('#preview-target');
const visualControls = document.querySelector('#visual-controls');
function report(message, error = false) { status.textContent = message; status.classList.toggle('error', error); }
function selectPreviewTarget(selector, label, id = '') {
  previewSelection = { selector, label, id };
  highlightPreviewTarget();
}
function restoreActiveEditor() {
  if (!activeEditorPlacement) return;
  const { node, parent, next } = activeEditorPlacement;
  if (next?.parentNode === parent) parent.insertBefore(node, next);
  else parent.append(node);
  activeEditorPlacement = null;
}
function editorNodeFor(id) {
  if (activeEditorPlacement?.id === id) return activeEditorPlacement.node;
  if (['shows', 'flyer', 'tour-title'].includes(id)) return document.querySelector('#shows-section');
  const field = document.querySelector(`#fields [data-preview-id="${id}"]`);
  if (/^member-\d+-(?:photo|frame-\d+)$/.test(id)) return field?.closest('.member-visual-editor-card') || field;
  return field?.closest('.gallery-editor-card') || field;
}
function selectVisualEditor(id) {
  const label = id === 'shows' ? 'Próximos shows' : schema.fields.find(field => field.id === id)?.label;
  const node = editorNodeFor(id);
  if (!node || !label) return;
  if (activeEditorPlacement?.node !== node) {
    restoreActiveEditor();
    activeEditorPlacement = { id, node, parent: node.parentNode, next: node.nextSibling };
    visualControls.replaceChildren(node);
  }
  const details = node.matches('details') ? node : node.querySelector('details');
  if (details) details.open = true;
  const memberAssets = id.match(/^member-(\d+)-(?:photo|frame-\d+)$/);
  const memberNames = { '1':'Silver', '2':'Irving', '3':'Sater', '4':'KBTO' };
  document.querySelector('#selected-module').textContent = memberAssets ? `${memberNames[memberAssets[1]]} · fotos y animación` : label;
  document.querySelector('#selected-hint').textContent = id === 'shows'
    ? 'Edita una fecha; el próximo show del inicio se calculará desde esta lista.'
    : 'Los cambios aparecen en esta vista previa mientras editas. Pulsa “Guardar y publicar” para aplicarlos al sitio.';
  const input = node.querySelector('textarea, input:not([type=checkbox]):not([type=file]), button');
  if (input && input.tagName !== 'BUTTON') input.focus({ preventScroll: true });
}
function selectFromVisualPage(id) {
  if (id === 'shows') {
    selectPreviewTarget('.tour-list', 'Próximos shows', id);
  } else {
    const spec = schema.fields.find(field => field.id === id);
    if (!spec) return;
    selectPreviewTarget(spec.selector, spec.label, id);
  }
  selectVisualEditor(id);
}
function nearestEditableSpec(target) {
  let best = null;
  for (const spec of schema.fields.filter(field => !['page-title', 'favicon'].includes(field.id))) {
    let element;
    try { element = target.closest(spec.selector); } catch { continue; }
    if (!element) continue;
    let distance = 0, current = target;
    while (current && current !== element) { current = current.parentElement; distance++; }
    if (!best || distance < best.distance) best = { spec, distance };
  }
  return best?.spec || null;
}
function installVisualEditTargets() {
  const doc = previewFrame.contentDocument;
  if (!doc || !schema) return;
  let style = doc.querySelector('#admin-visual-editor-style');
  if (!style) {
    style = doc.createElement('style'); style.id = 'admin-visual-editor-style';
    style.textContent = '.cover:after,.gig svg,.front{pointer-events:none}.front>* , .gig img,.festival img{pointer-events:auto!important}.tape span{animation-play-state:paused!important}.admin-editable-target{cursor:crosshair!important;outline:2px dashed transparent!important;outline-offset:4px!important;transition:outline-color .15s,box-shadow .15s}.admin-editable-target:hover{outline-color:#67f542!important;box-shadow:0 0 0 4px #67f54255!important}.admin-preview-highlight{outline:4px solid #67f542!important;outline-offset:5px!important;box-shadow:0 0 0 8px #67f54266!important;position:relative!important;z-index:20!important;animation:adminPreviewPulse 1.1s ease-in-out infinite alternate!important}.member-link{pointer-events:none!important}.hero-mascot,.lineup-mascot,.tour-mascot,.music-mascot,.gallery-mascot,.story-mark .module-mascot,.member-photo img{pointer-events:auto!important;cursor:crosshair!important}@keyframes adminPreviewPulse{from{outline-color:#67f542;box-shadow:0 0 0 4px #67f54233}to{outline-color:#efffe9;box-shadow:0 0 0 9px #67f54288}}';
    doc.head.append(style);
  }
  for (const spec of schema.fields.filter(field => !['page-title', 'favicon'].includes(field.id))) {
    doc.querySelectorAll(spec.selector).forEach(element => element.classList.add('admin-editable-target'));
  }
  doc.querySelectorAll('.tour-date, .next-show, .tour-list').forEach(element => element.classList.add('admin-editable-target'));
  if (visualDocs.has(doc)) return;
  visualDocs.add(doc);
  doc.addEventListener('click', event => {
    const target = event.target?.nodeType === 1 ? event.target : event.target?.parentElement;
    if (!target) return;
    if (calibrationController && !calibrationController.signal.aborted && target.matches('.tour-poster img')) return;
    if (target.closest('[data-language-toggle]')) {
      queueMicrotask(() => refreshPreviewDraft());
      return;
    }
    const spec = nearestEditableSpec(target);
    const showTarget = target.closest('.tour-date, .tour-list, .next-show');
    if (!spec && !showTarget) return;
    event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
    selectFromVisualPage(spec?.id || 'shows');
  }, true);
}
function rememberPreviewOriginal(element, read, restore) {
  if (!previewOriginals.has(element)) previewOriginals.set(element, { value: read(), restore });
  return previewOriginals.get(element);
}
function getDraftShows() {
  return [...document.querySelectorAll('.show-row')].map(row => Object.fromEntries(
    [...row.querySelectorAll('input')].map(field => [field.dataset.showField, field.value.trim()])
  ));
}
function setPreviewText(element, value) {
  const lines = value.split(/\r?\n/);
  if (element.matches('.story-mark blockquote')) {
    const emphasis = docElement(element.ownerDocument, 'em');
    emphasis.textContent = lines[1] || '';
    element.replaceChildren(docElement(element.ownerDocument, '#text', lines[0] || ''), docElement(element.ownerDocument, 'br'), emphasis, docElement(element.ownerDocument, 'br'), docElement(element.ownerDocument, '#text', lines.slice(2).join(' ')));
    return;
  }
  const accent = element.matches('.section-head h2') ? element.querySelector(':scope > span') : null;
  if (accent) {
    const words = value.trim().split(/\s+/).filter(Boolean);
    accent.textContent = words.pop() || '';
    element.replaceChildren(docElement(element.ownerDocument, '#text', words.length ? `${words.join(' ')} ` : ''), accent);
    return;
  }
  const bold = element.querySelector(':scope > strong');
  const emphasizedPhrase = value.match(/Vans Warped Tour (?:en |in )Long Beach, California/i)?.[0];
  if (bold && emphasizedPhrase) {
    const start = value.indexOf(emphasizedPhrase); bold.textContent = emphasizedPhrase;
    element.replaceChildren(docElement(element.ownerDocument, '#text', value.slice(0, start)), bold, docElement(element.ownerDocument, '#text', value.slice(start + emphasizedPhrase.length)));
    return;
  }
  if (element.matches('.milestone')) {
    const [lead, ...tail] = value.split(' — ');
    const accentNode = element.querySelector(':scope > span');
    if (accentNode) accentNode.textContent = lead || '';
    element.replaceChildren(...(accentNode ? [accentNode, docElement(element.ownerDocument, '#text', tail.length ? ` — ${tail.join(' — ')}` : '')] : [docElement(element.ownerDocument, '#text', value)]));
    return;
  }
  if (element.children.length && element.querySelector(':scope > br')) {
    element.replaceChildren(...lines.flatMap((line, index) => index ? [docElement(element.ownerDocument, 'br'), docElement(element.ownerDocument, '#text', line)] : [docElement(element.ownerDocument, '#text', line)]));
    return;
  }
  element.textContent = value;
}
function docElement(doc, tag, value = '') {
  const node = tag === '#text' ? doc.createTextNode(value) : doc.createElement(tag);
  return node;
}
function rememberPreviewHref(element) {
  if (!previewHrefOriginals.has(element)) previewHrefOriginals.set(element, element.getAttribute('href'));
  return previewHrefOriginals.get(element);
}
function previewAnchorElement(element) {
  return element.matches('a[href]') ? element : element.querySelector('a[href]');
}
function previewImageURL(path) {
  if (path.startsWith('/')) return path;
  if (/^https?:|^blob:/.test(path)) return path;
  return draftImageURLs.get(path) || `https://raw.githubusercontent.com/rola45/mutantbeans/main/${path.split('/').map(encodeURIComponent).join('/')}`;
}
async function refreshPreviewDraft() {
  try {
    const win = previewFrame.contentWindow, doc = previewFrame.contentDocument;
    if (!win || !doc) return;
    await win.mutantContentReady;
    const language = doc.documentElement.lang === 'es' ? 'es' : 'en';
    for (const spec of schema.fields) {
      const field = content.fields.find(value => value.id === spec.id);
      if (!field) continue;
      for (const element of doc.querySelectorAll(spec.selector)) {
      if (field.type === 'text' || field.type === 'anchor') {
        const original = rememberPreviewOriginal(element, () => element.innerHTML, value => { element.innerHTML = value; });
        if (field.enabled) setPreviewText(element, field[language]);
        else original.restore(original.value);
        if (field.type === 'anchor') {
          const anchor = previewAnchorElement(element);
          if (anchor) {
            const originalHref = rememberPreviewHref(anchor);
            if (field.enabled) anchor.setAttribute('href', field.value);
            else if (originalHref) anchor.setAttribute('href', originalHref);
          }
        }
      } else if (field.type === 'link') {
        const anchor = previewAnchorElement(element);
        if (anchor) {
          const originalHref = rememberPreviewHref(anchor);
          if (field.enabled) anchor.setAttribute('href', field.value);
          else if (originalHref) anchor.setAttribute('href', originalHref);
        }
      } else if (element.tagName === 'LINK' && element.id === 'site-favicon') {
        const original = rememberPreviewOriginal(element, () => ({ href: element.getAttribute('href'), type: element.getAttribute('type') }), value => { element.setAttribute('href', value.href); if (value.type) element.setAttribute('type', value.type); });
        const path = field.enabled ? field.value : original.value.href;
        element.setAttribute('href', path);
        element.setAttribute('type', path.toLowerCase().endsWith('.svg') ? 'image/svg+xml' : path.toLowerCase().endsWith('.webp') ? 'image/webp' : path.toLowerCase().endsWith('.jpg') || path.toLowerCase().endsWith('.jpeg') ? 'image/jpeg' : 'image/png');
      } else {
        const link = element.closest('.gallery-tile, .tour-poster');
        const original = rememberPreviewOriginal(element, () => ({ src: element.getAttribute('src'), link, href: link?.getAttribute('href') }), value => { if (value.src) element.setAttribute('src', value.src); if (value.link && value.href) value.link.setAttribute('href', value.href); });
        const path = field.enabled ? field.value : original.value.src;
        if (path) element.setAttribute('src', previewImageURL(path));
        if (field.enabled && link?.classList.contains('gallery-tile')) link.setAttribute('href', `https://mutantbeans.com/${field.value}`);
        else if (link && original.value.href) link.setAttribute('href', original.value.href);
      }
    }
    }
    const flyer = content.fields.find(field => field.id === 'flyer');
    win.mutantPreviewFlyer = flyer?.enabled ? flyer.value : '';
    win.mutantPreviewFlyerCalibration = content.flyerCalibration;
    renderFlyerGuides(doc);
    const showsList = doc.querySelector('.tour-list');
    if (showsList) {
      const original = rememberPreviewOriginal(showsList, () => showsList.innerHTML, value => { showsList.innerHTML = value; });
      const useDraft = document.querySelector('#shows-enabled').checked;
      if (!useDraft) original.restore(original.value);
      else {
        showsList.replaceChildren();
        for (const show of getDraftShows().filter(value => value.date && value.venue && value.city).sort((a, b) => a.date.localeCompare(b.date))) {
          const article = doc.createElement('article'); article.className = 'tour-date';
          const time = doc.createElement('time'); time.dateTime = show.date;
          time.textContent = new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'es-MX', { day: '2-digit', month: 'short' }).format(new Date(show.date + 'T12:00:00')).toUpperCase();
          const venue = doc.createElement('strong'); venue.textContent = show.venue;
          const city = doc.createElement('span'); city.textContent = show.city;
          const actions = doc.createElement('div'); actions.className = 'tour-actions';
          const map = doc.createElement('a'); map.className = 'tour-map'; map.href = previewShowLink(show.mapUrl) || 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(show.venue + ', ' + show.city); map.textContent = language === 'en' ? 'Open map ↗' : 'Abrir mapa ↗'; map.target = '_blank'; map.rel = 'noopener noreferrer';
          const contact = doc.createElement('a'); contact.className = 'tour-contact-link'; contact.href = 'https://www.instagram.com/mutantbeans/'; contact.textContent = language === 'en' ? 'Contact ↗' : 'Contactar ↗'; contact.target = '_blank'; contact.rel = 'noopener noreferrer';
          const mapLabel = content.fields.find(field => field.id === 'tour-map-label');
          const contactLabel = content.fields.find(field => field.id === 'tour-contact-label');
          if (mapLabel?.enabled) map.textContent = mapLabel[language];
          if (contactLabel?.enabled) {
            contact.textContent = contactLabel[language];
            contact.href = contactLabel.value;
          }
          actions.append(map, contact);
          for (const [key, es, en] of [['bookingUrl', 'Reserva ↗', 'Booking ↗'], ['ticketUrl', 'Boletos ↗', 'Tickets ↗']]) {
            const href = previewShowLink(show[key]);
            if (!href) continue;
            const link = doc.createElement('a'); link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = language === 'en' ? en : es; actions.append(link);
          }
          article.append(time, venue, city, actions); showsList.append(article);
        }
      }
    }
    previewFrame.contentWindow.mutantSiteContent = { showsEnabled: document.querySelector('#shows-enabled').checked, shows: getDraftShows() };
    previewFrame.contentWindow.dispatchEvent(new previewFrame.contentWindow.Event('mutant:contentupdated'));
    installVisualEditTargets();
    highlightPreviewTarget();
  } catch { previewTarget.textContent = 'No se pudieron aplicar los cambios del borrador a la vista previa.'; }
}
function highlightPreviewTarget() {
  try {
    const doc = previewFrame.contentDocument;
    if (!doc || !previewSelection) return;
    doc.querySelectorAll('.admin-preview-highlight').forEach(element => element.classList.remove('admin-preview-highlight'));
    if (previewSelection.id === 'favicon' || previewSelection.id === 'page-title') {
      previewTarget.textContent = `${previewSelection.label}: se muestra en la pestaña del navegador, no dentro del contenido de la página.`;
      return;
    }
    let style = doc.querySelector('#admin-preview-highlight-style');
    if (!style) {
      style = doc.createElement('style'); style.id = 'admin-preview-highlight-style';
      style.textContent = '.admin-preview-highlight{outline:4px solid #67f542!important;outline-offset:5px!important;box-shadow:0 0 0 8px #67f54266!important;position:relative!important;z-index:20!important;animation:adminPreviewPulse 1.1s ease-in-out infinite alternate!important}@keyframes adminPreviewPulse{from{outline-color:#67f542;box-shadow:0 0 0 4px #67f54233}to{outline-color:#efffe9;box-shadow:0 0 0 9px #67f54288}}';
      doc.head.append(style);
    }
    const element = doc.querySelector(previewSelection.selector);
    if (!element) { previewTarget.textContent = `No se encontró «${previewSelection.label}» en la página actual.`; return; }
    element.classList.add('admin-preview-highlight');
    element.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
    previewTarget.textContent = `Resaltado: ${previewSelection.label}`;
  } catch {
    previewTarget.textContent = 'No se pudo cargar la vista previa. Usa “Ampliar página” para revisarla.';
  }
}
document.querySelector('#preview-open').onclick = async () => {
  const canvas = document.querySelector('.visual-canvas');
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await canvas.requestFullscreen();
  } catch { report('El navegador no pudo ampliar la vista.'); }
};
document.addEventListener('fullscreenchange', () => {
  document.querySelector('#preview-open').textContent = document.fullscreenElement ? 'Salir de pantalla completa' : 'Ampliar página';
});
document.querySelector('#preview-size').addEventListener('change', event => {
  previewFrame.classList.toggle('preview-mobile', event.target.value === 'mobile');
});
document.querySelector('#preview-language').addEventListener('change', event => {
  calibrationController?.abort();
  const path = event.target.value === 'es' ? '/es/' : '/';
  previewFrame.src = path + '?admin-preview=1';
});
previewFrame.addEventListener('load', () => refreshPreviewDraft().then(installVisualEditTargets).then(highlightPreviewTarget));
async function api(path, options = {}) {
  const response = await fetch('/admin/api/' + path, { ...options, headers: { 'X-CSRF-Token': session?.csrf || '', ...options.headers } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudo guardar.');
  return data;
}
async function optimizeImageUpload(file) {
  const maxOriginalBytes = 20 * 1024 * 1024;
  const maxUploadBytes = 6 * 1024 * 1024;
  if (file.size > maxOriginalBytes) throw new Error('La imagen original debe pesar menos de 20 MB.');
  if (typeof createImageBitmap !== 'function') {
    if (file.size <= maxUploadBytes) return file;
    throw new Error('Este navegador no puede optimizar la imagen. Prueba con una foto menor a 6 MB.');
  }

  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error('No se pudo leer la imagen. Usa PNG, JPG o WebP.'); }
  try {
    for (const [maxSide, quality] of [[1800, 0.84], [1400, 0.78], [1000, 0.72]]) {
      const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d', { alpha: true });
      if (!context) throw new Error('No se pudo preparar la imagen para optimizarla.');
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const optimized = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', quality));
      if (optimized && optimized.size <= maxUploadBytes) return optimized;
    }
  } finally { bitmap.close?.(); }
  throw new Error('La imagen sigue siendo demasiado pesada después de optimizarla. Prueba con otra imagen.');
}
function label(text, input) { const element = document.createElement('label'); element.append(text, input); return element; }
function input(type, value = '') { const element = document.createElement('input'); element.type = type; element.value = value; return element; }
function previewShowLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !/^(localhost|127\.|\[::1\])/.test(url.hostname) ? url.href : '';
  } catch { return ''; }
}
function showRow(show = { date: '', venue: '', city: '' }) {
  const row = document.createElement('div'); row.className = 'show-row';
  for (const [name, title, type] of [['date','Fecha','date'],['venue','Lugar','text'],['city','Ciudad','text'],['mapUrl','Mapa · enlace específico (opcional)','url'],['bookingUrl','Reserva · enlace oficial (opcional)','url'],['ticketUrl','Boletos · enlace oficial (opcional)','url']]) {
    const field = input(type, show[name]); field.dataset.showField = name; field.required = type !== 'url';
    if (type === 'url') { field.placeholder = name === 'mapUrl' ? 'Automático si se deja vacío' : 'https://…'; field.maxLength = 2048; field.pattern = 'https://.+'; }
    field.addEventListener('input', () => {
      const useShows = document.querySelector('#shows-enabled');
      useShows.checked = true;
      content.showsEnabled = true;
      refreshPreviewDraft();
    });
    const wrapper = label(title, field);
    if (type === 'url') wrapper.classList.add('show-ticket-field');
    row.append(wrapper);
  }
  const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Quitar'; remove.onclick = () => {
    row.remove();
    markDraft();
    updateTourSummary();
    const useShows = document.querySelector('#shows-enabled');
    useShows.checked = true;
    content.showsEnabled = true;
    refreshPreviewDraft();
  }; row.append(remove);
  document.querySelector('#shows').append(row);
}
function renderField(spec, container, compact = false) {
  const field = content.fields.find(value => value.id === spec.id);
  if (!field) return;
  const card = compact ? document.createElement('section') : document.createElement('details');
  card.className = compact ? 'gallery-editor-field' : 'card editor-section';
  card.dataset.previewSelector = spec.selector || '';
  card.dataset.previewLabel = spec.label;
  card.dataset.previewId = spec.id;
  card.addEventListener('focusin', () => selectPreviewTarget(card.dataset.previewSelector, card.dataset.previewLabel, card.dataset.previewId));
  if (compact) {
    const heading = document.createElement('h3'); heading.textContent = spec.label.replace(/^Galería · /, ''); card.append(heading);
  } else {
    card.addEventListener('toggle', () => { if (card.open) selectPreviewTarget(card.dataset.previewSelector, card.dataset.previewLabel, card.dataset.previewId); });
    const summary = document.createElement('summary');
    const heading = document.createElement('h2'); heading.textContent = spec.label; summary.append(heading); card.append(summary);
  }
  const body = document.createElement('div'); body.className = compact ? 'gallery-editor-field-body' : 'editor-section-body';
  const enabled = input('checkbox'); enabled.checked = field.enabled === true;
    enabled.onchange = () => { field.enabled = enabled.checked; refreshPreviewDraft(); };
  body.append(label('Usar esta edición ', enabled));
  if (spec.type === 'text' || spec.type === 'anchor') {
    const row = document.createElement('div'); row.className = 'row';
    for (const [lang,title] of [['es','Español'],['en','English']]) {
      const area = document.createElement('textarea'); area.value = field[lang]; area.maxLength = 5000;
        area.oninput = () => { field[lang] = area.value; field.enabled = enabled.checked = true; refreshPreviewDraft(); };
      row.append(label(title, area));
    }
    const warning = document.createElement('p');
    const warn = () => {
      const missing = [['es', 'español'], ['en', 'inglés']].filter(([lang]) => !field[lang]?.trim());
      warning.textContent = field.enabled && missing.length ? 'Falta texto en ' + missing.map(([, name]) => name).join(' e ') + '.' : '';
    };
    row.addEventListener('input', warn);
    enabled.addEventListener('change', warn);
    warn();
    body.append(row, warning);
    if (spec.type === 'anchor') {
      const url = input('text', field.value); url.autocomplete = 'url'; url.spellcheck = false;
      url.oninput = () => { field.value = url.value; field.enabled = enabled.checked = true; refreshPreviewDraft(); };
      body.append(label('Enlace', url));
    }
  } else if (spec.type === 'image') {
    const preview = document.createElement('img'); preview.alt = spec.label; preview.src = previewImageURL(field.value);
    preview.loading = 'lazy'; preview.decoding = 'async';
    const path = input('text', field.value); path.readOnly = true;
    const weight = document.createElement('p');
    const upload = input('file'); upload.accept = 'image/png,image/jpeg,image/webp';
    upload.onchange = async () => {
      const file = upload.files[0]; if (!file) return;
      if (busy) { report('Espera a que termine la operación actual.'); upload.value = ''; return; }
      if (file.size > 20 * 1024 * 1024) { report('La imagen original debe pesar menos de 20 MB.', true); return; }
      busy = true; document.querySelector('#save').disabled = true; upload.disabled = true;
      try {
        report('Optimizando imagen…');
        const optimized = await optimizeImageUpload(file);
        weight.textContent = `Peso optimizado: ${Math.ceil(optimized.size / 1024)} KB`;
        report('Subiendo imagen optimizada…');
        const data = await api('upload', { method:'POST', headers:{'Content-Type':optimized.type || file.type}, body:optimized });
        markDraft();
        if (spec.id === 'flyer') document.querySelector('#close-flyer-guides').click();
        field.value = path.value = data.path; field.enabled = enabled.checked = true;
        const objectURL = URL.createObjectURL(optimized);
        draftImageURLs.set(data.path, objectURL);
        refreshPreviewDraft();
        preview.src = objectURL;
        const reduction = file.size > optimized.size ? ` Reducción: ${Math.round((1 - optimized.size / file.size) * 100)}%.` : '';
        report('Imagen optimizada y subida.' + reduction + ' Pulsa Guardar y publicar para colocarla en la página.');
      } catch (error) { report(error.message, true); }
      finally { busy = false; document.querySelector('#save').disabled = false; upload.disabled = false; }
    };
    const choose = document.createElement('button'); choose.type = 'button'; choose.textContent = 'Elegir de la biblioteca de Drive';
    choose.onclick = () => openAssetPicker(asset => {
      markDraft();
      if (spec.id === 'flyer') document.querySelector('#close-flyer-guides').click();
      field.value = path.value = asset.path; field.enabled = enabled.checked = true;
      preview.src = previewImageURL(asset.path);
      weight.textContent = '';
      const selectedPath = asset.path;
      fetch(preview.src, { method: 'HEAD' }).then(response => {
        const bytes = Number(response.headers.get('content-length'));
        if (response.ok && bytes > 0 && field.value === selectedPath) weight.textContent = `Peso: ${Math.ceil(bytes / 1024)} KB`;
      }).catch(() => {});
      refreshPreviewDraft();
      report('Imagen seleccionada. Pulsa Guardar y publicar para colocarla en la página.');
    });
    body.append(preview, weight, choose, label('Archivo actual', path), label('O subir una imagen · se optimiza automáticamente (máx. 20 MB)', upload));
  } else if (spec.type === 'link') {
    const url = input('text', field.value); url.autocomplete = 'url'; url.spellcheck = false;
    url.oninput = () => { field.value = url.value; field.enabled = enabled.checked = true; refreshPreviewDraft(); };
    body.append(label('Enlace', url));
  }
  card.append(body); container.append(card);
}
function renderGallery(container) {
  const section = document.createElement('details'); section.className = 'card editor-section';
  section.dataset.previewSelector = '.gallery-tile:nth-child(1) img'; section.dataset.previewLabel = 'Galería · foto 1';
  section.addEventListener('toggle', () => { if (section.open) selectPreviewTarget(section.dataset.previewSelector, section.dataset.previewLabel); });
  const summary = document.createElement('summary'); const title = document.createElement('h2');
  title.textContent = 'Galería · 7 fotos'; summary.append(title); section.append(summary);
  const body = document.createElement('div'); body.className = 'editor-section-body gallery-editor-grid';
  const photos = schema.fields.filter(spec => /^gallery-\d+$/.test(spec.id));
  for (const photo of photos) {
    const number = photo.id.slice('gallery-'.length);
    const item = document.createElement('section'); item.className = 'gallery-editor-card';
    const caption = schema.fields.find(spec => spec.id === `gallery-caption-${number}`);
    renderField(photo, item, true);
    if (caption) renderField(caption, item, true);
    body.append(item);
  }
  section.append(body); container.append(section);
}
function renderMemberAssets(container) {
  const section = document.createElement('details'); section.className = 'card editor-section';
  section.dataset.previewSelector = '.member:nth-child(1) .member-photo'; section.dataset.previewLabel = 'Alineación · fotos y animación';
  section.addEventListener('toggle', () => { if (section.open) selectPreviewTarget(section.dataset.previewSelector, section.dataset.previewLabel); });
  const summary = document.createElement('summary'), title = document.createElement('h2');
  title.textContent = 'Alineación · fotos y animación'; summary.append(title); section.append(summary);
  const body = document.createElement('div'); body.className = 'editor-section-body gallery-editor-grid';
  for (const [number, name] of [['1','Silver'],['2','Irving'],['3','Sater'],['4','KBTO']]) {
    const card = document.createElement('section'); card.className = 'gallery-editor-card member-visual-editor-card';
    const heading = document.createElement('h3'); heading.textContent = name; card.append(heading);
    for (const spec of schema.fields.filter(field => field.type === 'image' && new RegExp(`^member-${number}-(?:photo|frame-\\d+)$`).test(field.id))) renderField(spec, card, true);
    body.append(card);
  }
  section.append(body); container.append(section);
}
function render() {
  const container = document.querySelector('#fields');
  const tourFields = document.querySelector('#tour-fields');
  container.replaceChildren();
  tourFields.replaceChildren();
  document.querySelector('#shows').replaceChildren();
  let galleryRendered = false;
  let memberAssetsRendered = false;
  for (const spec of schema.fields) {
    if (/^member-\d+-(?:photo|frame-\d+)$/.test(spec.id)) {
      if (!memberAssetsRendered) { renderMemberAssets(container); memberAssetsRendered = true; }
      continue;
    }
    if (/^gallery-\d+$/.test(spec.id) || /^gallery-caption-\d+$/.test(spec.id)) {
      if (!galleryRendered) { renderGallery(container); galleryRendered = true; }
      continue;
    }
    if (/^(hero-(copy|kicker|tag-[1-4])|career-(eyebrow|title|description|stamp))$/.test(spec.id)) continue;
    renderField(spec, ['flyer', 'tour-title'].includes(spec.id) ? tourFields : container);
  }
  document.querySelector('#shows-enabled').checked = content.showsEnabled === true;
  content.shows.forEach(showRow);
  updateTourSummary();
  const showsSection = document.querySelector('#shows-section');
  showsSection.ontoggle = () => { if (showsSection.open) selectPreviewTarget(showsSection.dataset.previewSelector, showsSection.dataset.previewLabel, 'shows'); };
  showsSection.onfocusin = () => selectPreviewTarget(showsSection.dataset.previewSelector, showsSection.dataset.previewLabel, 'shows');
  refreshPreviewDraft();
}
const guideControls = document.querySelector('#flyer-guides');
const firstGuide = document.querySelector('#flyer-first');
const lastGuide = document.querySelector('#flyer-last');
const guideStatus = document.querySelector('#calibration-status');
let calibrationController;

function activeFlyerCalibration() {
  const flyer = content?.fields.find(field => field.id === 'flyer' && field.enabled);
  return flyer && content.flyerCalibration?.image === flyer.value ? content.flyerCalibration : null;
}

function flyerDraftDates() {
  if (!document.querySelector('#shows-enabled').checked) return [];
  return [...new Set(getDraftShows().filter(show => show.date && show.venue && show.city)
    .map(show => show.date))].sort();
}

function updateCalibrationWarning() {
  const dates = document.querySelector('#shows-enabled').checked
    ? [...new Set(getDraftShows().map(show => show.date).filter(Boolean))].sort() : [];
  const calibration = activeFlyerCalibration();
  const outside = calibration?.dates ? dates.filter(date => !calibration.dates.includes(date)) : [];
  const warning = document.querySelector('#calibration-warning');
  if (outside.length) {
    warning.textContent = 'Sin fila asignada en el flyer: ' + outside.join(', ') + '. Revisa el arte antes de vincular las fechas.';
  } else if (dates.length && !calibration?.dates && !guideControls.hidden) {
    warning.textContent = 'Las fechas aún no están vinculadas. Comprueba que el flyer las incluya en orden.';
  } else {
    warning.textContent = '';
  }
}

function renderFlyerGuides(doc) {
  const artwork = document.querySelector('#flyer-guide-image');
  const flyer = content?.fields.find(field => field.id === 'flyer' && field.enabled);
  if (!guideControls.hidden && flyer) {
    const url = previewImageURL(flyer.value);
    if (artwork.getAttribute('src') !== url) artwork.src = url;
    document.querySelector('#flyer-guide-first-marker').style.top = Number(firstGuide.value) / 16 + '%';
    document.querySelector('#flyer-guide-last-marker').style.top = Number(lastGuide.value) / 16 + '%';
  }
  const svg = doc.querySelector('.tour-poster-strikes');
  svg?.querySelector('[data-admin-flyer-guides]')?.remove();
  if (!svg) return;
  if (guideControls.hidden) {
    svg.style.removeProperty('z-index');
    return;
  }
  // The editor highlights selected images at z-index 20.
  svg.style.zIndex = '21';
  const group = doc.createElementNS(svg.namespaceURI, 'g');
  group.setAttribute('data-admin-flyer-guides', '');
  for (const [control, color, caption, offset] of [
    [firstGuide, '#b6ff53', 'Primera fila', -12],
    [lastGuide, '#7edfff', 'Última fila', 32],
  ]) {
    const y = Number(control.value);
    const line = doc.createElementNS(svg.namespaceURI, 'line');
    line.setAttribute('x1', '16'); line.setAttribute('x2', '1184');
    line.setAttribute('y1', y); line.setAttribute('y2', y);
    line.style.setProperty('stroke', color);
    line.style.setProperty('stroke-dasharray', '20 10');
    const label = doc.createElementNS(svg.namespaceURI, 'text');
    label.setAttribute('x', '24');
    label.setAttribute('y', Math.max(28, Math.min(1570, y + offset)));
    label.setAttribute('fill', color);
    label.setAttribute('font-size', '36');
    label.style.paintOrder = 'stroke';
    label.style.stroke = '#101610';
    label.style.strokeWidth = '8px';
    label.textContent = caption;
    group.append(line, label);
  }
  svg.append(group);
}

function saveGuidePositions(dates = activeFlyerCalibration()?.dates) {
  const flyer = content.fields.find(field => field.id === 'flyer' && field.enabled);
  if (!flyer) return;
  content.flyerCalibration = { image: flyer.value, first: Number(firstGuide.value), last: Number(lastGuide.value) };
  if (dates) content.flyerCalibration.dates = dates;
  markDraft();
  updateCalibrationWarning();
  refreshPreviewDraft();
}

function watchFlyerClicks(doc) {
  calibrationController?.abort();
  const controller = new AbortController();
  calibrationController = controller;
  let firstClick;
  doc.addEventListener('click', event => {
    const poster = doc.querySelector('.tour-poster img');
    if (event.target !== poster) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const frame = poster.getBoundingClientRect();
    const point = Math.max(0, Math.min(1600, Math.round(1600 * (event.clientY - frame.top) / frame.height)));
    if (firstClick === undefined) {
      firstClick = point;
      firstGuide.value = point;
      lastGuide.value = Math.max(point, Number(lastGuide.value));
      guideStatus.textContent = 'Ahora pulsa el centro de la última fila.';
      renderFlyerGuides(doc);
      return;
    } else if (point < firstClick || (point === firstClick && activeFlyerCalibration()?.dates?.length > 1)) {
      guideStatus.textContent = 'La última fila debe estar a la altura de la primera o debajo.';
      return;
    } else {
      lastGuide.value = point;
      firstClick = undefined;
      guideStatus.textContent = 'Guías ajustadas. Verifica las fechas del flyer y vincúlalas.';
    }
    saveGuidePositions();
  }, { capture: true, signal: controller.signal });
}

document.querySelector('#calibrate-flyer').onclick = () => {
  const doc = previewFrame.contentDocument;
  const poster = doc?.querySelector('.tour-poster img');
  if (!poster || !content.fields.some(field => field.id === 'flyer' && field.enabled)) {
    guideStatus.textContent = 'Activa el flyer del borrador y abre su vista previa.';
    return;
  }
  const saved = activeFlyerCalibration();
  firstGuide.value = saved?.first ?? 1040;
  lastGuide.value = saved?.last ?? 1440;
  guideControls.hidden = false;
  guideStatus.textContent = 'Ajusta las guías con las flechas o pulsa el centro de la primera fila.';
  updateCalibrationWarning();
  renderFlyerGuides(doc);
  watchFlyerClicks(doc);
  if (!previewFrame.contentWindow.matchMedia('(max-width: 650px)').matches) {
    poster.scrollIntoView({ block: 'center', inline: 'nearest' });
  }
};

firstGuide.oninput = () => {
  const gap = activeFlyerCalibration()?.dates?.length > 1 ? 1 : 0;
  firstGuide.value = Math.min(Number(firstGuide.value), Number(lastGuide.value) - gap);
  saveGuidePositions();
};
lastGuide.oninput = () => {
  const gap = activeFlyerCalibration()?.dates?.length > 1 ? 1 : 0;
  lastGuide.value = Math.max(Number(lastGuide.value), Number(firstGuide.value) + gap);
  saveGuidePositions();
};
document.querySelector('#confirm-flyer-rows').onclick = () => {
  const dates = flyerDraftDates();
  if (!dates.length || (dates.length > 1 && firstGuide.value === lastGuide.value)) {
    guideStatus.textContent = 'Necesitas fechas completas y una guía en cada extremo de la lista.';
    return;
  }
  saveGuidePositions(dates);
  guideStatus.textContent = `${dates.length} fechas vinculadas en el borrador.`;
};
document.querySelector('#close-flyer-guides').onclick = () => {
  guideControls.hidden = true;
  calibrationController?.abort();
  const doc = previewFrame.contentDocument;
  if (doc) renderFlyerGuides(doc);
  updateCalibrationWarning();
  document.querySelector('#calibrate-flyer').focus();
};
previewFrame.addEventListener('load', () => {
  if (!guideControls.hidden && previewFrame.contentDocument) watchFlyerClicks(previewFrame.contentDocument);
});
function updateTourSummary() {
  updateCalibrationWarning();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Tijuana', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts();
  const part = name => parts.find(item => item.type === name).value;
  const today = `${part('year')}-${part('month')}-${part('day')}`;
  const shows = getDraftShows().filter(show => show.date).sort((a, b) => a.date.localeCompare(b.date));
  const next = shows.find(show => show.date >= today);
  const past = shows.filter(show => show.date < today).map(show => show.date);
  document.querySelector('#tour-summary').textContent = document.querySelector('#shows-enabled').checked
    ? `Próximo show: ${next ? next.date + ' · ' + next.venue : 'sin fechas próximas'}. Fechas pasadas: ${past.join(', ') || 'ninguna'}.`
    : 'La lista de fechas del borrador está desactivada.';
}
document.querySelector('#shows-section').addEventListener('input', updateTourSummary);
const history = document.querySelector('#history');
history.ontoggle = async () => {
  if (!history.open || !schema) return;
  const controls = document.querySelector('#history-controls');
  controls.textContent = 'Cargando versiones…';
  try {
    const entries = await api('history');
    const versions = document.createElement('select');
    for (const item of entries) versions.add(new Option(
      `${new Date(item.date).toLocaleString()} · ${item.author} · ${item.message.split('\n')[0]}`, item.sha,
    ));
    const fields = document.createElement('select');
    for (const spec of schema.fields) fields.add(new Option(spec.label, spec.id));
    fields.add(new Option('Gira · lista de fechas', 'shows'));
    const compare = document.createElement('p');
    const restore = document.createElement('button');
    restore.type = 'button';
    restore.textContent = 'Traer al borrador';
    restore.disabled = true;
    let snapshot;
    const describe = field => field ? (field.value || [field.es, field.en].filter(Boolean).join(' / ')) : 'No disponible';
    const update = () => {
      const previous = snapshot?.fields.find(field => field.id === fields.value);
      const current = content.fields.find(field => field.id === fields.value);
      const shows = fields.value === 'shows';
      compare.textContent = shows
        ? `Versión elegida: ${snapshot?.shows?.length ?? 0} fechas. Borrador: ${getDraftShows().length} fechas.`
        : `Versión elegida: ${describe(previous)}. Borrador: ${describe(current)}.`;
      restore.disabled = shows ? !Array.isArray(snapshot?.shows) : !previous;
    };
    const load = async () => {
      const ref = versions.value;
      snapshot = undefined;
      restore.disabled = true;
      compare.textContent = 'Leyendo versión…';
      try {
        const data = await api('history/content?ref=' + encodeURIComponent(ref));
        if (versions.value !== ref) return;
        snapshot = data;
        update();
      } catch (error) { compare.textContent = error.message; }
    };
    versions.onchange = load;
    fields.onchange = update;
    restore.onclick = () => {
      if (!snapshot || busy) return;
      restoreActiveEditor();
      content.shows = getDraftShows();
      content.showsEnabled = document.querySelector('#shows-enabled').checked;
      if (fields.value === 'shows') {
        content.shows = snapshot.shows;
        content.showsEnabled = snapshot.showsEnabled;
      } else {
        const field = content.fields.find(item => item.id === fields.value);
        Object.assign(field, snapshot.fields.find(item => item.id === fields.value));
        if (fields.value === 'flyer') content.flyerCalibration = snapshot.flyerCalibration;
      }
      render();
      if (previewSelection?.id) selectFromVisualPage(previewSelection.id);
      markDraft();
      update();
    };
    controls.replaceChildren(label('Versión', versions), label('Elemento a restaurar', fields), compare, restore);
    if (entries.length) await load();
    else compare.textContent = 'No hay versiones disponibles.';
  } catch (error) { controls.textContent = error.message; }
};
document.querySelector('#add-show').onclick = () => { showRow(); document.querySelector('#shows-enabled').checked = true; markDraft(); updateTourSummary(); refreshPreviewDraft(); };
document.querySelector('#logout').onclick = async () => { try { await api('logout', {method:'POST'}); location.reload(); } catch(error) { report(error.message,true); } };
const publicationState = document.querySelector('#publication-state');
let pendingPublication;
let draftRevision = 0;
async function checkPublication(expectedSha) {
  const controller = new AbortController();
  pendingPublication?.abort();
  pendingPublication = controller;
  publicationState.textContent = 'Publicando en GitHub Pages…';
  for (let attempt = 0; attempt < 24; attempt++) {
    if (controller.signal.aborted) return;
    try {
      const response = await fetch('/data/site-content.json?publication=' + Date.now(), {
        cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
      });
      if (response.ok) {
        const bytes = new Uint8Array(await response.arrayBuffer());
        const header = new TextEncoder().encode('blob ' + bytes.length + '\0');
        const blob = new Uint8Array(header.length + bytes.length);
        blob.set(header);
        blob.set(bytes, header.length);
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', blob));
        const liveSha = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
        if (controller.signal.aborted) return;
        if (liveSha === expectedSha) {
          publicationState.textContent = 'En vivo · Versión confirmada.';
          return;
        }
      }
    } catch {
      if (controller.signal.aborted) return;
    }
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
  if (!controller.signal.aborted) {
    publicationState.textContent = 'Guardado en GitHub. Esta versión aún no se ha confirmado en el sitio público.';
  }
}
function markDraft() {
  draftRevision++;
  pendingPublication?.abort();
  publicationState.textContent = 'Borrador · Cambios sin guardar.';
}
document.querySelector('#form').addEventListener('input', markDraft);
document.querySelector('#form').onsubmit = async event => {
  event.preventDefault(); if (busy) return;
  busy = true; const button = document.querySelector('#save'); button.disabled = true;
  try {
    content.showsEnabled = document.querySelector('#shows-enabled').checked;
    content.shows = getDraftShows();
    if (content.flyerCalibration?.image !== content.fields.find(field => field.id === 'flyer')?.value) delete content.flyerCalibration;
    const savedRevision = draftRevision;
    report('Guardando en GitHub…');
    const result = await api('content', {method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({content,sha})}); sha = result.sha;
    report('Guardado en GitHub.');
    if (savedRevision === draftRevision) void checkPublication(result.sha);
  } catch(error) { report(error.message,true); }
  finally { busy = false; button.disabled = false; }
};
(async () => {
  try {
    session = await api('session');
    schema = await (await fetch('/admin/schema.json', { cache:'no-cache' })).json();
    const result = await api('content'); sha = result.sha;
    const saved = result.content;
    content = { ...saved, fields: schema.fields.map(spec => {
      const field = saved.fields.find(item => item.id === spec.id && item.type === spec.type);
      return { ...spec, ...(field || {}), enabled: field?.enabled === true };
    }) };
    render();
    document.querySelector('#account').textContent = 'Conectado como @' + session.login;
    document.querySelector('#login').hidden = true; document.querySelector('#editor').hidden = false;
  } catch(error) { report(error.message); }
})();

let libraryPromise, selectAsset;
const assetDialog = document.querySelector('#asset-picker');
const assetSearch = document.querySelector('#asset-search');
const assetGroup = document.querySelector('#asset-group');
const assetGrid = document.querySelector('#asset-grid');
const assetState = document.querySelector('#asset-state');
async function getLibrary() {
  if (!libraryPromise) libraryPromise = fetch('/admin/asset-library.json', { cache: 'no-cache' }).then(async response => {
    if (!response.ok) throw new Error('No se pudo cargar la biblioteca.');
    const data = await response.json(); return data.assets;
  }).catch(error => { libraryPromise = null; throw error; });
  return libraryPromise;
}
async function renderLibrary() {
  try {
    const assets = await getLibrary();
    const term = assetSearch.value.trim().toLocaleLowerCase();
    const matches = assets.filter(asset => (!assetGroup.value || asset.group === assetGroup.value) && asset.name.toLocaleLowerCase().includes(term));
    assetGrid.replaceChildren(); assetState.textContent = `${matches.length} imágenes disponibles`;
    for (const asset of matches) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'asset-option';
      const image = document.createElement('img'); image.src = 'https://mutantbeans.com/' + asset.path; image.alt = ''; image.loading = 'lazy';
      const title = document.createElement('strong'); title.textContent = asset.name;
      const group = document.createElement('span'); group.textContent = asset.group;
      const role = document.createElement('span'); role.className = asset.role?.includes('capa') ? 'asset-role layer' : 'asset-role'; role.textContent = asset.role || 'Imagen';
      image.onerror = () => { image.hidden = true; const unavailable = document.createElement('span'); unavailable.className = 'asset-unavailable'; unavailable.textContent = 'Vista previa no disponible'; image.after(unavailable); };
      button.append(image,title,group,role); button.onclick = () => {
        if (busy) { assetState.textContent = 'Espera a que termine la operación actual.'; return; }
        if (asset.role?.includes('capa') && !window.confirm(`${asset.name} es una capa suelta (${asset.role}). Al elegirla, la página mostrará solo esa pieza. ¿Quieres usarla?`)) return;
        selectAsset(asset); assetDialog.close();
      }; assetGrid.append(button);
    }
  } catch(error) { assetState.textContent = error.message; }
}
async function openAssetPicker(onSelect) {
  if (busy) { report('Espera a que termine la operación actual.'); return; }
  selectAsset = onSelect; assetDialog.showModal(); assetState.textContent = 'Cargando imágenes…';
  try {
    const assets = await getLibrary();
    if (assetGroup.options.length === 1) for (const name of [...new Set(assets.map(asset => asset.group))]) {
      const option = document.createElement('option'); option.value = option.textContent = name; assetGroup.append(option);
    }
    assetSearch.value = ''; await renderLibrary(); assetSearch.focus();
  } catch(error) { assetState.textContent = error.message; }
}
document.querySelector('#asset-close').onclick = () => assetDialog.close();
assetSearch.oninput = renderLibrary; assetGroup.onchange = renderLibrary;
