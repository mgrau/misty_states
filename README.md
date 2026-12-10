# Misty States

Text to SVG diagrams of quantum states and circuits in the visual language of
Terry Rudolph's *Q is for Quantum* — qubits as shapes, superpositions inside
cloud outlines, circuits as vertical pipe-and-gate figures.

Type text, get an SVG. Everything runs client-side; nothing is uploaded.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # editor in dist/, library bundle in dist/lib/
npm test         # ~1700 tests
```

TypeScript, Svelte 5, Tailwind 4. The drawing library (`src/core/`) is pure,
DOM-free and has zero runtime dependencies; the editor (`src/app/`) bundles
jsPDF, gifenc and friends at build time.

---

## States

Qubits are `0` (white) and `1` (black). Position picks the shape: circle,
square, triangle, and so on.

| Input | Meaning |
| --- | --- |
| `0` `1` | A single qubit |
| `00\|11` | A superposition (`,` also works) |
| `-1\|0` | Negative amplitude |
| `2*00\|-3*11` | Numeric amplitudes |
| `2i*0\|1` | Imaginary coefficient |
| `0(0\|1)` | Factored product |
| `(0\|1) x (0\|1)` | Explicit tensor product |
| `(0\|1)\|(0\|1)` | Nested clouds |
| `0\|1 = 0\|-1` | Equation (`!=`, `->` also work) |
| `50%: 0(0\|1) : note` | Annotations left and right of `:` |
| `?` | Unknown qubit |
| `"text"` | Label |
| `shape os^` | Set which shape each position draws — twelve: `o s ^ d v * p h x c k q` (circle, square, triangle, diamond, heart, star, pentagon, hexagon, cross, crescent, spade, drop) |
| `0@3` | Force this qubit to shape 3 |

Each line is a row. `#` starts a comment.

## Circuits

Vertical: qubits enter at the top, gates are connected by pipes.

```
in 00
H 1
CNOT 1 -> 2
out calculate
```

