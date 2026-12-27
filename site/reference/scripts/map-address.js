// The example of a museum's own form of an address of the map: "#towns" shows the group of that name alone. A museum writes its own
// file, for its own forms. The function is pure and asks no network (contracts/maps.md, section 6a).

/** `hash` stands without its "#". null: this is no form of mine. */
export function readAddress(hash, index) {
  return index.groups.some((g) => g.id === hash) ? { group: hash } : null;
}
