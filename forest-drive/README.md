# Golden Hour — Forest Drive

A playable first-person drive down a wet dirt track through a sparse forest at sunset, rendered with a
hand-written filmic pipeline on top of three.js (WebGL 2). No assets: every texture, tree, sky and sound is procedural.

## Run

Open `index.html` (self-contained, works from `file://`), click **Start engine**.
Add `?q=low` to the URL for a lighter 2K shadow map and lower render scale. The renderer also adapts its resolution to keep the frame rate up.

| Key | Action |
| --- | --- |
| `W` / `↑` | throttle |
| `S` / `↓` | brake, then reverse |
| `A D` / `← →` | steer |
| `Space` | handbrake |
| drag mouse | look around (springs back) |
| `C` | cinema bars · `M` mute · `R` back on the road · `H` hide hints · `P` pause |

## What's in the frame

**Cockpit** – dash, binnacle, steering wheel that turns with the front wheels, glowing canvas gauges (rpm, speed, gear, fuel),
a nav screen, A-pillars, mirrors, a clear-coat metallic hood with dust-speckled roughness, a faint mirrored image of the dash in the glass,
and sun-lit dust motes that float in the cabin light (they only glow where the sun beam actually crosses the cabin).

**Light & atmosphere** – low sun (8° elevation) on the left. Sky is a real single-scattering **Rayleigh + Mie** integration
(Nishita), with a lit cloud deck. The same atmosphere function colours the **distance fog** (aerial perspective, denser near the ground,
warm toward the sun), builds the **PMREM image-based lighting**, and gives the sun its orange transmittance colour.
A 4096² directional shadow map (snapped to texels, so no shimmering) casts long tree shadows across the track and *into the cabin* (pillar and wheel shadows on the dash).
Screen-space **god rays** march toward the sun through foliage gaps.

**Camera** – the whole scene renders to an MSAA half-float HDR target, then: aerial fog → depth-of-field (gather bokeh, cockpit kept in focus,
autofocus that pulls with speed) → **anamorphic horizontal streak** (cascaded blur from a bright pass) + halation bloom + faint ghosts →
**chromatic aberration** → windscreen-dirt-modulated glare → exposure adaptation when the sun is in frame → teal/amber grade →
**ACES filmic** tone mapping → vignette → **film grain**.

**PBR & terrain** – procedural height-field terrain (hills, ditches, crown on the road) streamed around the car; the ground shader builds wheel ruts,
puddles (near-zero roughness, so they mirror the sky), wet/dry dirt, leaf litter and moss with bump-mapped detail. Trees and grass are instanced
alpha-tested cards with **wind sway** (also in the shadow pass), backlit leaf translucency and per-instance colour.

**Driving** – a slip-angle tyre model with a friction circle (understeer, power-slide, handbrake turns), auto gearbox with engine braking,
surface-dependent grip, tree collisions, and a spring/damper suspension that follows the terrain under all four wheels with load transfer.
The camera has head inertia and speed/surface-dependent shake.

## Develop

```bash
npm install
npm run build   # bundles src/ + three.js into index.html
```
