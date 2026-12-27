// The moving map of a museum: Leaflet over the museum's own land (PMTiles), with its places on it. site/kit/atlas.ts writes the
// page, the index and the points; contracts/maps.md, section 6a, says what each file holds (decision E30).
//
// The page is whole without this script. The still map stays until the land, the index and the first points are there, and it
// comes back when one of them is not. basemap.js is asked for inside the start, so that its absence ends in that state too. Every name goes into the page as text, never as HTML. Nothing is asked of another host.

const NEAR = 8;        // from this zoom the files of points are loaded, and the points of step 2 are seen
const CLOSE = 11;      // from this zoom the points of step 3 are seen
const MOST = 1200;     // the most points that are drawn at once
const LISTED = 40;     // the most places in the list under the map
const KNOWN = 75;      // from this rank a point is larger
const PATIENCE = 15000; // so long may the index, the first points and the land take, and later each file
const PAN = 120;       // pixels of one step with a key or a button
const WORDS = ['wait', 'off', 'loading', 'part-off', 'land-off', 'lines-off', 'count', 'count-most', 'none', 'close'];
/** The places of the values in a row of a file of points. */
const [LAT, LON, ID, NAME, GROUP, STEP, RANK, OWN, LANG] = [0, 1, 2, 3, 4, 5, 6, 7, 8];

/** A sentence with `{0}`, `{1}` filled in. */
export const say = (text, ...values) => text.replace(/\{(\d)\}/g, (_, i) => String(values[Number(i)] ?? ''));

const isView = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite) && Math.abs(v[1]) <= 90 && Math.abs(v[2]) <= 180;
/**
 * What an address asks for: { view: [zoom, lat, lon] }, { group }, both ("7/5.1/5.2/towns"), or null when it is no address of a
 * view (it can be an anchor of the page). `hash` stands without its "#". `own` is the museum's `readAddress`, or null.
 */
export function readHash(hash, own, index) {
  const m = /^(\d{1,2})\/(-?\d{1,3}(?:\.\d+)?)\/(-?\d{1,3}(?:\.\d+)?)(?:\/([\w-]+))?$/.exec(hash);
  if (m) {
    const view = m.slice(1, 4).map(Number);
    if (!isView(view) || (m[4] && !index.groups.some((g) => g.id === m[4]))) return null;
    return { view, ...(m[4] && { group: m[4] }) };
  }
  if (!hash || !own) return null;
  let asked = null;
  try { asked = own(hash, index); } catch { /* The museum's reader cannot read it: then it is no address of a view. */ }
  const view = isView(asked?.view) ? asked.view : undefined;
  const group = index.groups.some((g) => g.id === asked?.group) ? asked.group : undefined;
  return view || group ? { ...(view && { view }), ...(group && { group }) } : null;
}

/** The step of detail that is seen at a zoom. One group alone shows its steps 1 and 2 everywhere. */
export const stepAt = (zoom, alone) => (zoom >= CLOSE ? 3 : zoom >= NEAR || alone ? 2 : 1);
/** The places by rank, and those of one rank by their address. */
export const byRank = (a, b) => b[RANK] - a[RANK] || (a[ID] < b[ID] ? -1 : a[ID] > b[ID] ? 1 : 0);

/**
 * Chooses the names that the map writes, in the order of `list` (by rank), and the side of the point for each: right, left,
 * above or below. A name keeps clear of all points; where it cannot, it may cover a point of lower rank. A name that would
 * cover another name, or the edge of the map, on every side is left out: it comes when the visitor is closer.
 * `taken` holds the boxes of what lies over the map (the buttons, the card), as [left, top, right, bottom]: no name goes below them.
 * `size` is the map in pixels, `at` gives the pixel of a point, `width` the width of a name, `tall` its height. Returns a Map
 * from the point to the left upper corner of its name.
 */