| Statement | Meaning |
| --- | --- |
| `H 1` | Single-qubit gate (`X Y Z S T I`, also `PETE` for `H`) |
| `_ 3`, `M _ _` | Blank space: wire 3 not drawn in this layer |
| `I 3 shift=2` | Bend wire 3 two columns right; `I 3 -> 5` bends it to position 5 |
| `X 3 if M1` | Only if wire 1 was measured black (`if M1=0`: white) — any one-wire gate |
| `X 3 off`, `X 3 on` | A switch: off, the gate is drawn faded and does nothing; click its switch in the editor to flip it. Any gate, a measurement included |
| `RZ(90) 1` | Rotation in degrees (`RX`, `RY`, `P`) |
| `CNOT 1 -> 2` | Controlled-NOT (arrow optional; `CX` is an alias) |
| `TOFFOLI 1 2 -> 3` | Two controls (`CCNOT`/`CCX`) |
| `CZ 1 2` | Controlled-Z |
| `CZ 1 2 3` | Controlled-Z on any number of wires — the sign flips where all are black (`CCZ` is three) |
| `CNOT 1=0 -> 2` | A control that acts on white, drawn as an open ring; works on `TOFFOLI`, `CSWAP`, `CGATE` too |
| `CZ 1 2=0` | Any dot of a CZ may act on white, its last one included |
| `CH 1 2`, `CCRZ(90) 1 2 3` | Any gate made controlled: a C in front of its name for each control, the controls' wires written first (`CH 3 -> 1` too). Calculated from the gate's own normalised matrix, so a controlled `RZ` is not a controlled `P` |
| `Cbox "U" 1 2-3`, `Coracle 1 2-3` | A box or a definition's use, controlled. Drawn open, every gate the definition draws takes the controls; collapsed, the box does. `CCNOT`, `CCCX`, `CCSWAP`, `CCGATE` add controls to gates that already have them |
| `SWAP 1 2` | Swap |
| `CSWAP 1 2 3` | Controlled swap / Fredkin (`CSWAP 1 -> 2 3` too) |
| `measure 1 Z` | Measurement (`M` is an alias) |
| `box "U" 1-3` | Custom labelled box |
| `blank 1-2` | Empty frame for students |
| `box "U" 1-3 fill=#e6f0e6` | Painted a colour — `#rrggbb` or a name |
| `"Prep" { … }` | A labelled frame round some gates |
| `def oracle { … }` | Gates defined once, on wires 1 and up |
| `oracle 2-3` | A definition used: framed, on wires 2 and 3 |
| `oracle 2-3 collapsed` | The same as one box, still calculated |
| `"Bomb" 1-2 off { … }` | Everything in the frame switched off (or `on`), with the switch on its tab. Also on a use (`oracle 2-3 collapsed off`), never on a `def` |
| `"Encode" locked { … }` | Locked in the editor: nothing in it can be dragged out, nothing dropped in. Also on a use (`oracle 2-3 locked`) or a whole definition (`def oracle locked {`). Click a frame's padlock to toggle it. The drawing and exports are unchanged |
| `in 00\|11` | Input state above the circuit |
| `out calculate` | Calculated output state |
| `calculate` | The state at this point, worked out |
| `window calculate` | The same, framed and plumbed in |
| `window 2-3 calculate` | The state of wires 2 and 3 alone (`calculate 2-3` unframed) |
| `window blank rows=2` | An empty frame, two rows tall |
| `view 2-3 00\|11` | View of some qubits |
| `header on` | Label columns with shapes |
| `qubits 3` | Set register width (usually inferred) |
| `wires 1 4 5` | Where each wire starts, in columns (otherwise side by side) |
| `tag 2` | Wire 2's shape in outline on its pipe, naming the qubit; `tag` alone tags every wire |
| `coefficients off` | Write a calculated `0\|2*1` as `0\|1\|1` (also a setting) |
| `global phase on` | Keep an overall minus sign or `i` on calculated states (also a setting) |
| `shape ^os` | Per-wire shapes |
| `chart` | Bar chart of amplitudes or probabilities |
| `tabulate` | Outcome table |
| `tabulate 00 = 1/2, 11 = 1/2` | Outcome table written by hand |
| `animate` | CSS animation |
| `HH` | Shorthand: `H 1; H 2` |
| `H H`, `H; H` | Also `H 1; H 2` — gates without wires take the next free ones |
| `CNOT` | `CNOT 1 2` — likewise `CZ`, `SWAP`, `TOFFOLI`, `CSWAP` |
| `H2` | `H 2` — the wire may be glued to the name |
| `;` | Same layer: `H 1; X 2` |
| `---` | Force a new layer |
| `CNOT "Oracle" 1 -> 2` | Named target (replaces ⊕) |
| `CNOT 1 -> 2 "label"` | Named link |
| `CGATE "U" 1 -> 2` | A gate known only by its name — drawn like a named target, not calculated |
| `GATE "U" 1` | The same with no control |
| `CGATE "©" 1 2 colour=#c0262d` | Its own colour for dots, line and box (`color=` too); also on `CNOT`, `CZ`, `X`, `SWAP`, `CSWAP` |
| `answer 010` | Hidden until "Show answer" |
| `step: H 1 : note` | Annotations on a gate line |

### Rows of gates

A row can be written the way it is said. A gate name starts a new gate, so
`H X Z` is `H 1; X 2; Z 3`; a gate that leaves its wire out takes the lowest
wire nobody else on the line is using (`CNOT 1 2 H` puts the H on 3) — or, for
a gate over several wires, the lowest run of them side by side, so `CNOT` is
`CNOT 1 2` and `H CNOT` is `H 1; CNOT 2 3`; and the
wire may be glued to the name, `H2`. After a measurement, `X`, `Y` or `Z` is its
basis rather than a gate: `M X` measures in the X basis, and `M H` measures and
then applies an H. Everything written the long way still means what it did.

```
H H            # H 1; H 2
H X Z          # H 1; X 2; Z 3
H1 CNOT2 3     # H 1; CNOT 2 3
H CNOT         # H 1; CNOT 2 3
M X H          # measure 1 in X; H 2
```

