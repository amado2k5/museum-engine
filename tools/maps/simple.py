"""Make the shapes of a coverage simpler within a hard limit in metres (contracts/maps.md, section 6).

Every line that two units share is one arc and is made simpler once, so there is no gap and no overlap between two neighbours. All arcs are
made simpler together: none may cross another. A point goes only when it lies nearer than the limit to the line that stays, and the result is
measured again after the coordinates are rounded. Where two lines would touch, or an island or an enclave would vanish, that spot keeps more points.
"""
from __future__ import annotations

import math

import numpy as np

METRES = 111_195.0     # one degree of latitude


def plane(lats) -> np.ndarray:
    """What makes metres of degrees. The degree of longitude is that of the latitude nearest to the equator, so no distance comes out too small."""
    low, high = float(np.min(lats)), float(np.max(lats))
    nearest = 0.0 if low <= 0 <= high else min(abs(low), abs(high))
    return np.array([METRES * math.cos(math.radians(nearest)), METRES])


def _rings(shapes) -> tuple[list[np.ndarray], list[tuple[int, int]]]:
    """Every ring as its points without the last, which repeats the first; and for each its unit and its polygon."""
    rings, owner = [], []
    number = 0
    for unit, shape in enumerate(shapes):
        for part in getattr(shape, "geoms", [shape]):
            if part.geom_type != "Polygon" or part.is_empty:
                continue
            for ring in (part.exterior, *part.interiors):
                c = np.asarray(ring.coords)[:, :2]
                keep = np.ones(len(c), bool)
                keep[1:] = (c[1:] != c[:-1]).any(axis=1)
                rings.append(c[keep][:-1])
                owner.append((unit, number))
            number += 1
    return rings, owner


class Coverage:
    """The shapes as rings of numbered points, so that a point that two units share is one point; and the arcs between the points where lines meet."""

    def __init__(self, shapes):
        rings, self.owner = _rings(shapes)
        self.count = len(shapes)
        starts = np.concatenate([[0], np.cumsum([len(r) for r in rings])])
        self.points, ids = np.unique(np.vstack(rings), axis=0, return_inverse=True)
        ids = ids.reshape(-1)
        after = np.arange(1, len(ids) + 1)
        after[starts[1:] - 1] = starts[:-1]
        edges = np.unique(np.sort(np.column_stack([ids, ids[after]]), axis=1), axis=0)
        # A point where another number of lines than two comes together is the end of an arc.
        self.node = np.bincount(edges.reshape(-1), minlength=len(self.points)) != 2
        self.scale = plane(self.points[:, 1])
        self.rings = [ids[a:b] for a, b in zip(starts[:-1], starts[1:])]
        arcs: dict[bytes, np.ndarray] = {}
        for ring in self.rings:
            ends = np.flatnonzero(self.node[ring])
            turn = ends[0] if len(ends) else int(np.argmin(ring))
            line = np.append(np.roll(ring, -turn), ring[turn])
            for a, b in zip((cuts := np.append(ends - turn if len(ends) else [0], len(ring)))[:-1], cuts[1:]):
                arc = line[a:b + 1]
                if (arc[-1], arc[-2]) < (arc[0], arc[1]):
                    arc = arc[::-1]
                arcs.setdefault(arc.tobytes(), arc)
        self.arcs = list(arcs.values())

    def kept(self, metres: float) -> np.ndarray:
        """Which points stay, when no point that goes lies farther than `metres` from its new line and no line crosses another."""
        import shapely

        flat = self.points * self.scale
        lines = shapely.linestrings(np.vstack([flat[a] for a in self.arcs]), indices=np.repeat(np.arange(len(self.arcs)), [len(a) for a in self.arcs]))
        made = shapely.get_coordinates(shapely.simplify(shapely.multilinestrings(lines), metres, preserve_topology=True))
        row = np.dtype([("x", float), ("y", float)])
        stay = np.isin(np.ascontiguousarray(flat).view(row).reshape(-1), np.ascontiguousarray(made).view(row).reshape(-1))
        return stay | self.node

    def shapes(self, points: np.ndarray, kept: np.ndarray) -> tuple[list, list[int]]:
        """The units from the points that stay; and the numbers of the rings that have no area any more."""
        import shapely
        from shapely.geometry import Polygon

        lost: list[int] = []
        polygons: dict[int, tuple[int, list]] = {}
        for i, ((unit, number), ring) in enumerate(zip(self.owner, self.rings)):
            c = points[ring[kept[ring]]]
            c = c[(c != np.roll(c, 1, axis=0)).any(axis=1)]
            if len(c) < 3 or _area(c) == 0:
                lost.append(i)
            else:
                polygons.setdefault(number, (unit, []))[1].append(np.vstack([c, c[:1]]))
        if lost:
            return [], lost
        units: list[list] = [[] for _ in range(self.count)]
        for unit, rings in polygons.values():
            units[unit].append(Polygon(rings[0], rings[1:]))
        return [p[0] if len(p) == 1 else shapely.multipolygons(p) for p in units], lost