export function nameSides(list, { size, at, width, tall, taken = [] }) {
  const most = Math.max(10, Math.min(60, Math.round((size.x * size.y) / 12000)));
  const dots = list.map((p) => { const { x, y } = at(p); return { p, x, y, box: [x - 7, y - 7, x + 7, y + 7] }; });
  const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const names = [];
  const out = new Map();
  for (const { p, x, y } of dots) {
    if (out.size >= most) break;
    if (x < 0 || y < 0 || x > size.x || y > size.y) continue;
    const wide = width(p[NAME]) + 4;
    const sides = [[x + 9, y - tall / 2], [x - 9 - wide, y - tall / 2], [x - wide / 2, y - 9 - tall], [x - wide / 2, y + 9]]
      .map(([a, b]) => [a, b, a + wide, b + tall])
      .filter((b) => b[0] >= 0 && b[1] >= 0 && b[2] <= size.x && b[3] <= size.y && ![...taken, ...names].some((o) => hit(b, o)));
    const clear = (rank) => sides.find((b) => !dots.some((d) => d.p !== p && d.p[RANK] >= rank && hit(b, d.box)));
    const box = clear(-1) ?? clear(p[RANK]);
    if (!box) continue;
    names.push(box);
    out.set(p, { x: box[0], y: box[1] });
  }
  return out;
}

const part = globalThis.document?.getElementById('map-part');
if (part) run();