### Colour

`fill=` paints anything with a face to paint: a `box`, a `blank`, a single
gate letter, a rotation, a `measure`, and a `window`. Takes `#rrggbb` or a CSS
colour name. A gate with no box — a controlled gate, a swap, a plain pipe —
says so rather than ignoring it, and a `view` asks to be written as a `window`,
since a colour needs a frame to sit in.

```
box "Oracle" 1-2 fill=#e6f0e6
blank 1-2 fill=salmon
H 1 fill=#ffe9c7
```

### Size

`width=` and `height=` resize any gate, as a multiple of the size it would
otherwise take — `width=2` is twice as wide. A gate made wider takes a layer to
itself, so nothing is ever drawn underneath it, and the wires it reaches across
run over its front so it still reads as acting only on its own. On a plain
pipe, `height=` is how to give a layer room with nothing in it. Both work on a
`window`; a bare `view` is the state itself, with no frame to size.

```
H 2 width=2.5
box "Oracle" 1-3 width=1.4 height=2
I 1 height=3                  # room, and nothing in it
window blank width=2 rows=2
```

### Moving wires

An `I` can bend its wire aside, to show qubits coming together or going their
separate ways — Bob taking his half of a pair across town. `shift=` says how
many columns over (negative for left, fractions allowed); `->` says which
position to go to. The wire turns through two
rounded elbows in a layer of its own and stays where it lands, so everything
after it — gates, windows, the output state, an animation, a drop — follows it
there. The qubit itself is untouched: a bend is still an identity.

Wire *n* starts at position *n* unless a `wires` line says otherwise:
`wires 1 4 5` starts them as `|    | |`. A wire it leaves out starts a column
past the one before it. It goes above the gates.

```
wires 1 4 5        # the pair starts apart from the message
in (0|-1)00
H 2
CNOT 2 -> 3
I 2 -> 2           # Alice takes her half: now | |    |
CNOT 1 -> 2
I 3 shift=-2       # Bob's comes over too
```

Wires may cross — the one moving passes in front — but not collide: they come
to rest at least a column apart, two bends in one layer keep off each other's
stretch, and a bend cannot turn through a gate. A gate covers every wire that
stands between its own, wherever that wire started. A bend cannot be folded
into a `collapsed` box.

### Blank space

`_` is an identity that is not drawn: the wire leaves blank space where its
pipe would run, so a measurement on one output need not stand beside lengths of
pipe on all the others. It takes the next free wire along a row like any gate,
and `_ 2-3` blanks several. Blanks one after another are one stretch of space;
one that runs to the end of the circuit takes the stub with it, so the wire
simply ends where it was last used. Used again further down, the pipe begins
again in open air. The qubit is untouched — only not shown.

```
in 000
box "U" 1-3
M _ _              # measure 1; wires 2 and 3 end at U
```

### Naming a wire

`tag 2` draws wire 2's shape on its pipe, in outline only — neither white nor
black, since it says which physical qubit this pipe is, not what it holds. The
pipe shows through it. `tag 1-3` tags several, and `tag` alone tags every wire.
It takes a short layer of its own and does nothing to the state.

```
wires 1 4 5
tag                # ○    □ △
H 2
CNOT 2 -> 3
I 2 -> 2
tag 2              # the □ is with Alice now
```

### Acting on a measurement

`if M1` after a gate on one wire — `X`, `Z`, a letter, a rotation, a `GATE` —
does it only when wire 1 was measured black, or white with `if M1=0`. The gate
is drawn as itself, and a double line — a wire carrying a result — comes out
of the bottom of the measurement beside its pipe, runs straight down, and turns
across into the gate. Where it turns, a label says what it waits for: `=` and the measured
wire's own shape, filled the way it has to have come out. The line runs behind
any pipes it crosses.

```
M 1; M 2
X 3 if M2
Z 3 if M1
```

The wire has to have been measured in Z above it, and left alone since — a
wire acted on again no longer holds what was read. It is calculated exactly:
each outcome of the measurement gets the gate or not.

