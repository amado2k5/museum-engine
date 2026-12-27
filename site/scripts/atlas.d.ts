// The types of the pure part of atlas.js that the checks use.
import type { MapIndex } from '../lib/map-points.ts';
export function readHash(hash: string, own: ((hash: string, index: MapIndex) => unknown) | null, index: MapIndex): { view?: [zoom: number, lat: number, lon: number]; group?: string } | null;
