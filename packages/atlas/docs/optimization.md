# Atlas optimization backlog

Running list. Add items as we find them; do not optimize before the capability works.

## Hit-testing

**Needed**

- Cache `DrawingSource[]` and `DrawingGeometry` per drawing revision + projection.
- Add a per-pane spatial index (uniform grid or R-tree) over drawing bounds/hit regions.
- Reuse the study timeline already built for painting; build `Map<elementId, element>` per output.
- Cache price labels by revision.
- Keep pane/scale hit-tests linear — there are only a few.

**Why**

Hit-testing is currently linear and allocation-heavy: drawing sources and geometry are rebuilt on every pointer move, study timelines and output arrays are rebuilt per hit, and price labels are recomputed per hit. That is fine for tens of objects, but pointer latency will grow with the 97-tool target.

**Not changing**

The geometry math stays exactly as it is. This is indexing and caching only.
