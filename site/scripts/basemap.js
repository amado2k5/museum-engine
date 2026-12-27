// A Leaflet layer for the land of the museum: one PMTiles archive with tiles of 512 px, read by range requests.
//
// Two things differ from the stock PMTiles raster layer:
// 1. Zooms 11 and 12 exist only where the land is cultivated or built. Where a tile of those zooms is absent, this layer
//    draws the part of the nearest lower tile that covers the same ground.
// 2. A tile holds 512 px. On a dense screen the layer shows it on 256 CSS px (sharp). On other screens it shows it on
//    512 CSS px, one map zoom higher, which needs a quarter of the requests.
//
// It has no dependency of its own: the caller passes Leaflet, the open archive and its header. The zooms come from the header.
// Decision E30, contracts/maps.md, section 6a.

export const TILE_PIXELS = 512;
const MIME = { 2: 'image/png', 3: 'image/jpeg', 4: 'image/webp', 5: 'image/avif' };

/** Which tile to ask for when tile z/x/y is wanted and `up` levels are skipped, and which part of it to draw. */
export function ancestor(z, x, y, up) {
  const n = 2 ** up;
  const size = TILE_PIXELS / n;
  return { z: z - up, x: Math.floor(x / n), y: Math.floor(y / n), left: (x % n) * size, top: (y % n) * size, size };
}

/** How many levels to go up for a wanted zoom, nearest first. Up to `fullZoom` every tile exists that will ever exist. */
export function zoomsToTry(z, fullZoom) {
  const out = [];
  for (let up = 0; z - up >= Math.min(z, fullZoom); up++) out.push(up);
  return out;
}

/** The highest zoom at which the archive has every tile of the land. */
export const fullZoomOf = (header) => Math.min(10, header.maxZoom);
/** The highest zoom of the map over this archive. It is the same on every screen, so that one address shows the same ground everywhere. */
export const lastZoomOf = (header) => header.maxZoom + 2;

/** The first tile that the archive has for z/x/y, with the part of it to draw; null where there is none: that is the ground. */
export async function findTile(archive, fullZoom, z, x, y, signal) {
  for (const up of zoomsToTry(z, fullZoom)) {
    const part = ancestor(z, x, y, up);
    const found = await archive.getZxy(part.z, part.x, part.y, signal);
    if (found) return { data: found.data, part };
  }
  return null;
}

/**
 * @param L the Leaflet namespace
 * @param archive a `PMTiles` of the PMTiles library
 * @param header its header
 * @param options sharp (boolean, default: the screen is dense), and any option of L.GridLayer
 */
export function basemapLayer(L, archive, header, options = {}) {
  const { sharp = window.devicePixelRatio > 1.5, ...gridOptions } = options;
  const offset = sharp ? 0 : -1; // archive zoom = map zoom + offset
  const fullZoom = fullZoomOf(header);
  const type = MIME[header.tileType] ?? 'image/webp';

  const Layer = L.GridLayer.extend({
    createTile(coords, done) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = TILE_PIXELS;
      canvas.setAttribute('aria-hidden', 'true'); // a tile is a picture without meaning of its own
      const controller = new AbortController();
      canvas.cancelLoad = () => controller.abort();
      findTile(archive, fullZoom, coords.z + offset, coords.x, coords.y, controller.signal)
        .then(async (found) => {
          if (found) {
            const bitmap = await createImageBitmap(new Blob([found.data], { type }));
            const context = canvas.getContext('2d');
            context.imageSmoothingQuality = 'high';
            const { left, top, size } = found.part;
            context.drawImage(bitmap, left, top, size, size, 0, 0, TILE_PIXELS, TILE_PIXELS);
            bitmap.close();
          }
          done(undefined, canvas);
        })
        .catch((error) => { if (error.name !== 'AbortError') done(error, canvas); });
      return canvas;
    },
  });

  const layer = new Layer({
    tileSize: sharp ? TILE_PIXELS / 2 : TILE_PIXELS,
    noWrap: true,
    bounds: [[header.minLat, header.minLon], [header.maxLat, header.maxLon]],
    // Below the first zoom of the archive its tiles are drawn smaller: a wide country is whole on a small phone too.
    minZoom: 0,
    minNativeZoom: header.minZoom - offset,
    maxNativeZoom: header.maxZoom - offset,
    maxZoom: lastZoomOf(header),
    ...gridOptions,
  });
  layer.on('tileunload', (event) => event.tile.cancelLoad?.());
  return layer;
}