### Switching a gate on and off

`on` or `off` after a gate is a switch you flip yourself, not a measurement.
Switched off, the gate is drawn faded, the wires run on through it, and it
does nothing: no calculation, shot or animation sees it. In the editor each
switch is drawn on its gate's top edge, and a click flips the word in the
source. An exported figure has no switches; an off gate is still drawn faded.

```
H 1
"Bomb" 1-2 off {     # a dud; click the switch on the tab for a live bomb
CNOT 1 -> 2
M 2
}
H 1
X 3 on               # any gate, with or without a frame round it
oracle 1-3 collapsed off
```

On a frame or a use, it switches everything inside. A `def` cannot carry
one: each use is switched on its own. A measurement switched off reads
nothing, so a gate waiting on it with `if M1` is then controlled by the qubit
itself. On a row of gates, `H X off Z`, the word belongs to the gate before it.

### Frames and definitions

Braces draw a frame round the gates between them, with an optional label
first. The frame covers the wires its gates use; a range takes in more.
`fill=` colours the inside and `border=` the edge (`border=none` for none).
A frame is only a drawing: the gates in it calculate and animate as they would
without it. Nothing outside packs into a frame's layers, and frames nest.

```
"Prep" {
  H 1
  CNOT 1 -> 2
}
"Oracle" 1-3 fill=#fef3c7 border=#d97706 {
  CNOT 1 -> 3
}
```

`def` writes gates once, on wires numbered from 1, and the name then stands
for them. A use names where those wires go, in order — or none, to leave them
where they were written. It is drawn as its gates in a frame labelled with the
name (or the quoted label after it), or with `collapsed` as a single box that
still does what its gates do. A quoted label on a use names that use in place
of the definition. A definition can be written anywhere in the source and can
use another.

In the editor, clicking a frame folds it — `collapsed` is written on the line
that made it — and clicking the folded box opens it again. Gates a definition
put there are moved with the line that uses it, not one at a time: drag any
of them to move the use, or off to the left to delete it. Each definition
also appears in a Definitions palette above the gates, to drag in as a use,
folded where it can be.

The palette's Control tile — a dot reaching for a gate — is dropped beside
any gate to give it a control on that wire: `H 2` becomes `CH 1 2`, `CNOT 1 2`
becomes `CCNOT 3 1 2`, and on a definition's use, `oracle 2-3` becomes
`Coracle 1 2-3`. Click the dot to make it act on white.

```
def oracle "U_f" fill=#fef3c7 {
  CNOT 1 -> 2
  H 2
}
in 000
oracle 1-2
oracle 2-3 collapsed
calculate
```

### Empty windows

`window blank` — or `window` on its own — draws a frame with nothing in it, for
the state at that point to be drawn in by hand. `rows=N` sets how tall a window
is, counted in rows of qubits: a row is exactly the height a plain row of
qubits takes, so `window blank rows=2` leaves precisely the room two measured
outcomes would. On a window that does show something, `rows=` is a floor, never
a ceiling — it adds room but never crops what is there.

```
window blank rows=2
window 2-3 blank          # just wires 2 and 3
window calculate rows=3   # the state, with room to spare
```

### Windows onto some wires

`window 2-3 calculate` — or `window calculate 2-3`, or `calculate 2-3` with no
frame — works out the state of wires 2 and 3 alone. They have one only when
they are not entangled with the other wires, and a window onto wires that are
says so rather than drawing something that would be read as their state. After
a measurement, outcomes that leave the wires the same way are drawn once; ones
that leave them differently are listed with their odds. A window covers one run
of wires side by side.

```
wires 1 4 5
in (0|1|1)00
H 2
CNOT 2 -> 3
window 2-3 calculate      # the pair, on its own
I 2 -> 2
CNOT 1 -> 2
H 1
M 1; M 2
X 3 if M2
Z 3 if M1
window 3 calculate        # Bob's qubit: the message, whatever Alice saw
```

### Calculated states