def _area(c: np.ndarray) -> float:
    d = c - c[0]
    return abs(float((d[:, 0] * np.roll(d[:, 1], -1) - np.roll(d[:, 0], -1) * d[:, 1]).sum()))


def shift(before, after) -> float:
    """The largest distance in metres between the lines of two shapes, measured from the points of each to the other line."""
    import shapely

    scale = plane(shapely.get_coordinates(before)[:, 1])
    a, b = (shapely.boundary(shapely.transform(g, lambda c: c * scale)) for g in (before, after))
    most = 0.0
    for one, other in ((a, b), (b, a)):
        shapely.prepare(other)
        # Between two points of the line as well: a point at least every 100 m.
        dense = shapely.segmentize(one, 100.0)
        most = max(most, float(shapely.distance(other, shapely.points(shapely.get_coordinates(dense))).max()))
    return most


def faults(before, after) -> list:
    """The spots where a shape is not valid, or where two neighbours meet otherwise than in a common line although they did before."""
    import re

    import shapely

    spots = []
    for reason in shapely.is_valid_reason(np.asarray(after, object)[~shapely.is_valid(after)]):
        at = re.search(r"\[(\S+) (\S+)\]", reason)
        spots.append(shapely.Point(float(at[1]), float(at[2])) if at else None)
    if spots:
        return spots
    was, now = (shapely.union_all(shapely.coverage_invalid_edges(x)) for x in (before, after))
    return [] if now.is_empty or not was.is_empty else list(shapely.get_parts(now))


# What a spot gets where two lines would touch or a ring would vanish, one after the other: all points within so many metres, with so many decimals.
STEPS = ((300, 4), (1500, 4), (300, 5), (300, 6), (1500, 6), (5000, 8))
DECIMALS = 4


def simpler(coverage: Coverage, before: list, metres: float, most: float) -> tuple[list, float]:
    """The shapes made simpler by about `metres`, and the largest shift that was measured. Never more than `most`: then the tool stops."""
    import shapely

    c = coverage
    kept, step = c.kept(metres), np.zeros(len(c.points), int)
    points = np.round(c.points, DECIMALS) + 0.0
    tree = None
    while True:
        out, lost = c.shapes(points, kept)
        near = [c.rings[i] for i in lost]
        if not lost:
            spots = faults(before, out)
            if not spots:
                break
            tree = tree or shapely.STRtree(shapely.points(c.points * c.scale))
            near = [tree.query(shapely.transform(s, lambda p: p * c.scale), predicate="dwithin", distance=STEPS[0][0]) for s in spots if s is not None]
        moved = False
        for ids in near:
            level = int(step[ids].max()) if len(ids) else len(STEPS)
            if level == len(STEPS):
                continue
            moved = True
            reach, decimals = STEPS[level]
            step[ids] = level + 1
            if not lost and reach > STEPS[0][0]:
                ids = tree.query(shapely.multipoints(c.points[ids] * c.scale), predicate="dwithin", distance=reach)
            kept[ids] = True
            points[ids] = np.round(c.points[ids], decimals) + 0.0
        if not moved:
            raise SystemExit("the shapes cannot be made simpler without an overlap, a gap or a lost island")
    far = max(shift(a, b) for a, b in zip(before, out))
    if far > most:
        raise SystemExit(f"the shapes moved by {far:.0f} m, and the most is {most:.0f} m")
    return out, far
