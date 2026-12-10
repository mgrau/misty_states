/**
 * Words for a drawing: the text a screen reader speaks in its place.
 *
 * Says what the figure shows, not how it is drawn. A gate is its name and the
 * wires it acts on; a qubit is its colour and its shape. Colours of boxes,
 * frames, themes and fading are drawing and are left out.
 *
 * Reads the document that is drawn, after the answer has been hidden, never
 * the one the answer was worked out from. A question's description cannot
 * give its answer away, because the words come from the same unknowns the
 * picture shows.
 *
 * Two lengths, because a screen reader's alt text has a budget (many checkers
 * flag past 240 characters) and a large circuit does not fit in one. `alt` is
 * always within the budget; `long` is the whole description, and is there only
 * when `alt` had to be shortened to fit.
 */

import type { CircuitDoc, Gate, Frame } from './circuit/ast'
import type { Factor, Product, StateDoc, StateRow, Term } from './state/ast'
import { productWidth, qubitWidth } from './state/ast'
import { DEFAULT_SHAPE_ORDER, shapeAt, type ShapeName, type ShapePick } from './shapes'

export interface Description {
  /** Within the length budget. */
  alt: string
  /** The full description, when `alt` had to be cut down from it. */
  long?: string
}

export const DEFAULT_ALT_LENGTH = 240

const NUMBER_WORDS = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve',
]
const count = (k: number) => NUMBER_WORDS[k] ?? String(k)
const plural = (k: number, word: string) => `${count(k)} ${word}${k === 1 ? '' : 's'}`
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const sentence = (s: string) => (/[.?!]$/.test(s) ? s : s + '.')