`calculate` (or `calc`) computes the state from the input and gates above it.
The arithmetic is exact Gaussian integers — `H` is unnormalised so `H·H = 2I`
and every amplitude stays whole. Rotations at non-right angles produce decimal
coefficients rounded to two places, and so does `T`, which is `P(45)` and is
worked out in floating point the same way. Measurement outcomes that end in the
same state are added together.

`in calculate` runs the circuit backwards; a measurement cannot be undone and
says so. A measurement forward produces one row per outcome with its odds.

### Coefficients

A calculated state writes a whole-number weight as a coefficient, `0|2*1`.
`coefficients off` writes the term that many times instead, `0|1|1` — how the
course writes weights before it introduces numbers. A weight that is not a
whole number keeps its coefficient, and so does one past twelve. Settings has
the same choice; a circuit's own line wins over it. `coefficients on` asks for
numbers whatever the setting says.

### Global phase

A calculated state is drawn with its first term positive. An overall sign
or factor of `i` can't be measured, so by default it is tidied away, and a
NOT then a Z on a white qubit reads `1` rather than `-1`. `global phase on`
keeps it, in the drawn state, the chart, a table and the text alike, for a
figure that exists to show a phase flip. `global phase off` tidies it whatever
the setting says. Settings has the same choice (Tidy phase, Keep phase); a
circuit's own line wins over it. Checking a written `out` against the
calculation ignores the overall phase either way.

### Charts and tables

`chart` draws a bar per basis state — amplitude (coloured, signed) by default,
with any imaginary part as a narrower bar in front of the real one, purple
above the axis and yellow below,
or `chart(probability)` (grey, unsigned). `tabulate` draws an outcome table.
Both go where an output goes.

A table can also be written out by hand — outcomes, `=`, then one value per
column after the outcome, in the order the columns are written. Nothing is
calculated: the values are drawn exactly as typed (`1/2`, `50%`, `0.48`), so a
table can record lab data, show a wrong answer to discuss, or stand alone with
no circuit at all. `_`, or no `=` at all, leaves a cell blank for a student.

```
tabulate 00 = 1/2, 11 = 1/2
tabulate(outcome, amplitude, probability) 00 = 1 1/2, 11 = -1 1/2
tabulate 0|1 = 50%, 0|-1 = 50%
Lab data: tabulate 0 = 48%, 1 = 52% : 1000 shots
tabulate 00, 01, 10, 11
```

### Animation

`animate` makes the state travel through the gates. A superposition is worked
term by term: terms queue above a gate, go through one at a time, then
identical terms merge and opposite ones cancel. A phase (`S`, `T`, `RZ`, `P`)
is written on the term it turns, amplitudes to three significant figures. The
result is a self-contained SVG with CSS keyframes, no JavaScript.

Saving as GIF or MP4 is offered from the toolbar.

### In the editor

Clicking a rotation gate opens a dial: turn it, or type an angle into it —
degrees (`45`, `45°`) or multiples of π (`3π/4`, `pi/2`). For a one-qubit
circuit, the **Bloch** button slides in a sphere showing the qubit's path, gate
by gate in the gates' colours; it follows the dial as it turns and keeps time
with an animation or the stepper. Calculate and Animate, in the corner of the
drawing, each add their line to the source and take it away again.

**Shot** runs the circuit once, the way an experiment would: a pulse of light
runs down the pipes, and as it passes each measurement the box shows what it
read — one way, with the Born rule's odds — in the wire's own shape. A circuit with no measurement is read on every wire at the
end, and the record is drawn where the output goes, captioned *shot*. The
**Shots** drawer keeps the tally: a bar per outcome, a tick where the odds say it
is heading, and a run of 100 shots spread over two seconds to watch the bars
settle onto their ticks. An edit to the source starts the tally over.

Clicking a control's dot turns it between acting on black (a filled dot, `1`)
and acting on white (an open ring, `1=0`) — on every dot of a controlled-Z, the
last one too. Clicking anywhere else on a controlled gate moves its `⊕` to the
next wire it covers.

### Themes

