// The parts in which a rule of the museum family lives. They return markup, so that the rule is written once: a museum
// styles their classes (`m-…`) in its own way and does not write them again.
import { bounded, date } from '../lib/dates.ts';
import { esc, h, isolate, raw, tagRun, type Raw } from '../lib/html.ts';
import { honorify, newHonState, type HonState } from '../lib/honorific.ts';
import { waitsForReview } from '../../tools/media/lib/published.ts';
import { guarded, hasThumb, markOf, neverShown, picturesOf } from '../lib/labels.ts';
import { scriptById } from '../lib/scripts.ts';
import type { R, Store } from '../lib/store.ts';
import { t } from '../lib/strings.ts';
import type { DateV } from '../../tools/ingest/lib/types.ts';
import { hijriOf, type SourceRow } from './views.ts';

/**
 * A string in another script or language, marked with its language and isolated, so that a screen reader changes its
 * voice and the brackets beside it stay in place. The letters decide the direction, not the tag alone.
 */
export function name(text: string, lang?: string): Raw {
  const m = markOf(text, lang);
  const words = isolate(text);
  if (m.dir) return raw(tagRun(scriptById(m.script!)!, esc(words), m.lang));
  return /-Latn\b/i.test(m.lang) ? h`<i lang="${m.lang}">${words}</i>` : h`<span lang="${m.lang}">${words}</span>`;
}

/** The numbers of the notes that prove a statement, each a link to its row in the list of sources of the page. */
export function cites(...notes: (number | undefined)[]): Raw | '' {
  const list = [...new Set(notes.filter((n): n is number => n !== undefined))];
  return list.length ? h`${list.map((n) => h`<sup class="m-cite"><a href="#src-${n}" aria-label="${t('src.number', n)}">${n}</a></sup>`)}` : '';
}

/** One row of the list of sources: the name, the place in it, the way to the scanned page or the entry, and the day on which it was read. */
export function sourceLine(s: SourceRow): Raw {
  return h`<li id="src-${s.n}" class="m-source">${s.url ? h`<a href="${s.url}">${s.label}</a>` : s.label}${s.loc ? h`, <span class="m-loc">${s.loc}</span>` : ''}${s.note ? h`. ${s.note}` : ''}${
    s.href ? h`. <a href="${s.href}" rel="external">${t('src.see')}</a>` : ''}${s.read ? h` <span class="m-derived">(${s.read})</span>` : ''}</li>`;
}

/** Text of a page with its honorifics: the sign after the first mention of the Prophet Muhammad, the formula after that of each Companion. `state` belongs to the page. */
export function honorific(html: Raw | string, state: HonState = newHonState()): Raw {
  return raw(honorify(typeof html === 'string' ? h`${html}`.s : html.s, state));
}

/** A date with the Hijri year or years beside it, from 622 CE on. The year is computed by the tabular calendar, and the words say so. */
export function hijri(d: DateV): Raw {
  const ah = hijriOf(d);
  return h`${bounded(date(d), d.note)}${ah ? h` <span class="m-derived">${t('rec.hijri', ah)}</span>` : ''}`;
}

/** The small picture of a record for a list, or nothing: a hidden or a veiled picture never stands in a list. */
export function thumb(store: Pick<Store, 'byId'>, r: Pick<R, 'flags' | 'img' | 'x'>, width = 400): Raw | '' {
  const f = hasThumb(store, r) ? store.byId.get(picturesOf(r)[0]!)?.file : undefined;
  if (!f) return '';
  const w = f.w.find((x) => x >= width) ?? f.w.at(-1)!;
  return h`<img class="m-thumb" src="/media/${f.base}-${w}.${f.fmt}" width="${w}" height="${Math.round(w * (f.ow && f.oh ? f.oh / f.ow : 1))}" alt="" loading="lazy" decoding="async">`;
}

