import { describe, expect, it } from 'vitest'
import { render } from './index'

const alt = (source: string, opts = {}) => render(source, { check: false, ...opts }).alt
const whole = (source: string) => {
  const r = render(source, { check: false })
  return r.description ?? r.alt
}

describe('describing a drawing', () => {
  it('names a state by colour and shape', () => {
    expect(alt('01')).toBe('White circle black square.')
  })

  it('says a superposition term by term, with its signs', () => {
    expect(alt('00|-11')).toBe('A misty state of white circle white square, minus black circle black square.')
  })

  it('reads an equation', () => {
    expect(alt('0|1|1|-1 = 0|1')).toMatch(/ equals a misty state of white circle, plus black circle\.$/)
  })

  it('walks a circuit from input through each step to output', () => {
    expect(alt('in 00\nH 1\nCNOT 1 -> 2\nout calculate')).toBe(
      'A circuit on two qubits, left to right circle and square. Input: white circle white square. ' +
        'H on the circle. CNOT from the circle to the square. ' +
        'Output: a misty state of white circle white square, plus black circle black square.',
    )
  })

  it('follows the shapes a shape line picks', () => {
    expect(alt('shape so\nin 01\nCNOT 2 -> 1\nout ??')).toBe(
      'A circuit on two qubits, left to right square and circle. Input: white square black circle. ' +
        'CNOT from the circle to the square. Output: unknown square unknown circle.',
    )
  })

  it('says like gates in one step once', () => {
    expect(alt('in 000\nH 1; H 2; H 3\nmeasure 1 Z; measure 2 Z')).toMatch(
      /H on the circle, the square and the triangle\. Measure the circle and the square\./,
    )
  })

  it('names measurement bases, rotations, conditions and switches', () => {
    const said = whole('in 000\nRY(45) 1\nmeasure 1 Z\nZ 2 if M1\nmeasure 3 X\nX 2 off')
    expect(said).toContain('RY 45 degrees on the circle')
    expect(said).toContain('measure the triangle in the X basis')
    expect(said).toMatch(/if the circle was measured black, Z on the square/i)
    expect(said).toContain('NOT on the square (switched off)')
  })

  it('leaves out how the figure is drawn', () => {
    const said = alt('in 00\n"Prep" fill=#dae3f3 {\nH 1\n}\nbox "Oracle" 1-2 fill=#e2f0d9')
    expect(said).toContain('“Prep”: H on the circle')
    expect(said).toContain('“Oracle” on the circle and the square')
    expect(said).not.toMatch(/#|fill|colou?r/i)
  })

  it('never gives away a hidden answer', () => {
    const src = 'in 10\nCNOT 1 -> 2\nanswer out calculate'
    expect(alt(src)).toContain('Output: unknown circle unknown square')
    expect(alt(src, { answers: true })).toContain('Output: black circle black square')
  })

  it('does not read a hidden window either', () => {
    expect(alt('in 10\nCNOT 1 -> 2\nanswer calculate\nX 1')).toContain(
      'The circle and the square at this point: unknown circle unknown square',
    )
  })

  it('keeps alt within the budget and the whole of it in description', () => {
    const src = 'in 00000\n' + Array.from({ length: 12 }, (_, i) => `CNOT ${(i % 4) + 1} -> ${(i % 4) + 2}`).join('\n') + '\nout calculate'
    const r = render(src, { check: false })
    expect(r.alt.length).toBeLessThanOrEqual(240)
    expect(r.description).toContain('CNOT from the diamond to the heart')
    expect(r.alt).toMatch(/steps: twelve CNOT gates/)
  })

  it('omits description when the alt is already whole', () => {
    expect(render('0').description).toBeUndefined()
  })

  it('takes a budget of the caller’s', () => {
    const r = render('in 000\nH 1\nCNOT 1 -> 2\nCNOT 1 -> 3\nout calculate', { altLength: 80, check: false })
    expect(r.alt.length).toBeLessThanOrEqual(80)
    expect(r.description).toBeDefined()
  })

  it('uses alt text given by the caller as it is', () => {
    const r = render('in 0\nH 1', { alt: 'A Hadamard on one white qubit.' })
    expect(r.alt).toBe('A Hadamard on one white qubit.')
    expect(r.description).toBeUndefined()
    expect(r.svg).toContain('<title>A Hadamard on one white qubit.</title>')
  })

  it('writes the description into the SVG', () => {
    const svg = render('0|1').svg
    expect(svg).toMatch(/^<svg role="img" [^>]*><title>A misty state of white circle, plus black circle\.<\/title>/)
    expect(svg).not.toContain('<desc>')
  })

  it('adds a desc when the title had to be cut down', () => {
    const svg = render('000|001|010|011|100|101|110|-111', { altLength: 60 }).svg
    expect(svg).toContain('<desc>A misty state of white circle white square white triangle,')
  })

  it('escapes what it writes into the SVG', () => {
    expect(render('0', { alt: 'a < b & "c"' }).svg).toContain('<title>a &lt; b &amp; &quot;c&quot;</title>')
  })

  it('can be left out of the SVG', () => {
    const r = render('0', { embedAlt: false })
    expect(r.svg).not.toContain('<title>')
    expect(r.svg).not.toContain('role="img"')
    expect(r.alt).toBe('White circle.')
  })
})