Three themes — **solid** (default, shaded), **flat** (line art), **isometric**
(extruded 3D). Geometry is identical; only shading differs.

---

## Versioning

Semantic versioning. Currently `0.x.y` — the notation is settled (140 figures
depend on it) but the API may still move.

| | |
| --- | --- |
| **major** | Notation break or published export removed |
| **minor** | New notation, new exports, new options |
| **patch** | Fixes that change neither |

Every exported figure is stamped with its version in `<metadata>`.

---

## Project layout

```
src/core/               the drawing library (zero runtime deps)
  index.ts              render(source, options) → SVG
  api.ts                convenience/UMD surface (MistyStates.svg, etc.)
  kernel.ts             parser + simulator + editing rules
  version.ts            the version literal
  state/                state AST, parser, layout
  circuit/              circuit AST, parser, simulator, layout, editing
    simulate.ts         simulation: exact integers, floats where an angle needs them
    reference.ts        independent dense-matrix cross-check
    edit.ts             drag-and-drop editing rules
  render/               primitives → themed SVG
  chart/                bar chart layout
  ui/board.ts           framework-agnostic drag layer
  bloch.ts              one qubit's path on the Bloch sphere
  mode.ts               telling a circuit from a bare state
  shapes.ts, svg.ts, gates.ts, check.ts, conceal.ts, metadata.ts, url.ts

src/app/                the editor (Svelte 5, bundles jsPDF etc.)
  export.ts             SVG/PNG/PDF download and clipboard
  movie.ts              GIF/MP4 encoding
  library.ts            library data model
  library-yaml.ts       YAML import/export
  library-store.svelte.ts  persistence and editing
  route.ts              URL routing
  angle.ts              the rotation dial's π labels, and reading a typed angle
  components/           Svelte UI components

src/
  App.svelte            the editor
  Viewer.svelte         bare image view for ?format=

scripts/
  boundary.mjs          enforces src/core → src/app boundary
```

---

## Library entry points

```jsonc
"exports": {
  ".":        "./src/core/api.ts",       // MistyStates.svg(), etc.
  "./render": "./src/core/index.ts",     // render(), themes, palettes
  "./kernel": "./src/core/kernel.ts",    // parser, simulator, editing
  "./ui":     "./src/core/ui/board.ts"   // drag layer (needs a browser)
}
```

Points at source — a consumer's build compiles it and types come free.
`public.test.ts` pins every exported name against a literal list.

### JavaScript API

```js
import MistyStates from 'misty-states'

MistyStates.svg('00|11')                           // SVG string
MistyStates.svg('00|11', { theme: 'flat' })        // with options
MistyStates.render('qubits 2\nH 1')               // { svg, kind, width, height, ... }
MistyStates.svgDataUrl('00|11')                    // data: URL
await MistyStates.pngBlob('00|11')                 // Blob (browser only)
await MistyStates.pngDataUrl('00|11')              // data: URL (browser only)
MistyStates.detectMode('H 1')                      // 'circuit'
MistyStates.themes                                 // ['solid', 'flat', 'isometric']
MistyStates.shapes                                 // ['circle', 'square', ...]
```

Options: `theme`, `dark`, `accent`, `scale`, `background`, `shapeOrder`, `step`,
`check`, `dial`, `factorCalculated`, `exactOdds`, `keepSign`. `accent` is a
`#rrggbb` colour for control dots, the lines joining them, `⊕`, swaps, named
gates and frames, in place of the theme's blue. Parse errors
throw with the column-level message the editor shows.

### Alt text

Every render describes itself in words, for a screen reader:

```js
const r = MistyStates.render('in 00\nH 1\nCNOT 1 -> 2\nout ??')
r.alt
// 'A circuit on two qubits, left to right circle and square. Input: white
//  circle white square. H on the circle. CNOT from the circle to the square.
//  Output: unknown circle unknown square.'
r.description   // undefined: the alt is already the whole description
```