/** "a, b and c". */
function list(items: string[], joiner = 'and'): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} ${joiner} ${items[items.length - 1]}`
}

/** Which shape a register slot draws with, by the same rule the layouts use. */
function shapePicker(picks: ShapePick[] | undefined, order: ShapeName[]): (slot: number) => ShapeName {
  return (slot) => {
    const p = picks?.[slot]
    if (p === undefined) return shapeAt(slot, order)
    if (typeof p === 'number') return shapeAt(p, order)
    return p
  }
}

/* ------------------------------------------------------------- states --- */

type Shape = (slot: number) => ShapeName

function factorWords(f: Factor, slot: number, shape: Shape): string {
  switch (f.kind) {
    case 'qubit': {
      const name = f.shapeIndex !== undefined ? shapeAt(f.shapeIndex) : shape(slot)
      const colour = f.value === 'unknown' ? 'unknown' : f.value === 1 ? 'black' : 'white'
      return `${colour} ${name}`
    }
    case 'cloud':
      return `a misty state of (${cloudWords(f.terms, slot, shape)})`
    case 'label':
      return `“${f.text}”`
    case 'op':
      return 'times'
  }
}

function factorsWords(factors: Factor[], slot: number, shape: Shape): string {
  const words: string[] = []
  let at = slot
  for (const f of factors) {
    words.push(factorWords(f, at, shape))
    at += qubitWidth(f)
  }
  // A product with a cloud in it is a list of parts; a plain row is one pattern.
  return words.join(factors.some((f) => f.kind === 'cloud') ? ', ' : ' ')
}

/** A product too long to say whole: how many terms, and how many negative. */
function briefProduct(p: Product, shape: Shape, slot: number): string {
  const parts = p.factors.map((f) => {
    if (f.kind !== 'cloud') return factorWords(f, slot, shape)
    const minus = f.terms.filter((t) => t.sign === -1).length
    return `a misty state of ${plural(f.terms.length, 'term')}` +
      (minus ? `, ${count(minus)} of them negative` : '')
  })
  let body = parts.join(', ')
  if (p.caption) body = `${p.caption}: ${body}`
  return body
}

function weight(t: Term): string {
  const size = t.coeff !== undefined && t.coeff !== 1 ? String(t.coeff) : ''
  if (t.imaginary) return `${size}i times `
  return size ? `${size} times ` : ''
}

/** The terms of a superposition: "A, plus B, minus C". */
function cloudWords(terms: Term[], slot: number, shape: Shape): string {
  return terms
    .map((t, i) => {
      const body = weight(t) + factorsWords(t.factors, slot, shape)
      if (i === 0) return (t.sign === -1 ? 'minus ' : '') + body
      return (t.sign === -1 ? 'minus ' : 'plus ') + body
    })
    .join(', ')
}

/** All white, all black or all unknown, for a plain row of three or more. */
function uniform(p: Product): string | null {
  if (p.factors.length < 3 || !p.factors.every((f) => f.kind === 'qubit')) return null
  const values = new Set(p.factors.map((f) => (f.kind === 'qubit' ? f.value : null)))
  if (values.size !== 1) return null
  const v = [...values][0]
  return v === 'unknown' ? 'unknown' : v === 1 ? 'all black' : 'all white'
}

function productWords(p: Product, slot: number, shape: Shape): string {
  // A product that is one cloud is a superposition, said as one.
  const only = p.factors.length === 1 && p.factors[0].kind === 'cloud' ? p.factors[0] : null
  let body = uniform(p) ??
    (only ? `a misty state of ${cloudWords(only.terms, slot, shape)}` : factorsWords(p.factors, slot, shape))
  if (p.caption) body = `${p.caption}: ${body}`
  if (p.note) body = `${body} ${/^\(.*\)$/.test(p.note) ? p.note : `(${p.note})`}`
  return body
}

const RELATIONS: Record<string, string> = {
  '=': 'equals', '!=': 'does not equal', '≠': 'does not equal',
  '->': 'becomes', '→': 'becomes',
}

function rowWords(row: StateRow, slot: number, shape: Shape): string {
  let out = productWords(row.sides[0], slot, shape)
  row.sides.slice(1).forEach((side, i) => {
    out += ` ${RELATIONS[row.relations[i]] ?? row.relations[i]} ${productWords(side, slot, shape)}`
  })
  return out
}

function briefRow(row: StateRow, slot: number, shape: Shape): string {
  let out = briefProduct(row.sides[0], shape, slot)
  row.sides.slice(1).forEach((side, i) => {
    out += ` ${RELATIONS[row.relations[i]] ?? row.relations[i]} ${briefProduct(side, shape, slot)}`
  })
  return out
}

function rowsWords(rows: StateRow[], slot: number, shape: Shape): string {
  return rows.map((r) => rowWords(r, slot, shape)).join('; ')
}

/* ----------------------------------------------------------- circuits --- */

function wireNamer(doc: CircuitDoc, order: ShapeName[]): (q: number) => string {
  const shape = shapePicker(doc.shapePicks, order)
  const names = Array.from({ length: doc.qubits }, (_, i) => shape(i))
  // Past twelve wires the shapes come round again, and a name stops naming one.
  const unique = new Set(names).size === names.length
  return (q) => (unique ? `the ${names[q - 1]}` : `wire ${q}`)
}

function controlWords(controls: number[], open: number[] | undefined, wire: (q: number) => string): string {
  return list(controls.map((c) => wire(c) + (open?.includes(c) ? ' (acting on white)' : '')))
}

function gateName(label: string): string {
  return label === 'X' ? 'NOT' : label
}

/** One gate, or null for one that does nothing worth saying. */
function gateWords(g: Gate, wire: (q: number) => string, shape: Shape): string | null {
  let words: string | null = null
  switch (g.kind) {
    case 'identity':
    case 'tag':
      return null
    case 'single': {
      const name = gateName(g.label) + (g.angle !== undefined ? ` ${g.angle} degrees` : '')
      words = `${name} on ${wire(g.qubit)}`
      if (g.controls?.length) words += `, controlled by ${controlWords(g.controls, g.open, wire)}`
      break
    }
    case 'controlled': {
      const named = g.label && !g.labelOnLink ? ` “${g.label}”` : ''
      if (g.phase) {
        const all = [...g.controls, g.target]
        words = `CZ${named} between ${controlWords(all, g.open, wire)}`
      } else if (g.custom) {
        words = `gate${named} on ${wire(g.target)}`
        if (g.controls.length) words += `, controlled by ${controlWords(g.controls, g.open, wire)}`
      } else if (!g.controls.length) {
        words = `NOT${named} on ${wire(g.target)}`
      } else {
        words = `CNOT${named} from ${controlWords(g.controls, g.open, wire)} to ${wire(g.target)}`
      }
      if (g.label && g.labelOnLink) words += `, labelled “${g.label}”`
      break
    }
    case 'swap':
      words = `SWAP of ${wire(g.qubits[0])} and ${wire(g.qubits[1])}`
      if (g.controls?.length) words += `, controlled by ${controlWords(g.controls, g.open, wire)}`
      break
    case 'measure':
      words = `measure ${wire(g.qubit)}` + (g.basis && g.basis !== 'Z' ? ` in the ${g.basis} basis` : '')
      break
    case 'box': {
      const on = list(g.qubits.map(wire))
      words = g.blank || !g.label ? `a blank gate on ${on}` : `“${g.label}” on ${on}`
      if (g.controls?.length) words += `, controlled by ${controlWords(g.controls, g.open, wire)}`
      break
    }
    case 'view': {
      const on = list(g.qubits.map(wire))
      if (g.blank || !g.rows?.length) words = `a blank window on ${on}`
      else words = `${on} at this point: ${rowsWords(g.rows, g.qubits[0] - 1, shape)}`
      break
    }
  }
  if (g.given) {
    words = `if ${wire(g.given.qubit)} was measured ${g.given.value ? 'black' : 'white'}, ${words}`
  }
  if (g.off) words += ' (switched off)'
  return words
}

/**
 * A layer's gates, with like ones said once: "H on the circle and the square"
 * rather than "H on the circle and H on the square".
 */
function grouped(gates: Gate[], wire: (q: number) => string, shape: Shape): string[] {
  const groups: { key: string | null; gates: Gate[] }[] = []
  for (const g of gates) {
    if (gateWords(g, wire, shape) === null) continue
    const plain = (g.kind === 'single' && !g.controls?.length) || g.kind === 'measure'
    const key = plain && !g.given
      ? `${g.kind}|${g.kind === 'single' ? `${g.label}|${g.angle}` : (g as { basis: string }).basis}|${!!g.off}`
      : null
    const same = key && groups.find((x) => x.key === key)
    if (same) same.gates.push(g)
    else groups.push({ key, gates: [g] })
  }
  return groups.map(({ gates: gs }) => {
    const first = gateWords(gs[0], wire, shape)!
    if (gs.length === 1) return first
    const on = list(gs.map((g) => wire((g as { qubit: number }).qubit)))
    const one = wire((gs[0] as { qubit: number }).qubit)
    return first.replace(one, on)
  })
}

interface Step {
  text: string
  /** The gate names in it, for the short form's tally. */
  names: string[]
}

function steps(doc: CircuitDoc, wire: (q: number) => string, shape: Shape): Step[] {
  const frames: Frame[] = doc.frames ?? []
  const out: Step[] = []
  doc.layers.forEach((layer, i) => {
    const said = layer.gates
      .map((g) => ({ g, w: gateWords(g, wire, shape) }))
      .filter((x): x is { g: Gate; w: string } => x.w !== null)
    if (!said.length) return
    let text = list(grouped(said.map((x) => x.g), wire, shape))
    const opening = frames.filter((f) => f.label && f.layers[0] === i).map((f) => `“${f.label}”`)
    if (opening.length) text = `${opening.join(', ')}: ${text}`
    if (layer.caption) text = `${layer.caption}: ${text}`
    if (layer.note) text += ` (${layer.note})`
    out.push({ text: capital(text), names: said.map((x) => tallyName(x.g)) })
  })
  return out
}

function tallyName(g: Gate): string {
  switch (g.kind) {
    case 'single': return gateName(g.label)
    case 'controlled':
      return g.phase ? 'CZ' : g.custom ? `“${g.label ?? 'gate'}”` : g.controls.length ? 'CNOT' : 'NOT'
    case 'swap': return 'SWAP'
    case 'measure': return 'measurement'
    case 'box': return g.blank || !g.label ? 'blank gate' : `“${g.label}”`
    case 'view': return 'window'
    default: return ''
  }
}

function tally(all: Step[]): string {
  const counts = new Map<string, number>()
  for (const s of all) for (const n of s.names) if (n) counts.set(n, (counts.get(n) ?? 0) + 1)
  return list([...counts].map(([n, k]) => {
    if (n === 'measurement' || n === 'window' || n === 'blank gate') return plural(k, n)
    if (n.startsWith('“')) return k === 1 ? n : `${n} ${count(k)} times`
    return plural(k, `${n} gate`)
  }))
}

function outputBrief(doc: CircuitDoc, shape: Shape): string | null {
  if (doc.table?.lines?.length) return `Table of ${plural(doc.table.lines.length, 'outcome')}`
  if (doc.chart?.bars?.length) return `Chart of ${plural(doc.chart.bars.length, 'outcome')}`
  if (!doc.output?.length) return null
  if (doc.output.length === 1) return `Output: ${briefRow(doc.output[0], 0, shape)}`
  return `${capital(plural(doc.output.length, 'possible output'))}: ${doc.output.map((r) => briefRow(r, 0, shape)).join('; ')}`
}

function outputWords(doc: CircuitDoc, shape: Shape): string | null {
  if (doc.table?.lines?.length) {
    const lines = doc.table.lines.map((l) =>
      [rowWords(l.state, 0, shape), l.probability, l.amplitude && `amplitude ${l.amplitude}`]
        .filter(Boolean).join(', '))
    return `Table of outcomes: ${lines.join('; ')}`
  }
  if (doc.chart?.bars?.length) {
    const bars = doc.chart.bars.map((b) => `${rowWords(b.state, 0, shape)}, ${b.label}`)
    return `Chart of ${doc.chart.mode === 'amplitude' ? 'amplitudes' : 'probabilities'}: ${bars.join('; ')}`
  }
  if (!doc.output?.length) return null
  if (doc.output.length === 1) return `Output: ${rowWords(doc.output[0], 0, shape)}`
  return `Possible outputs: ${rowsWords(doc.output, 0, shape)}`
}

/* -------------------------------------------------------------- fitting --- */

/** Cut at a word boundary, with an ellipsis, to at most `max` characters. */
function clip(s: string, max: number): string {
  if (s.length <= max) return s
  const cut = s.slice(0, Math.max(0, max - 1))
  const space = cut.lastIndexOf(' ')
  return (space > max / 2 ? cut.slice(0, space) : cut).replace(/[,;:\s]+$/, '') + '…'
}

/**
 * Join sentences while they fit. `parts` are in order of importance; the first
 * is always kept (clipped if it must be), the rest dropped once over budget,
 * and what is kept is put back in reading order.
 */
interface Part { at: number; text: string; brief?: string | null }

function fit(parts: Part[], max: number): string {
  const kept: { at: number; text: string }[] = []
  let used = 0
  for (const p of parts) {
    const sep = kept.length ? 1 : 0
    const options = [p.text, p.brief].filter((t): t is string => !!t).map(sentence)
    const t = options.find((o) => used + sep + o.length <= max)
    if (t) { kept.push({ at: p.at, text: t }); used += sep + t.length }
    else if (!kept.length) { kept.push({ at: p.at, text: clip(options[options.length - 1], max) }); used = max }
  }
  return kept.sort((a, b) => a.at - b.at).map((p) => p.text).join(' ')
}

function finish(full: string, short: () => string, max: number): Description {
  if (full.length <= max) return { alt: full }
  const alt = short()
  return { alt: alt.length <= max ? alt : clip(alt, max), long: full }
}

/* --------------------------------------------------------------- public --- */

export function describeCircuit(
  doc: CircuitDoc,
  { shapeOrder = DEFAULT_SHAPE_ORDER, maxLength = DEFAULT_ALT_LENGTH }: { shapeOrder?: ShapeName[]; maxLength?: number } = {},
): Description {
  const shape = shapePicker(doc.shapePicks, shapeOrder)
  const wire = wireNamer(doc, shapeOrder)
  const names = Array.from({ length: doc.qubits }, (_, i) => wire(i + 1).replace(/^the /, ''))
  const lead = doc.qubits === 1
    ? `A circuit on one qubit, the ${names[0]}`
    : `A circuit on ${plural(doc.qubits, 'qubit')}, left to right ${list(names)}`
  const input = doc.input ? `Input: ${rowWords(doc.input, 0, shape)}` : null
  const all = steps(doc, wire, shape)
  const output = outputWords(doc, shape)

  const full = [lead, input, ...all.map((s) => s.text), output]
    .filter((s): s is string => !!s).map(sentence).join(' ')

  return finish(full, () => {
    const gates = all.length ? `${capital(plural(all.length, 'step'))}: ${tally(all)}` : null
    const parts: Part[] = [
      { at: 0, text: lead, brief: `A circuit on ${plural(doc.qubits, 'qubit')}` },
      ...(input ? [{ at: 1, text: input, brief: doc.input ? `Input: ${briefRow(doc.input, 0, shape)}` : null }] : []),
      ...(output ? [{ at: 3, text: output, brief: outputBrief(doc, shape) }] : []),
      ...(gates ? [{ at: 2, text: gates, brief: capital(plural(all.length, 'step')) }] : []),
    ]
    return fit(parts, maxLength)
  }, maxLength)
}

export function describeState(
  doc: StateDoc,
  { shapeOrder = DEFAULT_SHAPE_ORDER, maxLength = DEFAULT_ALT_LENGTH }: { shapeOrder?: ShapeName[]; maxLength?: number } = {},
): Description {
  const shape = shapePicker(doc.shapePicks, shapeOrder)
  const rows = doc.rows.map((r) => capital(rowWords(r, 0, shape)))
  const full = rows.map(sentence).join(' ')
  return finish(full, () => {
    const width = Math.max(0, ...doc.rows.map((r) => productWidth(r.sides[0])))
    const lead = rows.length === 1
      ? `A state of ${plural(width, 'qubit')}`
      : `${capital(plural(rows.length, 'row'))} of states on ${plural(width, 'qubit')}`
    return fit([
      { at: 0, text: lead },
      ...rows.map((text, i) => ({ at: i + 1, text, brief: capital(briefRow(doc.rows[i], 0, shape)) })),
    ], maxLength)
  }, maxLength)
}

const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * The description written into the drawing itself, so it travels with the file:
 * `role="img"` and a `<title>` for the accessible name, and a `<desc>` with the
 * whole of it when the title had to be shortened.
 */
export function embedDescription(svg: string, d: Description): string {
  const open = /^<svg\b[^>]*>/.exec(svg)
  if (!open) return svg
  const tag = open[0].replace(/^<svg\b/, '<svg role="img"')
  const inner = `<title>${escapeXml(d.alt)}</title>` + (d.long ? `<desc>${escapeXml(d.long)}</desc>` : '')
  return tag + inner + svg.slice(open[0].length)
}