async function run() {
  const root = document.documentElement;
  const { dataset } = part;
  const find = (selector) => part.querySelector(selector);
  const [still, moving, keys, card, status, list, toList] = ['.map-still', '#map-moving', '.map-keys', '#map-card', '#map-status', '#map-list', '.map-to-list'].map(find);
  const switches = [...part.querySelectorAll('.map-switches')];
  let words = {};
  let map;
  let over = false;

  /** The state without a moving map. It is final: only a new visit of the page tries again. */
  function away() {
    if (over) return;
    over = true;
    const gone = [moving, keys, card, list, toList, ...switches];
    const lost = gone.some((e) => e.contains(document.activeElement));
    still.hidden = false;
    for (const e of gone) e.hidden = true;
    status.textContent = words.off ?? '';
    // Who stood on a part that goes stands on the sentence that says so, and not at the top of the page.
    if (lost) { status.tabIndex = -1; status.focus({ preventScroll: true }); }
    dataset.answered = 'away';
    try { map?.remove(); } catch { /* It is hidden already. */ }
  }

  const ask = async (url) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(PATIENCE) });
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return response.json();
  };
  const inTime = (promise) => new Promise((done, fail) => { setTimeout(fail, PATIENCE, new Error('too late')); promise.then(done, fail); });
  const isDark = () => (root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
  const openLand = async () => {
    const dark = isDark();
    const archive = new window.pmtiles.PMTiles(dark ? dataset.tilesDark : dataset.tilesLight);
    return { dark, archive, header: await archive.getHeader() };
  };

  try {
    words = JSON.parse(dataset.words);
    // An old copy of this script at the edge must never show a page of today with holes in it.
    if (dataset.v !== '1' || !window.L || !window.pmtiles || WORDS.some((w) => typeof words[w] !== 'string')) return away();
    status.textContent = words.wait;
    const places = (async () => {
      const index = await ask(dataset.index);
      if (index.v !== 1) throw new Error('an index of another version');
      return [index, await ask(index.first)];
    })();
    const own = dataset.address ? import(dataset.address).then((m) => m.readAddress ?? null, () => null) : null;
    const [[index, first], land, readAddress, tiles] = await inTime(Promise.all([places, openLand(), own, import('./basemap.js')]));
    if (typeof tiles.basemapLayer !== 'function' || typeof tiles.lastZoomOf !== 'function') return away();
    show(index, first, land, readAddress, tiles);
  } catch { away(); }

  /** Shows the moving map: everything that it needs is there. */
  function show(index, first, land, readAddress, { basemapLayer, lastZoomOf }) {
    const { L } = window;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const el = (tag, attributes = {}, ...kids) => {
      const node = document.createElement(tag);
      for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, v);
      node.append(...kids);
      return node;
    };
    const boundsOf = ([w, s, e, n]) => L.latLngBounds([s, w], [n, e]);
    const frame = boundsOf(index.frame);
    const labels = new Map(index.groups.map((g) => [g.id, g.label]));

    still.hidden = true;
    for (const e of [moving, keys, list, toList, ...switches]) e.hidden = false;
    map = L.map(moving, {
      attributionControl: false, zoomControl: false, scrollWheelZoom: false, keyboardPanDelta: PAN, zoomSnap: 1, fadeAnimation: false,
      ...(calm && { zoomAnimation: false, markerZoomAnimation: false, inertia: false }),
      renderer: L.canvas({ padding: 0.3, tolerance: 8 }), maxBoundsViscosity: 0.8,
    });
    // Leaflet's own keys move the map through this function too.
    if (calm) map.panBy = (offset, options) => L.Map.prototype.panBy.call(map, offset, { ...options, animate: false });
    const move = calm ? { animate: false } : {};

    // ---- The land, and the colours of the theme ----
    let base;
    let shown;      // true: the dark land is on the map
    let point;
    let ground;
    let holes = new Set(); // the tiles of this view that did not load
    const layDown = ({ dark, archive, header }) => {
      base?.remove();
      shown = dark;
      [point, ground] = dark ? [dataset.pointDark, dataset.groundDark] : [dataset.pointLight, dataset.groundLight];
      part.style.setProperty('--map-ground', ground);
      const least = () => Math.min(header.minZoom, map.getBoundsZoom(frame));
      map.setMinZoom(0).setMinZoom(least());
      map.setMaxZoom(lastZoomOf(header));
      map.setMaxBounds([[header.minLat, header.minLon], [header.maxLat, header.maxLon]]);
      base = basemapLayer(L, archive, header);
      const failed = holes = new Set();
      const keyOf = ({ coords: { x, y, z } }) => `${z}/${x}/${y}`;
      let came = false;
      base.on('tileload', () => { came = true; });
      base.on('tileerror', (e) => { if (e.tile?.isConnected) failed.add(keyOf(e)); });
      base.on('tileunload', (e) => { failed.delete(keyOf(e)); });
      // The header came and no tile did: that is a map without its land. Some tiles did not: the status says it.
      base.on('load', () => { if (failed.size && !came) setTimeout(away); else tell(); });
      return () => { map.setMinZoom(0).setMinZoom(least()); };
    };
    let fitAgain = layDown(land);

    // ---- The view and its address ----
    const boxes = [...part.querySelectorAll('[data-group]')];
    const only = (group) => { for (const b of boxes) b.checked = b.dataset.group === group; };
    const go = (asked) => {
      if (asked.group) only(asked.group);
      if (asked.view) map.setView(asked.view.slice(1), Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), asked.view[0])), { animate: false });
    };
    const asked = readHash(location.hash.slice(1), readAddress, index);
    if (asked) go(asked);
    if (!asked?.view) map.fitBounds(frame, { animate: false });
    base.addTo(map);

    const here = () => { const c = map.getCenter(); return `${map.getZoom()}/${c.lat.toFixed(4)}/${c.lng.toFixed(4)}`; };
    let last = here();
    let unsaid = false; // the visitor has moved the map, and the address does not say it yet
    let byHand = false; // the visitor has touched the map or its buttons
    let quiet = false;  // the script moves the map itself
    for (const what of ['pointerdown', 'keydown', 'wheel', 'click']) find('.map-room').addEventListener(what, () => { byHand = true; }, { capture: true, passive: true });
    addEventListener('hashchange', () => {
      const now = over ? null : readHash(location.hash.slice(1), readAddress, index);
      if (!now) return;
      unsaid = false;
      quiet = true;
      go(now);
      quiet = false;
      draw();
    });

    // ---- The hands of the visitor ----
    // One finger scrolls the page, two move the map (Leaflet's `touchZoom`). A mouse and a pen drag the map.
    moving.addEventListener('pointerdown', (e) => { map.dragging[e.pointerType === 'touch' ? 'disable' : 'enable'](); }, true);
    moving.addEventListener('focusin', () => map.scrollWheelZoom.enable());
    moving.addEventListener('focusout', () => map.scrollWheelZoom.disable());
    const acts = {
      in: () => map.zoomIn(1, move), out: () => map.zoomOut(1, move), whole: () => map.fitBounds(frame, move),
      north: () => map.panBy([0, -PAN], move), south: () => map.panBy([0, PAN], move), west: () => map.panBy([-PAN, 0], move), east: () => map.panBy([PAN, 0], move),
    };
    keys.addEventListener('click', (e) => acts[e.target.closest('[data-act]')?.dataset.act]?.());

    // ---- The card of one place ----
    let open; // the address of the place on the card
    const shut = () => {
      if (card.contains(document.activeElement)) moving.focus({ preventScroll: true });
      card.hidden = true;
      card.replaceChildren();
      open = undefined;
    };
    /** The link to a place with its own name and its group. */
    const nameOf = (p) => [el('a', { href: `/${p[ID]}/` }, p[NAME]), ...(p[OWN] ? [' ', el('span', { lang: p[LANG], dir: 'auto', class: 'map-own' }, p[OWN])] : []), ' ', el('span', { class: 'map-group' }, labels.get(p[GROUP]) ?? '')];
    const openCard = (p) => {
      const close = el('button', { type: 'button' }, words.close);
      close.addEventListener('click', () => { shut(); soon(); });
      card.replaceChildren(el('p', {}, ...nameOf(p)), close);
      card.hidden = false;
      open = p[ID];
      soon(); // the names make room for the card
    };
    part.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { shut(); soon(); } });

    // ---- The points ----
    const points = new Map();
    const add = (rows) => { for (const p of rows) points.set(p[ID], p); };
    add(first);
    const have = new Set();      // the files that are loaded
    const coming = new Map();    // the files that are on their way
    const load = (file) => {
      if (!coming.has(file)) coming.set(file, ask(file).then((rows) => { add(rows); have.add(file); }).catch(() => { /* The next move tries again. */ }).finally(() => coming.delete(file)));
      return coming.get(file);
    };
    const marks = L.layerGroup().addTo(map);
    const pane = map.createPane('names');
    pane.classList.add('map-names', 'leaflet-zoom-hide');
    const lines = new Map();     // the overlays that are on the map
    const pen = document.createElement('canvas').getContext('2d');
    let listed = '';
    let round = 0;
    let told; // what the list and the status speak of: the last painting, and whether files are on their way or did not come

    /** The boxes of the buttons and of the card, in the pixels of the map. */
    const covered = () => {
      const { left, top } = moving.getBoundingClientRect();
      return [...keys.children, ...(card.hidden ? [] : [card])].map((e) => { const b = e.getBoundingClientRect(); return [b.left - left, b.top - top, b.right - left, b.bottom - top]; });
    };

    function paint() {
      const on = new Set(boxes.filter((b) => b.checked).map((b) => b.dataset.group));
      const alone = boxes.length > 1 && on.size === 1;
      const [zoom, view] = [map.getZoom(), map.getBounds()];
      // `disabled` would take the focus from the button under the finger of the visitor.
      for (const [act, end] of [['in', map.getMaxZoom()], ['out', map.getMinZoom()]]) keys.querySelector(`[data-act=${act}]`).setAttribute('aria-disabled', String(zoom === end));
      const step = stepAt(zoom, alone);
      const seen = [...points.values()].filter((p) => p[STEP] <= step && on.has(p[GROUP]) && view.contains([p[LAT], p[LON]])).sort(byRank);
      const drawn = seen.slice(0, MOST);
      // The best known come last, so that their points lie on top.
      marks.clearLayers();
      for (const p of drawn.slice().reverse()) {
        L.circleMarker([p[LAT], p[LON]], { radius: p[RANK] >= KNOWN ? 6 : 4.5, fillColor: point, fillOpacity: 1, color: ground, weight: 2 }).on('click', () => openCard(p)).addTo(marks);
      }
      if (open && !drawn.some((p) => p[ID] === open)) shut();

      const probe = el('span', { class: 'map-name', 'aria-hidden': 'true' });
      pane.replaceChildren(probe);
      const type = getComputedStyle(probe);
      pen.font = `${type.fontWeight} ${type.fontSize} ${type.fontFamily}`;
      const sides = nameSides(drawn, { size: map.getSize(), at: (p) => map.latLngToContainerPoint([p[LAT], p[LON]]), width: (text) => pen.measureText(text).width, tall: parseFloat(type.fontSize) * 1.3, taken: covered() });
      for (const layer of lines.values()) layer.setStyle({ color: type.color }).bringToBack();
      pane.replaceChildren(...[...sides].map(([p, { x, y }]) => {
        const name = el('span', { class: 'map-name', 'aria-hidden': 'true' }, p[NAME]);
        L.DomUtil.setPosition(name, map.containerPointToLayerPoint([x, y]).round());
        return name;
      }));
      return { on, alone, zoom, view, seen, drawn };
    }

    /** Says what the view holds, in the list and in the status. */
    function tell() {
      if (over || !told) return;
      const { seen, drawn, coming: more, off } = told;
      // The same places as a list: the way in for a screen reader. It is written again only when it changes, or a link in it would lose the focus.
      const rows = drawn.slice(0, LISTED);
      const nothing = more ? words.loading : words.none;
      const key = rows.map((p) => p[ID]).join() || nothing;
      if (key !== listed) {
        listed = key;
        list.replaceChildren(rows.length ? el('ul', {}, ...rows.map((p) => el('li', {}, ...nameOf(p)))) : el('p', {}, nothing));
      }
      const count = !seen.length ? nothing : seen.length > drawn.length ? say(words['count-most'], drawn.length, seen.length) : say(words.count, seen.length);
      const text = [count, more && seen.length && words.loading, off && words['part-off'], holes.size && words['land-off']].filter(Boolean).join(' ');
      if (status.textContent !== text) status.textContent = text;
    }

    /** Draws what is there and says it, asks for the files that this view needs, and then draws and says the whole view. */
    async function draw() {
      if (over) return;
      const mine = ++round;
      let now = paint();
      const { view } = now;
      const wanted = now.zoom >= NEAR || now.alone
        ? index.files.filter(({ group, box: [w, s, e, n] }) => now.on.has(group) && w <= view.getEast() && e >= view.getWest() && s <= view.getNorth() && n >= view.getSouth()).map((f) => f.file)
        : [];
      const missing = wanted.filter((f) => !have.has(f));
      if (missing.length) {
        told = { ...now, coming: true };
        tell();
        await Promise.all(missing.map(load));
        if (over || mine !== round) return;
        now = paint();
      }
      told = { ...now, off: wanted.some((f) => !have.has(f)) };
      tell();
      dataset.answered = now.seen.length ? 'answer' : 'empty';
    }

    let timer;
    const soon = () => { clearTimeout(timer); timer = setTimeout(() => { write(); draw(); }, 120); };
    /** Writes the view into the address, with the group when one alone is on. A browser may refuse it (Safari: 100 calls in 10 seconds). */
    const write = () => {
      if (over || !unsaid) return;
      const on = boxes.filter((b) => b.checked);
      const group = boxes.length > 1 && on.length === 1 && /^[\w-]+$/.test(on[0].dataset.group) ? `/${on[0].dataset.group}` : '';
      try { history.replaceState(history.state, '', `#${here()}${group}`); unsaid = false; } catch { /* The next move tries again. */ }
    };
    map.on('zoomstart', () => pane.replaceChildren());
    map.on('resize', () => { fitAgain(); last = here(); });
    map.on('moveend', () => {
      if (over) return;
      const now = here();
      if (now !== last && byHand && !quiet) unsaid = true;
      last = now;
      soon();
    });
    for (const b of boxes) b.addEventListener('change', () => { unsaid = true; soon(); });
    // A typeface that comes late has other widths.
    document.fonts.addEventListener('loadingdone', soon);

    // ---- The lines of a year: off until the visitor turns them on ----
    for (const box of part.querySelectorAll('[data-lines]')) {
      const { lines: file } = box.dataset;
      let layer;
      const turn = async () => {
        try {
          if (box.checked && !layer) {
            // `broken` are the lines of which the source is not certain: they are drawn broken.
            const { lines: whole, broken } = await ask(file);
            const pen = (drawn, more) => L.polyline(drawn.coordinates.map((line) => line.map(([lon, lat]) => [lat, lon])), { weight: 1.5, interactive: false, ...more });
            layer ??= broken ? L.featureGroup([pen(whole), pen(broken, { dashArray: '6 6' })]) : pen(whole);
          }
        } catch { box.checked = false; if (!over) status.textContent = words['lines-off']; }
        if (over) return;
        if (box.checked) lines.set(file, layer.addTo(map)); else { layer?.remove(); lines.delete(file); }
        paint();
      };
      box.addEventListener('change', turn);
      if (box.checked) turn();
    }

    // ---- The theme ----
    let turns = 0;
    const repaint = async () => {
      const mine = ++turns;
      if (over || isDark() === shown) return;
      try {
        const next = await inTime(openLand());
        if (over || mine !== turns) return;
        fitAgain = layDown(next);
        base.addTo(map);
        draw();
      } catch { if (mine === turns) away(); }
    };
    new MutationObserver(repaint).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', repaint);

    draw();
    repaint();
  }
}