The description says what the figure shows: each qubit as its colour and shape,
each gate by name and the wires it acts on, in order. How it is drawn (fills,
frames' colours, themes, fading) is left out. It is read off the drawing after
`answer` has hidden what it hides, so a question's alt text never gives its
answer away.

`alt` stays within `altLength` characters (240 unless given, where
accessibility checkers start to flag alt text). A circuit too big to fit gets
a summary there instead, with the step-by-step version in `description`, for a
long description beside the figure.

The SVG carries it too, as `role="img"`, a `<title>` and, when shortened, a
`<desc>`, so a file keeps its description wherever it is copied.

| Option | |
| --- | --- |
| `alt: '…'` | Use this text instead, as given. |
| `altLength: 120` | A different budget. |
| `embedAlt: false` | Leave the SVG without `role`, `<title>` and `<desc>`. The editor does this, since it keeps the diagram's name in the `<title>`. |

### Kernel

```ts
import { parseCircuit, simulate, canonical, insertGate } from 'misty-states/kernel'

const doc = parseCircuit('qubits 2\nin 00\nH 1\nCNOT 1 -> 2')
const amps = simulate(doc, doc.layers.length)
const terms = canonical(amps)  // [['00', {re:1,im:0}], ['11', {re:1,im:0}]]

// One qubit on the Bloch sphere: a point per layer, and the turn between them.
const path = blochOf('in 0\nH 1\nT 1')
blochAt(path, 1.5)             // halfway through the T
```

### Drag layer

```ts
import { createBoard } from 'misty-states/ui'

const board = createBoard({
  preview: () => element,
  view: () => ({ source, geometry, qubits, spots }),
  onpreview: (edit) => { /* draw the preview */ },
  oncommit: (edit) => { source = edit.source },
  onchange: (state) => { /* update carry indicator */ },
})
```

Framework-agnostic. Four callbacks in, four methods out (`press`,
`carryNew`, `beforeRender`, `afterRender`).

---

## Export

**Drag** the figure straight into PowerPoint, Keynote, Word or Finder — grab
any empty part of it and drag out (a press on a gate still edits). A still
figure drags as an SVG (the default) or a PNG, per Settings → *Drag a still
out as*; an animation drags as a GIF, the one still-image format that carries
the motion and drops onto a slide. **Copy** — PNG image (default), SVG image,
SVG markup, data URLs. **Save** — PDF (default, vector), SVG, PNG, and GIF/MP4
for an animation. **Open** — drop or pick any file saved from this app to
reopen it with its source.

Every image format embeds the source and name, so a file found later is
editable.

Everything lands on a slide at one size, which takes a different trick per
format because a slide sizes each differently. A PNG declares its resolution
(the Settings dpi — a whole multiple of 96, 288 by default) so it shrinks back
to its true footprint. An exported SVG states its size in inches, since a bare
number is read differently by different programs. A GIF or video can state no
resolution at all, and PowerPoint places one by its pixels at 72 to the inch,
so those are drawn at ¾ size to land where the rest do. The result is that a
PNG, an SVG, a GIF and an MP4 of the same figure all drop onto a slide the same
size.

PDFs are banded (gradient rectangles drawn as solid strips) so they render
correctly in Apple Preview when embedded via `\includegraphics`.

Cloud outlines are seeded, so the same input always gives the same output.

## URLs

```
?src=00|11                  the editor, pre-loaded
?format=svg&src=00|11       the diagram alone
?format=png&src=00|11       rasterised
?format=pdf&src=00|11       a PDF in the browser's viewer
?src=00|11&accent=c0262d    with the gate colour changed (hex, no #)
```

Generated links keep `|`, `(`, `)`, `;`, `:` readable rather than
percent-encoding them, so a URL stays legible. A circuit's arrow is the
exception — its `>` is escaped as `%3E`, because auto-linkers and HTML end a
URL at `>`. These are client-side renders, not HTTP image responses.

## The library

No built-in library. Name a diagram and save it, import a YAML file, or let
the dev server seed from `library.yaml` (not committed — it holds course
material). The library persists in `localStorage` and can be edited,
reordered, grouped and exported from Settings.