type Licences = Store['schema']['licences'];
/**
 * The licence of a picture for its caption: the exact name that the source gives (the fact `licence`: "CC BY-SA 2.0"),
 * else the name of the class. CC BY and CC BY-SA have several versions, each with its own text, so the link goes only to
 * the address that the record itself holds (`x.licence_url`), never to a version that the museum chose.
 */
export function captionLicence(m: { lic?: string; facts?: { k: string; v: unknown }[]; x?: Record<string, unknown> }, classes: Licences | Record<string, { label: string; url?: string }>): { label: string; url?: string } | undefined {
  const cls = m.lic ? classes[m.lic] : undefined;
  const exact = m.facts?.find((x) => x.k === 'licence')?.v;
  if (!cls && !exact) return undefined;
  // Only an address of Creative Commons is taken as the address of a licence; an older "http:" form is the same page.
  const stated = typeof m.x?.licence_url === 'string' ? m.x.licence_url.replace(/^http:\/\//, 'https://') : '';
  const given = /^https:\/\/creativecommons\.org\//.test(stated) ? stated : undefined;
  const url = given ?? (m.lic === 'cc-by' || m.lic === 'cc-by-sa' ? undefined : cls?.url);
  return { label: exact ? String(exact) : cls!.label, ...(url ? { url } : {}) };
}

/**
 * The address of the original picture file at its source, when the record has one that is not the page of the holder. A
 * picture behind a notice has none here: the link would pass by the notice.
 */
export function originalFile(m: { page?: string; src?: { url?: string }[]; flags?: string[] }): string | undefined {
  if (guarded(m)) return undefined;
  const url = m.src?.[0]?.url;
  return url && /^https?:\/\//.test(url) && url !== m.page ? url : undefined;
}

/** The credit of a picture: its maker or holder, its licence, the page of the original and the file at its source. */
export function credit(store: Pick<Store, 'schema'>, m: R): Raw {
  const lic = captionLicence(m, store.schema.licences);
  const original = originalFile(m);
  return h`<span class="m-credit">${t('fig.credit')}: ${m.credit ?? ''}. ${t('fig.licence')}: ${lic?.url ? h`<a href="${lic.url}" rel="license external">${lic.label}</a>` : lic?.label ?? ''}.${
    m.page ? h` <a href="${m.page}" rel="external">${t('fig.original')}</a>.` : ''}${original ? h` <a href="${original}" rel="external">${t('fig.file')}</a>.` : ''}</span>`;
}

/** The notice that stands in the place of a depiction that the museum does not show, with the way to its holder. */
export const withheld = (holderUrl?: string, words = 'notHere.prophet'): Raw =>
  h`<aside class="m-notice"><p>${t(words)}</p>${holderUrl && /^https?:\/\//.test(holderUrl) ? h`<p><a href="${holderUrl}" rel="external">${t('fig.original')}</a></p>` : ''}</aside>`;

/** The film, the sound or the model of a record. It is asked for only when the visitor starts it. */
function player(m: R, poster: string | undefined, ratio: number): Raw | '' {
  const p = m.play;
  if (!p) return '';
  const src = `/media/${p.key}`;
  const tracks = (p.captions ?? []).map((l, i) => h`<track kind="captions" srclang="${l}" src="/media/${p.key.replace(/\.[a-z0-9]+$/, '')}.${l}.vtt"${i ? '' : raw(' default')}>`);
  if (m.kind === 'film') return h`<video class="m-film" controls preload="none"${poster ? h` poster="${poster}"` : ''} width="${p.w ?? 960}" height="${p.h ?? Math.round(960 * ratio)}" src="${src}">${tracks}${t('fig.play.film')}</video>`;
  if (m.kind === 'sound') return h`<audio class="m-sound" controls preload="none" src="${src}">${tracks}${t('fig.play.sound')}</audio>`;
  return h`<p class="m-model"><a href="${src}" data-model>${t('fig.play.model')}</a></p>`;
}

export type FigureOpts = {
  /** The record on whose page the picture stands. A picture is never shown as the picture of a person who is never shown. */
  of?: Pick<R, 'flags' | 'x'>;
  /** The first picture of a page: the browser asks for it early. */
  lead?: boolean;
  /** How wide the picture stands, for the browser's choice of a file. */
  sizes?: string;
  /** A caption and an alt text written by hand. */
  words?: { says: string; alt: string };
};

/**
 * A picture with the room kept for it, its alt text, its caption, its credit and its licence. Two rules live here and in
 * no template:
 * - a depiction of a prophet or of a Companion is never shown. The notice stands in its place, whatever else the record
 *   says; on the page of a person who is never shown there is no picture at all;
 * - human remains stand behind a notice and a blurred preview of 64 pixels. The visitor opens the notice (`<details>`,
 *   so it works without a script) and then asks for the sharp picture. The sharp picture is a link and not an `<img>`:
 *   a browser fetches an `<img>` inside a closed `<details>` when scripts are off.
 */
export function figure(store: Pick<Store, 'byId' | 'schema'>, mediaId: string, o: FigureOpts = {}): Raw | '' {
  if (o.of && neverShown(o.of)) return '';
  // islam.museum withholds the pictures of this record, and nobody has looked yet.
  if (o.of?.flags?.includes('image-withheld') && waitsForReview(o.of)) return withheld(undefined, 'notHere.review');
  const m = store.byId.get(mediaId);
  if (!m) return '';
  // This test comes before every other, so that a record with a file by mistake shows nothing either.
  if (m.flags?.includes('prophet-depiction') || neverShown(m)) return withheld(m.page);
  // Human remains, and what islam.museum withholds, wait until somebody has looked and the list names who and when.
  if (waitsForReview(m)) return withheld(m.page, 'notHere.review');
  // A class of licence that the museum may not copy gives no picture: the check `licences` reports the record.
  if (m.lic && store.schema.licences[m.lic]?.copy === false) return '';
  const f = m.file;
  const says = o.words?.says ?? m.label;
  const alt = o.words?.alt ?? m.desc ?? m.label;
  const caption = h`<figcaption><span class="m-cap">${says}</span> ${credit(store, m)}</figcaption>`;
  if (!f) { const p = m.flags?.includes('human-remains') ? '' : player(m, undefined, 0.5625); return p ? h`<figure class="m-fig">${p}${caption}</figure>` : ''; }
  const ratio = f.ow && f.oh ? f.oh / f.ow : 0.75;
  const src = (w: number) => `/media/${f.base}-${w}.${f.fmt}`;
  const largest = f.w.at(-1)!;
  const mid = f.w.find((w) => w >= 960) ?? largest;
  const high = Math.round(mid * ratio);
  if (m.flags?.includes('human-remains')) {
    return h`<figure class="m-fig m-veil"><details><summary><img class="m-veil-img" src="/media/${f.base}-veil.${f.fmt}" width="64" height="${Math.round(64 * ratio)}" alt=""> <span>${t('veil.summary')}</span></summary><p class="m-veil-open"><a href="${src(mid)}" data-w="${mid}" data-h="${high}" data-alt="${alt}">${t('veil.open')}</a></p></details><p class="m-veil-note">${t('veil.note')}</p>${caption}</figure>`;
  }
  const img = h`<img src="${src(mid)}" srcset="${f.w.map((w) => `${src(w)} ${w}w`).join(', ')}" sizes="${o.sizes ?? '(min-width: 60em) 46rem, 100vw'}" width="${mid}" height="${high}" alt="${alt}"${raw(o.lead ? ' fetchpriority="high"' : ' loading="lazy"')} decoding="async">`;
  const play = player(m, src(mid), ratio);
  return h`<figure class="m-fig${o.lead ? ' m-lead' : ''}">${m.kind === 'film' && play ? play : h`<a href="${src(largest)}">${img}</a>${play}`}${caption}</figure>`;
}
