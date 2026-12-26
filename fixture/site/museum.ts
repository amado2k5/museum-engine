// The test museum has no design of its own: it uses the reference theme (the check `own-design` allows it here alone).
import type { Museum } from '../../site/kit/museum.ts';
import reference from '../../site/reference/museum.ts';

// Testland shows its areas as shires, so that the tests and the checks see a class with an address of its own (`standsFor`).
export default { ...reference, standsFor: { area: (r) => `/shire/${r.slug}/` } } satisfies Museum;
