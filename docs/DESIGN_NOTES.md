# Design notes — why THE HUSH looks and feels the way it does

These are the references and decisions behind the current polish pass, kept so later changes do
not quietly regress into the rejected version.

## References used

- **taste-skill** — Leonxlnx, <https://github.com/Leonxlnx/taste-skill>. One idea per screen; let the
  world be the key art; roughly 60–80 words per screen; a small set of type sizes and spacing steps;
  hover lift of ~2 px; quiet micro-interactions instead of constant motion; no gradient soup, no
  generic glassmorphism, no decorative noise that competes with the game.
- **emil-design-eng** — Emil Kowalski, <https://github.com/emilkowalski/skills>. Custom easings rather
  than linear/ease defaults; UI feedback under ~300 ms; `scale(0.97)` on press; hover states only
  behind `@media (hover: hover) and (pointer: fine)`; gentler transitions under
  `prefers-reduced-motion`; animate transform/opacity, not layout; no `transition: all`.
- **Game-feel fundamentals** — coyote time, jump buffering, variable jump height (release early to
  cut the leap), squash and stretch on landing, camera velocity look-ahead, and a sonar wave that
  reveals edges before faces. Every one of these is implemented, not merely planned.

## Shipped decisions

**Typography.** Instrument Serif for display and the HUD's section line; IBM Plex Sans (variable)
for body and labels; IBM Plex Mono for numbers, controls and micro-copy. The title is a lockup:
lowercase italic `the` over a very large `hush`. Buttons are square-ish, hairline-ruled and lift 2 px
on hover; they press to 0.97. There are no pill buttons, no neon gradients, no floating cards.

**Palette and light.** Near-black water, bone-white type, a single pale cyan for the sonar and a
muted sea-green for life. No red, no flashing; full-screen brightness changes ramp over 300 ms or
more. The scene is deliberately dark: low hemisphere/ambient/rim light, dense fog, dim checkpoints.
Light is information — the pulse, lamp shelves, echoes and the lighthouse are the only things that
raise their voice.

**The two verbs are separate.** Space is leap; E/F/left click is pulse. This removes the accidental
ping on every jump and makes the resource economy legible. The title's control grid says
`space / leap · hold` and `e / send a pulse`; touch has a stick plus separate LEAP and PULSE buttons.

**Tutorial.** The first descent only (`save.hasPlayed === false`) shows four short, contextual lines
with a `first descent · n / 4` kicker: move, press E, leap and hold, then stand still to recharge.
It ends with “the dark is open…”. It never blocks input, never pauses the game and disappears after
the first run. Repeat runs get a one-line control reminder instead.

**Level.** Thirty small islands, centre gaps 6.6–9.7 m (edge gaps ~3.0–4.4 m), rises −2.6 to +0.5 m,
start and goal 7×7 m. Checkpoints every six platforms; six echoes hang just past alternating edges at
head height; every fifth stone is a self-lit lamp landmark. The opening pulse is free. Three new
shelves in a row complete a resonance chain and return one pulse; standing still recharges one every
3.5 s. Falling is soft: fade to black, respawn at the last checkpoint, keep the run going.

**Mobile.** A virtual stick on the left, drag-to-look on the canvas, round LEAP and PULSE buttons on
the right. Hint copy adapts (“push the stick…”, “press pulse.”). Panels stack; settings become an
aligned label/control/value list rather than overlapping absolute labels.

**Motion.** UI transitions 140–260 ms with custom cubic-bezier curves; hover lift 2 px; active scale
0.97; `prefers-reduced-motion` shortens and flattens transitions. In-game: camera look-ahead,
landing squash/stretch, expanding fresnel sonar shells, echo halos, thin sonar pips and resonance
dots in the HUD.
