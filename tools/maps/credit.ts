// The credit of a map, from the layers that are in it (contracts/maps.md, section 3.2). One function writes it: layers in, line out.
// The sentences are those that the licences ask for, letter for letter, so nobody shortens one: there is no short form.

/** What a map was drawn from. A layer that is not in the map is not in its credit. */
export type Drawn = {
  /** The sets of heights of Copernicus: 30 m, 90 m, or both. */
  heights?: readonly (30 | 90)[];
  cover?: boolean; osm?: boolean; naturalEarth?: boolean;
};

/** Articles 6(b) and 6(c) of the licence of each set. The two licences name their product in two ways. */
const copernicus = (product: string): string => `produced using Copernicus ${product} © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. `
  + `The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus ${product}.`;
export const HEIGHTS_30 = copernicus('WorldDEM-30');
export const HEIGHTS_90 = copernicus('WorldDEM™-90');
export const COVER = '© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium';
export const OSM = '© OpenStreetMap contributors';
export const NATURAL_EARTH = 'Made with Natural Earth.';

/** The whole line of a map of the land. */
export function landCredit({ heights = [], cover, osm, naturalEarth }: Drawn): string {
  const out: string[] = [];
  if (heights.includes(30)) out.push(`Relief: ${HEIGHTS_30}`);
  if (heights.includes(90)) out.push(`${heights.includes(30) ? 'Relief at the edge' : 'Relief'}: ${HEIGHTS_90}`);
  if (cover) out.push(`Land cover: ${COVER}, CC BY 4.0.`);
  if (osm) out.push(`Rivers and coast: ${OSM}, ODbL 1.0.`);
  if (naturalEarth) out.push('Seas and land abroad: made with Natural Earth.');
  if (!out.length) throw new Error('a map without a layer has no credit');
  return out.join(' ');
}
