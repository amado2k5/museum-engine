// Prints the table of scripts (site/lib/scripts.ts) for the typeface tools, which are written in Python:
// { "arab": { "ranges": [[1536, 1791], …], "dir": "rtl" }, … }. One table serves the pages, the typefaces and the check.
import { SCRIPTS } from '../../site/lib/scripts.ts';
console.log(JSON.stringify(Object.fromEntries(SCRIPTS.map((s) => [s.id, { ranges: s.ranges, dir: s.dir }]))));
