<script lang="ts">
  import { flushSync, untrack } from 'svelte'
  import { render } from './core/index'
  import { blochOf, layersAt, type BlochPath } from './core/bloch'
  import { Tween } from 'svelte/motion'
  import { cubicInOut } from 'svelte/easing'
  import type { ThemeId } from './core/render/theme'
  import { DEFAULT_SHAPE_ORDER, savedShapeOrder, type ShapeName } from './core/shapes'
  import { EXAMPLES, DEFAULT_EXAMPLE } from './core/examples'
  import {
    libraryStore, findByTitle, findEntry, saveEntry, seedFromProject,
  } from './app/library-store.svelte'
  import LibraryEditor from './app/components/LibraryEditor.svelte'
  import {
    blobToDataUrl, canCopyImages, copyPNG, copySVGImage, copyText, downloadPDF, downloadPNG,
    downloadSVG, pdfDataUrl, pngDataUrl, readSourceFile, svgAtPrintSize, svgDataUrl, triggerDownload,
  } from './app/export'
  import { embedSvgMeta } from './core/metadata'
  import { canMakeMp4, toGif, toMp4 } from './app/movie'
  import Icon from './app/components/Icon.svelte'
  import { editorUrl, fromSearchParams, imageUrl, type DiagramParams } from './core/url'
  import SyntaxHelp from './app/components/SyntaxHelp.svelte'
  import SettingsPanel from './app/components/SettingsPanel.svelte'
  import SidePanel from './app/components/SidePanel.svelte'
  import { slide } from 'svelte/transition'
  import BlochSphere from './app/components/BlochSphere.svelte'
  import ShotsPanel from './app/components/ShotsPanel.svelte'
  import { sampleShot, shotOdds, shotPlan, type Reading, type Shot } from './core/circuit/shots'
  import ShotPulse from './app/components/ShotPulse.svelte'
  import { parseCircuit } from './core/circuit/parse'
  import GatePalette from './app/components/GatePalette.svelte'
  import SourceEditor from './app/components/SourceEditor.svelte'
  import DefinitionPalette from './app/components/DefinitionPalette.svelte'
  import { definitionsOf } from './core/circuit/parse'
  import MenuButton from './app/components/MenuButton.svelte'
  import MenuItems from './app/components/MenuItems.svelte'
  import type { MenuItem } from './app/components/menu'
  import { asDroppable, setAngle, type Edit } from './core/circuit/edit'
  import { calculateDone, isAnimated, toggleAnimate, withCalculate } from './app/quick-actions'
  import { createBoard, type CarryState } from './core/ui/board'
  import AngleDial from './app/components/AngleDial.svelte'
  import type { CircuitDoc, Gate } from './core/circuit/ast'

  const STORE = 'misty.v1'

  interface Saved {
    source: string
    name: string
    theme: ThemeId
    dark: boolean
    /** `#rrggbb`, or empty for the theme's own blue. */
    accent: string
    shapeOrder: ShapeName[]
    qubitSize: number
    paneWidth: number
    /** Whether the source drawer is out. Closed to begin with: most editing is clicking. */
    sourceOpen: boolean
    /** The source drawer's dragged width, in pixels. */
    sourceWidth: number
    separator: 'bar' | 'comma'
    cloudFluff: number
    cloudPad: number
    factorCalculated: boolean
    exactOdds: boolean
    keepSign: boolean
    coefficients: boolean
    phaseDial: 'auto' | 'always' | 'never'
    animateInside: boolean
    movieFps: number
    checking: boolean
    dragFormat: 'svg' | 'png'
  }

  function load(): Saved {
    const fallback: Saved = {
      source: DEFAULT_EXAMPLE.source,
      name: '',
      theme: 'solid',
      dark: false,
      accent: '',
      shapeOrder: [...DEFAULT_SHAPE_ORDER],
      qubitSize: 26,
      paneWidth: 320,
      sourceOpen: false,
      sourceWidth: 360,
      separator: 'bar',
      cloudFluff: 1,
      cloudPad: 14,
      factorCalculated: true,
      exactOdds: false,
      keepSign: false,
      coefficients: true,
      phaseDial: 'auto' as const,
      animateInside: true,
      movieFps: 30,
      checking: true,
      dragFormat: 'svg' as const,
    }

    // A ?src= deep link wins over the saved session, so a shared link always
    // opens what the sender saw.
    const shared =
      typeof location !== 'undefined' ? fromSearchParams(new URLSearchParams(location.search)) : null

    const withShared = (base: Saved): Saved =>
      shared
        ? {
            ...base,
            source: shared.source,
            theme: shared.theme ?? base.theme,
            dark: shared.dark ?? base.dark,
            accent: shared.accent ?? base.accent,
            qubitSize: shared.qubit ?? base.qubitSize,
          }
        : base

    try {
      const raw = localStorage.getItem(STORE)
      if (!raw) return withShared(fallback)
      const parsed = JSON.parse(raw) as Partial<Saved>
      return withShared({
        ...fallback,
        ...parsed,
        // Guard against a stale or hand-edited shape list.
        shapeOrder: savedShapeOrder(parsed.shapeOrder) ?? fallback.shapeOrder,
      })
    } catch {
      return withShared(fallback)
    }
  }

  const initial = load()

  let source = $state(initial.source)
  let sourceEditor = $state<SourceEditor>()
  let name = $state(initial.name)

  /* -- Taking it back ------------------------------------------------------ */

  /**
   * Every version of the source this session has held, and the way back.
   *
   * Kept here rather than left to the browser because the text box is only one
   * of the ways the document changes: a gate dragged onto the drawing, a gate
   * dragged off it, a rotation turned by its dial, an example or a library
   * entry chosen, a figure opened from a file. The text box's own undo stack
   * knows about none of those, and a programmatic write throws away what it
   * does know — so a drag that went wrong could not be taken back at all.
   *
   * A run of typing collapses into one step. Undoing a paragraph a letter at a
   * time is not undo, it is a re-enactment.
   */
  const COALESCE_MS = 450
  let past = $state.raw<string[]>([])
  let future = $state.raw<string[]>([])
  /** The last value the history knows about, and when it learned it. */
  let recorded = initial.source
  let recordedAt = 0
  /**
   * Set by the source box, cleared by the next thing the history records: it
   * says *this* change was typed, rather than that something was typed lately.
   * A gate dropped a moment after a word has to be its own step.
   */
  let typed = false
  /** True while undo/redo is writing, so the write is not recorded as an edit. */
  let travelling = false

  $effect(() => {
    const now = source
    untrack(() => {
      if (travelling || now === recorded) {
        recorded = now
        return
      }
      // Typing on: keep the step that is already there, so one undo goes back
      // to before the burst rather than one letter into it. Only keystrokes
      // run together — a gate dropped a moment after a word was typed is its
      // own change, and has to be taken back on its own.
      const now2 = Date.now()
      const keystroke = typed
      typed = false
      const burst = keystroke && now2 - recordedAt < COALESCE_MS && past.length > 0
      if (!burst) past = [...past, recorded].slice(-200)
      future = []
      recorded = now
      recordedAt = now2
    })
  })

  /**
   * Step back or forward, putting the caret where the text actually differs.
   *
   * Otherwise a `⌘Z` while typing sends the cursor to the end of the document,
   * and the next keystroke lands somewhere nobody asked for.
   */
  function travel(from: string[], to: string[], set: (a: string[], b: string[]) => void) {
    if (!from.length) return
    const next = from[from.length - 1]
    const was = source
    travelling = true
    set(from.slice(0, -1), [...to, was])
    source = next
    recorded = next
    recordedAt = 0 // the next edit starts a step of its own
    flushSync()
    travelling = false
    let i = 0
    while (i < next.length && i < was.length && next[i] === was[i]) i++
    sourceEditor?.place(i)
  }
  const undo = () => travel(past, future, (p, f) => ((past = p), (future = f)))
  const redo = () => travel(future, past, (f, p) => ((future = f), (past = p)))

  /**
   * `⌘Z` and `⌘⇧Z`, wherever the focus is — including inside the source box,
   * whose own undo stack cannot be trusted once anything has been dragged.
   * A field that holds a name rather than the document keeps its own.
   */
  function onUndoKey(event: KeyboardEvent) {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return
    const key = event.key.toLowerCase()
    const wants = key === 'z' || (event.ctrlKey && key === 'y')
    if (!wants) return
    if (document.activeElement instanceof HTMLInputElement) return
    event.preventDefault()
    if (key === 'y' || event.shiftKey) redo()
    else undo()
  }
  let theme = $state<ThemeId>(initial.theme)
  let dark = $state(initial.dark)
  let accent = $state(initial.accent)
  let shapeOrder = $state<ShapeName[]>(initial.shapeOrder)
  let qubitSize = $state(initial.qubitSize)

  /**
   * How wide the editing column is, in pixels.
   *
   * Dragged rather than fixed: how much room the source wants depends entirely
   * on what is being written — a one-line state and a twenty-line circuit are
   * not the same job — and the drawing wants whatever is left.
   */
  let paneWidth = $state(initial.paneWidth)
  let sourceOpen = $state(initial.sourceOpen === true)
  let sourceWidth = $state(initial.sourceWidth)
  const PANE_MIN = 240
  const PANE_MAX = 640

  const SOURCE_MIN = 200
  const SOURCE_MAX = 800

  const resizePane = (event: PointerEvent) =>
    dragWidth(event, paneWidth, PANE_MIN, PANE_MAX, (w) => (paneWidth = w))
  const resizeSource = (event: PointerEvent) =>
    dragWidth(event, sourceWidth, SOURCE_MIN, SOURCE_MAX, (w) => (sourceWidth = w))

  /** Drag a column's right edge: it follows the pointer, within its limits. */
  function dragWidth(event: PointerEvent, was: number, min: number, max: number, set: (w: number) => void) {
    event.preventDefault()
    const from = event.clientX
    const move = (e: PointerEvent) => set(Math.min(max, Math.max(min, was + e.clientX - from)))
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  }
  let separator = $state<'bar' | 'comma'>(initial.separator)
  let cloudFluff = $state(initial.cloudFluff)
  let cloudPad = $state(initial.cloudPad)
  let factorCalculated = $state(initial.factorCalculated)
  let exactOdds = $state(initial.exactOdds)
  let keepSign = $state(initial.keepSign)
  let coefficients = $state(initial.coefficients)
  let phaseDial = $state(initial.phaseDial)
  let animateInside = $state(initial.animateInside)
  let movieFps = $state(initial.movieFps)
  let checking = $state(initial.checking)
  /**
   * What a *still* figure drags out as — a vector SVG or a raster PNG.
   *
   * An animation ignores this and always drags a GIF, that being the only
   * still-image format that carries the motion and drops onto a slide.
   */
  let dragFormat = $state(initial.dragFormat)
  let zoom = $state(1)
  /** How far the drawing has been slid from the middle of its pane, in pixels. */
  let pan = $state({ x: 0, y: 0 })

  /**
   * Whether the answer is on show.
   *
   * A figure that marks something with `answer` is a question until it is
   * asked, so this starts off — and starts off again for the next diagram,
   * since having seen one answer says nothing about wanting to see the next.
   */
  let answers = $state(false)
  let answersFor = $state('')

  /**
   * Reading a circuit a layer at a time, and reading its state as text.
   *
   * Both are ways of looking rather than parts of the figure, so neither is
   * saved with it and neither is on to begin with: the drawing is the point,
   * and a row of controls over it that nobody asked for is in the way.
   */
  /**
   * A gate being dragged in from the palette.
   *
   * The drag never touches `source`. It works out what the source *would* be,
   * draws that, and writes it only on release — so the preview is produced by
   * the very function that will commit, and the two cannot disagree.
   *
   * Everything the hit-test reads is frozen at pick-up: the document, its
   * geometry and the mapping from screen to diagram. The drawing shifts as the
   * preview grows, and measuring it while it moves would feed the animation
   * back into the aim that drives it — the same reason the shape list freezes
   * its row bands.
   */
  /**
   * What is in the air: a new gate off the palette, or one already in the
   * drawing that is being moved. The difference is only which patch is used —
   * both preview the same way and commit the same way.
   */
  /**
   * `$state.raw`, and it matters. Plain `$state` hands back a deep proxy of
   * whatever is assigned to it, and a gate taken out of the frozen document
   * would then no longer *be* one of that document's gates — the patch would
   * look for it, fail to find it, and quietly do nothing. Nothing here is
   * mutated in place, so there is nothing to gain by proxying it.
   */
  let carry = $state.raw<CarryState>({ carrying: null, at: null, removing: false })
  /**
   * What the carried block calls itself under the pointer.
   *
   * What it does, where that is not what it is called: a view carries the word
   * for what it will show — `calculate` — rather than the keyword that writes
   * it, because "view" is not what anyone thinks they are holding.
   */
  const heldName = $derived.by(() => {
    const held = carry.carrying
    if (!held) return ''
    // A use of a definition is carried as itself, whichever of its gates was held.
    if (held.from === 'diagram' && held.gate.use) return held.gate.use
    const drop = held.from === 'palette' ? held.gate : asDroppable(held.gate)
    return drop.shows ?? drop.head
  })
  let dragPreview = $state.raw<Edit | null>(null)
  /** The source's own gates, read from its `def` blocks so a slip elsewhere keeps them. */
  const definitions = $derived(definitionsOf(source))
  /** The element the anchor compensation is applied to. */
  let anchorEl = $state<HTMLElement | undefined>()
  let previewEl = $state<HTMLElement | undefined>()

  let stepOn = $state(false)
  let stepAt = $state(0)
  let diracOn = $state(false)

  /** Everything that decides how a source is drawn, in one place. */
  const renderOptions = $derived({
    theme,
    dark,
    accent,
    shapeOrder,
    factorCalculated,
    exactOdds,
    keepSign,
    coefficients,
    dial: phaseDial,
    animateInside,
    answers,
    // The drawing on screen carries the diagram's name as its title, which is
    // what a saved file is found by; render()'s description would take that
    // place, and hang a tooltip over the whole canvas while editing.
    embedAlt: false,
    metrics: {
      qubit: qubitSize,
      separator,
      cloudFluff,
      cloudPadX: cloudPad,
      // Kept in the default proportion, so one slider moves both sensibly.
      cloudPadY: cloudPad * (11 / 14),
    },
  })

  /** Everything the drawing on screen is rendered with, padlocks aside. */
  const shownOptions = $derived.by(() => ({
    ...renderOptions,
    step: stepOn ? stepAt : undefined,
    highlight: dragPreview?.line,
    check: checking,
    // Not while a gate is being dragged: the shot was of the circuit before.
    shot: dragPreview ? undefined : (lastShot ?? undefined),
  }))

  const result = $derived.by(() => {
    try {
      // With padlocks, which are the editor's: see `exported` for the rest.
      const r = render(dragPreview?.source ?? source, { ...shownOptions, locks: true, switches: true })
      return { ok: true as const, ...r }
    } catch (err) {
      return { ok: false as const, message: (err as Error).message }
    }
  })

  /**
   * Why the corner buttons cannot act, or null when they can.
   *
   * Said rather than hidden: a button that vanishes teaches nothing, and the
   * reason (a measurement, a superposition going in) is worth knowing. The
   * animation is tried for real, since only the renderer knows everything
   * that stops one; it is cheap next to the drawing itself.
   */
  /** Read once per change: it parses the source, and two things ask it. */
  const calcEnd = $derived(result.ok ? calculateDone(source) : null)
  const calculateBlocked = $derived.by(() => {
    if (!result.ok) return 'Fix the source first'
    if (result.kind !== 'circuit') return 'Add a gate first: there is no circuit to work out yet'
    if (calcEnd === 'written') return 'The circuit already ends with its output written in'
    return null
  })
  /** The end is worked out, so the button is pressed in and pressing it takes that away. */
  const calculated = $derived(calcEnd === 'calculated')
  const animated = $derived(isAnimated(source))
  const animateBlocked = $derived.by(() => {
    if (!result.ok) return 'Fix the source first'
    if (animated) return null
    if (result.kind !== 'circuit') return 'Add a gate first: there is nothing to animate yet'
    try {
      render(toggleAnimate(source), { check: false })
      return null
    } catch (err) {
      return `This one cannot be animated: ${(err as Error).message}`
    }
  })

  /** Each is an ordinary edit to the source, so ⌘Z takes it back. */
  const addCalculate = () => {
    if (!calculateBlocked) source = withCalculate(source, result.ok ? (result.qubits ?? 1) : 1)
  }
  const flipAnimate = () => {
    if (!animateBlocked) source = toggleAnimate(source)
  }

  /**
   * How a GIF or MP4 is drawn, in one place so a saved one and a dragged one
   * are the same file.
   *
   * At three-quarters of the drawing's own size, which is not a quality choice
   * but a units one. Neither a GIF nor a video can state a resolution, so
   * PowerPoint places one by treating its pixels as points — 72 to the inch —
   * where a PNG's dpi tag and an SVG's inches put those at the figure's true
   * 96-per-inch size. Left at full size a movie would therefore land 96/72
   * larger than everything else. Drawn at 72/96 it lands where they land. The
   * cost is some sharpness, which is the price of a format that cannot say its
   * own resolution; the alternative is a figure the wrong size on the slide.
   */
  const MOVIE_SCALE = 72 / 96
  const movieOptions = (onProgress?: (done: number) => void) => ({
    ...renderOptions,
    scale: MOVIE_SCALE,
    background: true,
    fps: movieFps,
    onProgress,
  })

  /**
   * Keep the last good drawing on screen while the source is mid-edit — along
   * with the text that produced it, since that is what gets embedded in an
   * export. Pairing them means a figure saved during a broken edit still
   * carries the source it was actually drawn from.
   */
  /**
   * The drawing as it leaves the editor: without its padlocks and switches.
   *
   * They are a control on the screen and mean nothing in a file, so anything
   * saved, copied or dragged out is drawn without them. The layout is the same
   * either way, so only a drawing that has some is drawn twice.
   */
  const exported = $derived.by(() => {
    if (!result.ok) return ''
    if (!result.geometry?.locks?.length && !result.geometry?.switches?.length) return result.svg
    try {
      return render(dragPreview?.source ?? source, shownOptions).svg
    } catch {
      return result.svg
    }
  })

  let lastGood = $state({ svg: '', source: '', name: '' })
  $effect(() => {
    if (result.ok) lastGood = { svg: exported, source, name }
  })

  $effect(() => {
    const snapshot: Saved = {
      source, name, theme, dark, accent, shapeOrder, qubitSize, paneWidth, sourceOpen, sourceWidth, separator, cloudFluff,
      cloudPad, factorCalculated, exactOdds, keepSign, coefficients, phaseDial, animateInside, movieFps, checking,
      dragFormat,
    }
    try {
      localStorage.setItem(STORE, JSON.stringify(snapshot))
    } catch {
      // Private browsing or a full quota — settings just will not persist.
    }
  })

  // Everything downstream — preview, clipboard, files, data URLs — uses the
  // SVG with its source attached, so there is one thing to keep track of and no
  // way to export a figure that has lost it.
  const svg = $derived.by(() => {
    const drawing = result.ok ? exported : lastGood.svg
    if (!drawing) return drawing
    const meta = result.ok ? { source, name } : lastGood
    return embedSvgMeta(drawing, { source: meta.source, name: meta.name.trim() || undefined })
  })
  /**
   * The drawing a rasteriser should be handed.
   *
   * An animation is CSS inside the SVG, and a rasteriser goes through an
   * `<img>` — which catches whatever frame the browser happens to be on, so a
   * PNG of one used to be whatever moment it was asked at. A still has to be a
   * decided moment, and its first instant is the one that means something.
   * Saving the SVG itself still saves the animation, which is the point of that
   * format.
   */
  const stillSvg = $derived.by(() => {
    if (!animation) return svg
    try {
      const drawn = render(source, { ...renderOptions, still: true })
      return embedSvgMeta(drawn.svg, { source, name: name.trim() || undefined })
    } catch {
      return svg
    }
  })

  /**
   * What is on screen: the drawing with its padlocks, where it has any, and its
   * source attached as an export's is — the same figure, so it reopens alike.
   */
  const onScreen = $derived.by(() => {
    if (!result.ok || result.svg === exported) return svg
    return embedSvgMeta(result.svg, { source, name: name.trim() || undefined })
  })

  const filename = $derived(result.ok && result.kind === 'circuit' ? 'circuit' : 'misty-state')

  /**
   * 288 dpi — 3× the 96 CSS pixels an inch holds.
   *
   * A whole multiple of 96 on purpose, rather than the rounder-looking 300: it
   * makes a PNG rasterise to an exact multiple of the size a video of the same
   * figure lands at, so a still and its animation drop onto a slide the same
   * size. 300 would leave them a fraction of a percent apart. Still well above
   * what any projector resolves.
   */
  let pngScale = $state(3)

  /**
   * The figure as a raster file, kept ready for a drag out as GIF or PNG.
   *
   * A drag cannot wait: `dragstart` fires and must hand over the data on the
   * spot, but rasterising and encoding are asynchronous. So the file is made a
   * little after the drawing settles and held here, paired with the still it
   * came from, and used only while the two still match. An SVG needs none of
   * this — it is written on the spot from the still that is always to hand — so
   * the bake runs only when there is a raster to make: an animation (a GIF,
   * always, whatever the still format is set to) or a still asked for as PNG.
   *
   * A GIF because it is the only still-image format that carries the motion,
   * and an image is what a slide takes on a drop where a video is not.
   */
  let dragRaster = $state.raw<{ svg: string; url: string; mime: string; ext: string } | null>(null)
  $effect(() => {
    const from = stillSvg
    const src = source
    const gif = !!animation
    // SVG needs no bake; a still asked for as SVG has nothing to make here.
    if (!gif && dragFormat !== 'png') return
    if (!from) return
    let alive = true
    // A longer beat for a GIF, which is dozens of frames and worth not
    // re-encoding on every keystroke.
    const timer = setTimeout(async () => {
      try {
        const made = gif
          ? { svg: from, url: await blobToDataUrl(await toGif(src, movieOptions()), 'image/gif'), mime: 'image/gif', ext: 'gif' }
          : { svg: from, url: await pngDataUrl(from, pngScale), mime: 'image/png', ext: 'png' }
        if (alive) dragRaster = made
      } catch {
        // A drawing that will not encode falls back to the SVG in the handler.
      }
    }, gif ? 500 : 250)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  })

  /** Whether the last press landed on a gate or qubit, which a drag must yield to. */
  let pressClaimed = $state(false)

  /**
   * Hand the figure to another program — PowerPoint, Keynote, Finder — when it
   * is dragged out of the pane.
   *
   * An animation drags as a GIF; a still figure as the SVG or PNG Settings asks
   * for. `DownloadURL` is what a Chromium browser turns into a real file on the
   * drop, which those programs take; `text/html` and the URI list cover the
   * ones that read an `<img>` or a plain URL instead. An SVG is written on the
   * spot; a GIF or PNG uses the baked one, and the SVG stands in until it is
   * ready.
   */
  function onDragOut(event: DragEvent) {
    const dt = event.dataTransfer
    if (!dt || !result.ok || pressClaimed) {
      // A gate is being grabbed, or there is nothing good to drag: let the
      // pointer interaction have the press and start no native drag.
      event.preventDefault()
      return
    }
    // A raster whenever there is one to hand: always for an animation, and for
    // a still asked for as PNG. An SVG still, or one not yet baked, is the SVG.
    const wantRaster = !!animation || dragFormat === 'png'
    const raster = wantRaster && dragRaster?.svg === stillSvg ? dragRaster : null
    if (raster) {
      dt.setData('DownloadURL', `${raster.mime}:${filename}.${raster.ext}:${raster.url}`)
      dt.setData('text/uri-list', raster.url)
      dt.setData('text/html', `<img src="${raster.url}" alt="">`)
    } else {
      // SVG by choice, or a raster not yet baked: either way the still SVG,
      // which is synchronous, carries its own source, and every target takes.
      // Sized in inches so it drops at the same size as a PNG or a video of it.
      const svgUrl = svgDataUrl(svgAtPrintSize(stillSvg))
      dt.setData('DownloadURL', `image/svg+xml:${filename}.svg:${svgUrl}`)
      dt.setData('text/uri-list', svgUrl)
      dt.setData('text/html', `<img src="${svgUrl}" alt="">`)
    }
    dt.effectAllowed = 'copy'
    // Drag the drawing itself as the ghost, not the checkerboard pane around it.
    const drawn = previewEl?.querySelector('svg') as SVGElement | null
    if (drawn) {
      const box = drawn.getBoundingClientRect()
      dt.setDragImage(drawn, box.width / 2, box.height / 2)
    }
  }
  /**
   * Which drawer is open, if any.
   *
   * One at a time: settings and the reference are both things you consult
   * beside the drawing, and two panels covering it at once would leave nothing
   * to consult them about.
   */
  let panel = $state<'settings' | 'syntax' | null>(null)
  const show = (which: 'settings' | 'syntax') => (panel = panel === which ? null : which)
  let libraryOpen = $state(false)
  let toast = $state('')

  /* -- Playback ----------------------------------------------------------- */

  /**
   * Where the animation is, and whether it is running.
   *
   * The clock is ours rather than the browser's. Letting CSS free-run and only
   * seeking on pause looks fine until you touch a control: `at` would still say
   * nought while the picture was a second in, so pausing or stepping jumped
   * backwards before going anywhere. Driving `--misty-at` every frame keeps the
   * number and the picture the same thing, which is what makes stepping from
   * mid-play land where it looks like it should.
   *
   * The file itself is untouched by this — its defaults still play it
   * unattended anywhere else.
   */
  let playing = $state(true)
  let at = $state(0)
  let frame = 0
  /** Whether to run round again. Starts from what the source asked for. */
  let repeat = $state(true)

  const animation = $derived(result.ok ? result.animation : undefined)

  /**
   * When the motion is over.
   *
   * Short of `duration`, which also covers the pause before it runs round
   * again. That pause is worth having when it loops and worth nothing to look
   * at, so the scrubber ends here and the clock keeps going past it.
   */
  const finishAt = $derived(animation?.steps[animation.steps.length - 1]?.t ?? 0)

  const halt = () => {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
  }

  /**
   * Run on from wherever it is, wrapping at the end.
   *
   * Timed from the first frame's own stamp rather than from `performance.now()`
   * — the two need not share an origin, and subtracting one from the other ran
   * the clock backwards, which the drawing shows as nothing happening at all.
   */
  function play() {
    halt()
    playing = true
    const from = at
    const span = animation?.duration ?? 0
    const end = finishAt
    let began: number | null = null
    const tick = (now: number) => {
      began ??= now
      const t = from + (now - began) / 1000
      // Without repeat there is nothing to wait for, so it stops where the
      // motion does rather than sitting through the pause.
      if (!repeat && t >= end) {
        at = end
        playing = false
        frame = 0
        return
      }
      at = span > 0 ? t % span : t
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
  }

  function pause() {
    halt()
    playing = false
  }

  /**
   * Turn repeating on or off.
   *
   * Switching it on when the run has already finished starts it again, rather
   * than waiting to be told to play as well: asking for it to repeat while
   * looking at the end of it can only mean one thing.
   */
  function toggleRepeat() {
    repeat = !repeat
    if (!repeat) return
    if (playing) play()
    else if (at >= finishAt - 1e-3) {
      at = 0
      play()
    }
  }

  /**
   * Travel to `target` at the animation's own speed.
   *
   * A step is a piece of the run, not a slide: cutting to it would skip the
   * qubits moving, which is the thing being shown.
   */
  function playTo(target: number) {
    halt()
    playing = false
    const from = at
    const seconds = Math.abs(target - from)
    if (seconds < 1e-3) {
      at = target
      return
    }
    let began: number | null = null
    const tick = (now: number) => {
      began ??= now
      const u = Math.min(1, (now - began) / (seconds * 1000))
      at = from + (target - from) * u
      frame = u < 1 ? requestAnimationFrame(tick) : 0
    }
    frame = requestAnimationFrame(tick)
  }

  /** The source the clock is currently running for. */
  let runFor = $state('')

  /**
   * Start a new diagram's animation from its own beginning.
   *
   * A position part-way through one run means nothing in another. The guard is
   * on the *source* rather than on the effect firing: `animation` is a fresh
   * object whenever the drawing is rebuilt, so this effect re-runs far more
   * often than the diagram actually changes, and restarting each time would
   * hold the clock at nought — running, but never getting anywhere.
   *
   * `untrack` for the body as well, since `play()` reads `at` to know where to
   * run on from, and depending on the clock it starts is the same trap again.
   */
  $effect(() => {
    const key = result.ok && result.animation ? source : ''
    if (key === runFor) return
    untrack(() => {
      runFor = key
      halt()
      at = 0
      repeat = result.ok ? (result.animation?.loop ?? true) : true
      playing = !!key
      if (key) play()
    })
  })

  $effect(() => halt)

  // A different diagram is a different question.
  $effect(() => {
    if (source === answersFor) return
    untrack(() => {
      answersFor = source
      answers = false
    })
  })

  const hasAnswer = $derived(result.ok ? !!result.hasAnswer : false)

  /* -- Shots -------------------------------------------------------------- */

  /**
   * Running the circuit one shot at a time.
   *
   * A shot comes out one way at every measurement, and the drawing shows what
   * each read; the tally of them all is in a drawer of its own, beside the
   * odds it should come to. Nothing here touches the source — a shot is a
   * look at the circuit, not an edit to it — so an edit starts the tally over.
   */
  let shotsOpen = $state(false)
  /**
   * What the drawing shows of the shots so far: each measurement's latest
   * reading, and the latest record to reach the bottom. Built up as pulses
   * arrive rather than handed over whole, so a box changes when its own pulse
   * gets to it.
   */
  let shown = $state<{ readings: Record<string, Reading>; record: string | null }>({ readings: {}, record: null })
  const lastShot = $derived<Shot | null>(
    shown.record === null && !Object.keys(shown.readings).length
      ? null
      : { record: shown.record ?? '', readings: Object.values(shown.readings) },
  )
  let tally = $state<Record<string, number>>({})
  let shotTotal = $state(0)
  let running = $state(false)
  let runTimer: ReturnType<typeof setInterval> | null = null
  /** How many a run takes, and how long it is spread over: slow enough to watch the bars move. */
  const RUN_SIZE = 100
  const RUN_MS = 2000

  /** What a shot is taken of: the circuit as written, worked out once per edit. */
  const shooting = $derived.by(() => {
    if (!result.ok) return { ok: false as const, message: 'Fix the source first' }
    if (result.kind !== 'circuit') return { ok: false as const, message: 'Add a gate first: there is no circuit to run yet' }
    try {
      const doc = parseCircuit(source)
      const plan = shotPlan(doc)
      // Asked for here so a circuit that cannot be run says why before the first shot.
      const odds = shotOdds(doc)
      const shapes = result.geometry?.shapes ?? []
      return { ok: true as const, doc, plan, odds, shapes: plan.wires.map((w) => shapes[w - 1] ?? 'circle') }
    } catch (err) {
      return { ok: false as const, message: `This circuit cannot be run shot by shot: ${(err as Error).message}` }
    }
  })

  /**
   * Shots on their way down: each a pulse of light running down the pipes,
   * started at `start` and taking `ms` to reach the bottom.
   */
  interface Flight {
    shot: Shot
    start: number
    ms: number
    /** Readings not yet reached, top to bottom. */
    ahead: Reading[]
    /**
     * Drawn, or only timed. A run sends a shot every few milliseconds, and
     * drawn all at once their glows run together into one solid beam; every
     * few of them is enough to see the shots streaming down.
     */
    seen: boolean
  }
  let flights: Flight[] = []
  /** Where each pulse is now, from 0 at the top of the pipes to 1 at the bottom. */
  let pulses = $state<{ at: number; fade: number }[]>([])
  let pulseFrame = 0
  /** How long one shot takes to fall, alone and as one of a run. */
  const SHOT_MS = 190
  const RUN_SHOT_MS = 155
  const reduceMotion = () =>
    typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

  /** How far down the pipes a layer's middle is, from 0 to 1. */
  function depthOf(layer: number): number {
    const g = result.ok ? result.geometry : undefined
    const band = g?.layers[layer]
    if (!g || !band) return 0
    return Math.min(1, Math.max(0, (band.y + band.h / 2 - g.pipeTop) / Math.max(1, g.pipeBottom - g.pipeTop)))
  }

  /** A pulse got to a measurement: its box shows what this shot read. */
  function arrive(r: Reading) {
    shown.readings[`${r.layer}:${r.qubit}`] = r
  }

  /** A pulse got to the bottom: the shot is done, and counted. */
  function land(shot: Shot) {
    shown.record = shot.record
    tally[shot.record] = (tally[shot.record] ?? 0) + 1
    shotTotal += 1
  }

  function pulseTick() {
    const now = performance.now()
    const still: Flight[] = []
    for (const f of flights) {
      const at = (now - f.start) / f.ms
      while (f.ahead.length && depthOf(f.ahead[0].layer) <= at) arrive(f.ahead.shift()!)
      if (at >= 1) land(f.shot)
      else still.push(f)
    }
    flights = still
    pulses = flights.filter((f) => f.seen).map((f) => ({ at: (now - f.start) / f.ms, fade: f.ms === SHOT_MS ? 1 : 0.6 }))
    pulseFrame = flights.length ? requestAnimationFrame(pulseTick) : 0
  }

  /** Send one shot down the circuit. */
  let launched = 0
  function launch(ms: number) {
    if (!shooting.ok) return
    const shot = sampleShot(shooting.doc)
    if (reduceMotion()) {
      for (const r of shot.readings) arrive(r)
      land(shot)
      return
    }
    const ahead = [...shot.readings].sort((a, b) => depthOf(a.layer) - depthOf(b.layer))
    // Alone, always drawn; in a run, one in four.
    flights.push({ shot, start: performance.now(), ms, ahead, seen: ms === SHOT_MS || launched++ % 4 === 0 })
    if (!pulseFrame) pulseFrame = requestAnimationFrame(pulseTick)
  }

  function stopRun() {
    if (runTimer) clearInterval(runTimer)
    runTimer = null
    running = false
  }

  function resetShots() {
    stopRun()
    flights = []
    pulses = []
    if (pulseFrame) cancelAnimationFrame(pulseFrame)
    pulseFrame = 0
    shown = { readings: {}, record: null }
    tally = {}
    shotTotal = 0
  }

  // An edit makes a different circuit, and its shots a different experiment.
  $effect(() => {
    void source
    untrack(resetShots)
  })

  const takeShot = () => launch(SHOT_MS)

  /** A run of shots, one after another — or, while one is going, stop it. */
  function runShots() {
    if (running) return stopRun()
    if (!shooting.ok) return
    running = true
    let left = RUN_SIZE
    runTimer = setInterval(() => {
      if (!shooting.ok || left <= 0) return stopRun()
      launch(RUN_SHOT_MS)
      left -= 1
      if (left <= 0) stopRun()
    }, RUN_MS / RUN_SIZE)
  }

  $effect(() => () => resetShots())

  /* -- Bloch sphere ------------------------------------------------------- */

  /**
   * The drawer with one qubit's state on a sphere.
   *
   * Its own switch rather than another `panel`: settings and the reference are
   * consulted, but this is a second picture of the drawing, and it is worth
   * keeping open beside either of them.
   */
  let blochOpen = $state(false)
  /**
   * The last path that went with a drawing. While the source does not draw,
   * the drawing stays on its last good version, and so does the sphere — two
   * pictures of two different circuits side by side would contradict each other.
   */
  let blochKept: BlochPath | null = null
  const bloch = $derived.by(() => {
    if (!result.ok && blochKept) return { ok: true as const, path: blochKept }
    // The drawing has already said how many wires there are, and more than one
    // is the usual answer: no need to parse and run it again to hear it.
    if (result.ok && result.kind === 'circuit' && result.qubits !== undefined && result.qubits !== 1) {
      blochKept = null
      return { ok: false as const, message: `a Bloch sphere shows one qubit, and this circuit has ${result.qubits}` }
    }
    try {
      // What the drawing is drawn from, preview and all, so turning a dial or
      // dragging a gate moves the arrow as it moves the picture.
      blochKept = blochOf(dragPreview?.source ?? source)
      return { ok: true as const, path: blochKept }
    } catch (err) {
      blochKept = null
      return { ok: false as const, message: (err as Error).message }
    }
  })

  /** Steps glide rather than jump, so stepping shows each gate turning the sphere. */
  const blochStep = new Tween(0, { duration: 450, easing: cubicInOut })
  $effect(() => {
    const target = stepOn && canStep ? stepAt : null
    untrack(() => {
      if (target !== null) blochStep.target = target
    })
  })

  /**
   * How many layers in the sphere is, fractionally.
   *
   * An animation's own clock where there is one, so the arrow turns while the
   * qubits are inside the gate; the stepper's position where that is on; and
   * otherwise the end, which is the state a still drawing is the circuit of.
   */
  const blochLayers = $derived.by(() => {
    if (!bloch.ok) return 0
    if (animation?.spans) return layersAt(animation.spans, at)
    if (stepOn && canStep) return blochStep.current
    return bloch.path.moves.length
  })

  /** How many layers there are to step through; 0 when there is nothing to. */
  const layerCount = $derived(result.ok ? (result.layers ?? 0) : 0)
  const dirac = $derived(result.ok ? result.dirac : undefined)

  /**
   * Stepping only makes sense on a still circuit with gates in it, and an
   * animation is already a way of walking one. Rather than leaving a control
   * that does nothing, the row goes away — and the position resets, so the next
   * circuit does not open part-way through.
   */
  const canStep = $derived(layerCount > 0 && !animation)
  $effect(() => {
    if (!canStep) {
      stepOn = false
      stepAt = 0
    } else if (stepAt > layerCount) {
      stepAt = layerCount
    }
  })

  /** What the slider is pointing at, in words. */
  const stepLabelFor = $derived.by(() => {
    if (stepAt === 0) return 'before any gate'
    if (stepAt >= layerCount) return 'after the last gate'
    return `after ${stepAt} of ${layerCount}`
  })


  /** The step at or before `at`, so stepping resumes from where a scrub left off. */
  const stepNow = $derived.by(() => {
    const marks = animation?.steps ?? []
    let found = 0
    marks.forEach((step, i) => {
      if (at >= step.t - 1e-6) found = i
    })
    return found
  })

  /**
   * Pull a scrubbed value onto a nearby keyframe.
   *
   * The marks under the slider are the moments worth landing on, so the slider
   * should catch on them rather than merely point at them. The tolerance is a
   * fraction of the whole run, so it stays the same distance under the thumb
   * whatever the circuit's length.
   */
  function snap(value: number): number {
    const marks = animation?.steps ?? []
    const reach = (animation?.duration ?? 0) * 0.02
    const near = marks.find((step) => Math.abs(step.t - value) <= reach)
    return near ? near.t : value
  }

  function goToStep(delta: number) {
    const marks = animation?.steps ?? []
    if (!marks.length) return
    // Stepping back from between two marks returns to the one just passed
    // rather than skipping over it, so a step from mid-play goes where it looks.
    const adrift = at > marks[stepNow].t + 1e-6
    const from = delta < 0 && adrift ? stepNow + 1 : stepNow
    playTo(marks[Math.min(marks.length - 1, Math.max(0, from + delta))].t)
  }

  /** What the current step is showing, for the label beside the buttons. */
  const stepLabel = $derived.by(() => {
    const step = animation?.steps[stepNow]
    if (!step) return ''
    const gate = `gate ${step.layer + 1}`
    const Gate = `${gate[0].toUpperCase()}${gate.slice(1)}`
    return {
      before: `Before ${gate}`,
      at: `At ${gate}`,
      acting: `${Gate} acting`,
      landed: `Out of ${gate}`,
      after: `After ${gate}`,
      flatten: 'Brackets dropped',
      merge: 'Added up',
      reduce: 'Tidied',
    }[step.phase]
  })

  /* -- Does the diagram check out? --------------------------------------- */

  /**
   * The source a verdict was waved away for.
   *
   * Dismissal is deliberate rather than sticky: a figure that is wrong on
   * purpose stays dismissed while you look at it, and the verdict returns the
   * moment the diagram changes, because then it is about something else.
   */
  let dismissed = $state<string | null>(null)

  const check = $derived(result.ok ? result.check : undefined)
  // Nothing is being claimed while a gate is in mid-air, so there is nothing
  // to give a verdict on.
  const showCheck = $derived(!!check && dismissed !== source && !dragPreview)

  /**
   * The drag layer, which is no longer here.
   *
   * Everything between a finger and an edit — the press that becomes a drag,
   * the document frozen at pick-up, the slide of the gates that moved, the
   * figure held still while it grows — lives in `core/ui/board` now, so that
   * something other than this editor can put a circuit board on screen. What
   * is left is the four sentences it needs from a host: what is on screen,
   * where to draw a preview, what to write, and that the carry changed.
   */
  const board = createBoard({
    preview: () => previewEl,
    anchor: () => anchorEl,
    view: () =>
      result.ok
        ? { source, geometry: result.geometry, qubits: result.qubits, spots: result.qubitSpots }
        : null,
    onpreview: (edit) => (dragPreview = edit),
    oncommit: (edit) => (source = edit.source),
    onchange: (state) => (carry = state),
    ontap: (tap) => {
      if (tap.gate.kind !== 'single' || tap.gate.angle === undefined) {
        dial = null
        return
      }
      // Measured now rather than by the dial itself: what it has to keep clear
      // of is the drawing, and only this side knows where that is.
      const drawn = (previewEl?.querySelector('svg') as SVGSVGElement | null)?.getBoundingClientRect()
      dial = {
        doc: tap.doc,
        gate: tap.gate,
        source: tap.source,
        angle: tap.gate.angle,
        at: tap.at,
        avoid: drawn && { left: drawn.left, right: drawn.right, top: drawn.top, bottom: drawn.bottom },
      }
    },
  })

  // The board has to be told when the drawing is about to be replaced and when
  // it has been, because it measures both sides of the swap. Svelte says so
  // precisely; another host would say it its own way.
  $effect.pre(() => {
    onScreen
    board.beforeRender()
  })
  $effect(() => {
    onScreen
    board.afterRender()
  })

  function flash(message: string) {
    toast = message
    setTimeout(() => (toast = ''), 1800)
  }

  async function guard(action: () => Promise<void> | void, ok: string) {
    try {
      await action()
      flash(ok)
    } catch (err) {
      flash((err as Error).message || 'Something went wrong')
    }
  }

  /** Shown under the picker: what the original drawing does not say by itself. */
  let libraryNote = $state('')

  let examplePick = $state('')
  let libraryPick = $state('')
  /** What a picker last put in the box, so anything else can clear the picker. */
  let pickedSource = $state('')

  /**
   * The pickers name what is in the source box. The moment it holds something
   * else — an edit, or a figure opened from a file — they stop being true, so
   * they go back to their placeholder.
   */
  $effect(() => {
    if (source === pickedSource) return
    examplePick = ''
    libraryPick = ''
    libraryNote = ''
  })

  function useExample(id: string) {
    const ex = EXAMPLES.find((e) => e.id === id)
    if (!ex) return
    source = ex.source
    name = ex.title
    pickedSource = ex.source
    libraryPick = ''
    libraryNote = ''
  }

  function useLibrary(id: string) {
    const entry = findEntry(id)
    if (!entry) return
    source = entry.source
    name = entry.title
    pickedSource = entry.source
    examplePick = ''
    libraryNote = [entry.origin, entry.note].filter(Boolean).join(' — ')
  }

  /**
   * Step a picker with the arrow keys instead of opening it.
   *
   * A native select opens its menu on an arrow press, so browsing a list means
   * open, move, commit, repeat. Flicking through figures one at a time is the
   * common thing to want here, so the arrows do that directly and the menu
   * stays a click — or Alt+Arrow, which is why that case is let through.
   */
  function stepPicker(
    event: KeyboardEvent,
    ids: string[],
    current: string,
    use: (id: string) => void,
  ) {
    if (event.altKey || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
    // Stopped at either end rather than wrapping, and the menu is kept shut
    // even then: an arrow that sometimes opens it would be worse than one that
    // never does.
    event.preventDefault()
    if (!ids.length) return

    const at = ids.indexOf(current)
    const down = event.key === 'ArrowDown'
    // From the placeholder there is no position to move from, so an arrow
    // enters the list at the end it came from.
    if (at < 0) return use(down ? ids[0] : ids[ids.length - 1])

    const next = at + (down ? 1 : -1)
    if (next >= 0 && next < ids.length) use(ids[next])
  }

  const exampleIds = EXAMPLES.map((e) => e.id)

  /* -- The library ------------------------------------------------------- */

  // Nothing ships with the app; the dev server seeds from library.yaml when
  // there is one. Until then the picker has nothing to show, so it stays away.
  const libraryCount = $derived(
    libraryStore.doc.groups.reduce((n, g) => n + g.entries.length, 0),
  )

  /** Every entry in drawn order, so the arrows run straight across groups. */
  const libraryIds = $derived(
    libraryStore.doc.groups.flatMap((g) => g.entries.map((e) => e.id)),
  )

  $effect(() => {
    void seedFromProject().catch(() => {
      // A malformed library.yaml should not stop the editor from opening.
      flash('Could not read library.yaml')
    })
  })

  const savedEntry = $derived(name.trim() ? findByTitle(name) : undefined)

  function saveToLibrary() {
    const title = name.trim()
    if (!title) {
      flash('Give the diagram a name first')
      return
    }
    const known = !!findByTitle(title)
    try {
      const entry = saveEntry(title, source)
      libraryPick = entry.id
      pickedSource = source
      examplePick = ''
      libraryNote = ''
      flash(known ? `Updated “${title}”` : `Saved “${title}” to the library`)
    } catch (err) {
      flash((err as Error).message)
    }
  }


  const shareParams = $derived<DiagramParams>({
    source,
    theme,
    dark,
    accent: accent || undefined,
    qubit: qubitSize,
    scale: pngScale,
  })

  const pngDpi = $derived(Math.round(pngScale * 96))

  /** This document's URL, so links work behind a sub-path or off the filesystem. */
  const shareBase = $derived(typeof location !== 'undefined' ? location.href : '/')

  const copyItem = (key: string, label: string, hint: string, get: () => Promise<string> | string) =>
    ({ key, label, hint, run: () => guard(async () => copyText(await get()), `${label} copied`) })

  // The first item is the split button's default, so PNG leads: it is what
  // pastes reliably into slides, docs and mail.
  const copyItems = $derived<MenuItem[]>([
    ...(canCopyImages()
      ? [
          {
            key: 'png-image',
            label: 'PNG image',
            hint: `Onto the clipboard at ${pngDpi} dpi — paste into slides`,
            run: () => guard(() => copyPNG(stillSvg, pngScale), 'PNG copied'),
          },
          {
            key: 'svg-image',
            label: 'SVG image',
            hint: 'Onto the clipboard as a picture, kept vector',
            run: async () => {
              try {
                const flavor = await copySVGImage(svg)
                // Say what actually happened: not every browser will put a real
                // SVG on the clipboard, and the fallback pastes differently.
                flash(
                  flavor === 'image'
                    ? 'SVG image copied'
                    : 'Copied as HTML — this browser blocks SVG on the clipboard',
                )
              } catch (err) {
                flash((err as Error).message || 'Could not copy')
              }
            },
          },
        ]
      : []),
    copyItem('svg-markup', 'SVG markup', 'The <svg> element itself, as text', () => svg),
    copyItem('svg-data', 'SVG data URL', 'Self-contained — works in <img src>', () =>
      svgDataUrl(svg),
    ),
    copyItem('png-data', 'PNG data URL', `Self-contained, at ${pngDpi} dpi`, () =>
      pngDataUrl(svg, pngScale),
    ),
    copyItem('pdf-data', 'PDF data URL', 'Vector PDF — paste into the address bar', () =>
      pdfDataUrl(svg),
    ),
  ])

  // PDF leads: these figures are bound for problem sets and exams, which are
  // built in LaTeX.
  /**
   * Encode the animation and hand it over.
   *
   * Every frame is drawn and read back, so a long one takes a moment; the toast
   * says what is happening rather than leaving the button looking dead.
   */
  async function makeMovie(kind: 'gif' | 'mp4') {
    if (making) return
    making = true
    toast = `Drawing frames…`
    try {
      const opts = movieOptions((done) => {
        toast = `Drawing frames… ${Math.round(done * 100)}%`
      })
      const blob = kind === 'gif' ? await toGif(source, opts) : await toMp4(source, opts)
      triggerDownload(blob, `${filename}.${kind}`)
      flash(`${kind.toUpperCase()} saved`)
    } catch (err) {
      flash((err as Error).message || 'Could not save it')
    } finally {
      making = false
    }
  }

  let making = $state(false)

  const saveItems = $derived<MenuItem[]>([
    {
      key: 'pdf',
      label: 'PDF',
      hint: 'Vector, page cropped to the figure — for LaTeX',
      run: () => guard(() => downloadPDF(stillSvg, filename), 'PDF saved'),
    },
    {
      key: 'svg',
      label: 'SVG',
      hint: 'Vector, and editable in Inkscape or Illustrator',
      run: () => guard(() => downloadSVG(svg, filename), 'SVG saved'),
    },
    {
      key: 'png',
      label: 'PNG',
      hint: `Raster at ${pngDpi} dpi`,
      run: () => guard(() => downloadPNG(stillSvg, filename, pngScale), 'PNG saved'),
    },
    // Only where there is something moving to save. The SVG above plays on its
    // own; these are for everywhere that will not take one.
    ...(animation
      ? [
          {
            key: 'gif',
            label: 'Animated GIF',
            hint: `${movieFps} fps, loops by itself — plays anywhere`,
            run: () => makeMovie('gif'),
          },
          ...(canMakeMp4()
            ? [{
                key: 'mp4',
                label: 'MP4 video',
                hint: `${movieFps} fps, smaller and full colour`,
                run: () => makeMovie('mp4'),
              }]
            : []),
        ]
      : []),
  ])

  const linkItems = $derived<MenuItem[]>([
    copyItem('editor', 'Editor link', 'Reopens this diagram in the editor', () =>
      editorUrl(shareBase, { ...shareParams, scale: undefined }),
    ),
    copyItem('svg-page', 'SVG link', '?format=svg — the diagram alone', () =>
      imageUrl(shareBase, 'svg', { ...shareParams, scale: undefined }),
    ),
    copyItem('png-page', 'PNG link', `?format=png — the diagram alone, at ${pngDpi} dpi`, () =>
      imageUrl(shareBase, 'png', shareParams),
    ),
    copyItem('pdf-page', 'PDF link', '?format=pdf — opens in the browser’s PDF viewer', () =>
      imageUrl(shareBase, 'pdf', { ...shareParams, scale: undefined }),
    ),
  ])

  /**
   * The rotation a dial is open on, with the document it came out of.
   *
   * Both, and `$state.raw`, for the same reason a drag freezes what it holds: a
   * gate is identified by *being* one of a document's gates, so it has to be
   * kept beside the parse it came from — and plain `$state` would hand back a
   * proxy of it, which is not one of them.
   */
  let dial = $state.raw<{
    doc: CircuitDoc
    gate: Gate
    source: string
    angle: number
    at: { x: number; y: number }
    avoid?: { left: number; right: number; top: number; bottom: number }
  } | null>(null)

  /** Right-click menu over the preview: the copy and save actions together. */
  const contextItems = $derived<MenuItem[]>([
    ...copyItems,
    ...saveItems.map((i) => ({ ...i, key: `save-${i.key}`, label: `Save as ${i.label}` })),
  ])

  /* -- Reopening a saved figure ------------------------------------------ */

  let fileInput = $state<HTMLInputElement | null>(null)
  /** Nesting depth of dragenter/dragleave, which fire for every child element. */
  let dragDepth = $state(0)

  async function openFile(file: File | null | undefined) {
    if (!file) return
    try {
      const meta = await readSourceFile(file)
      source = meta.source
      name = meta.name ?? ''
      libraryNote = ''
      flash(`Opened ${file.name}`)
    } catch (err) {
      flash((err as Error).message || 'Could not open that file')
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault()
    dragDepth = 0
    void openFile(event.dataTransfer?.files?.[0])
  }

  const ZOOM_MIN = 0.25
  const ZOOM_MAX = 3

  const clampZoom = (v: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v))

  /**
   * Keep some of the drawing in view.
   *
   * It may slide as far as the part that overflows the pane, and no further:
   * a drawing that fits stays where it is, and one zoomed past the pane can be
   * brought edge to edge but not lost off it.
   */
  function clampPan(p: { x: number; y: number }, z = zoom): { x: number; y: number } {
    const content = previewEl?.querySelector<HTMLElement>('[data-preview]')
    if (!previewEl || !content) return p
    const reach = (inner: number, outer: number) => Math.max(0, (inner * z - outer) / 2 + PAN_MARGIN)
    const rx = reach(content.offsetWidth, previewEl.clientWidth)
    const ry = reach(content.offsetHeight, previewEl.clientHeight)
    return {
      x: Math.min(rx, Math.max(-rx, p.x)),
      y: Math.min(ry, Math.max(-ry, p.y)),
    }
  }
  /** Room past the drawing's edge a pan may show, so the edge is not hard against the pane's. */
  const PAN_MARGIN = 32

  /**
   * Zoom to `next`, keeping the point under `at` (screen pixels) where it is.
   *
   * Without `at` it zooms about the middle, as the slider does.
   */
  function zoomTo(next: number, at?: { x: number; y: number }) {
    next = clampZoom(next)
    let p = pan
    if (at && previewEl) {
      const box = previewEl.getBoundingClientRect()
      // From the pane's middle, which is where the drawing's middle sits unpanned.
      const sx = at.x - (box.left + box.width / 2)
      const sy = at.y - (box.top + box.height / 2)
      const k = next / zoom
      p = { x: sx - k * (sx - pan.x), y: sy - k * (sy - pan.y) }
    }
    pan = clampPan(p, next)
    zoom = next
  }

  // The slider, the reset and Settings set the zoom directly; a pan that
  // reached past the edges at the old size is pulled back in.
  $effect(() => {
    const was = untrack(() => pan)
    const kept = clampPan(was, zoom)
    if (kept.x !== was.x || kept.y !== was.y) pan = kept
  })

  /**
   * Scrolling over the drawing slides it; a pinch zooms.
   *
   * A trackpad pinch arrives as a wheel with ctrl held, which is also what
   * ctrl and a mouse wheel give, so both zoom — multiplicatively, so a step
   * feels the same size at 30% as at 300%, and about the pointer, so what is
   * being looked at stays put. Any other scroll pans, the way a map does.
   * The browser is left the gesture when cmd or alt is held.
   */
  function onWheel(event: WheelEvent) {
    if (event.metaKey || event.altKey) return
    event.preventDefault()
    if (event.ctrlKey) {
      zoomTo(zoom * Math.exp(-event.deltaY * 0.01), { x: event.clientX, y: event.clientY })
      return
    }
    // A mouse wheel only scrolls down; shift turns it sideways, as on a page.
    const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1
    let dx = event.deltaX * lines
    let dy = event.deltaY * lines
    if (event.shiftKey && !dx) [dx, dy] = [dy, 0]
    pan = clampPan({ x: pan.x - dx, y: pan.y - dy })
  }

  /**
   * Pinching the drawing.
   *
   * Two fingers on the pane are a zoom, and one is not — so the pointers are
   * counted rather than the gesture being guessed at. `touch-action` on the
   * pane keeps one-finger scrolling with the browser and leaves the two-finger
   * case to us, which is the only part the browser would get wrong: its own
   * pinch zooms the page, and what is wanted is a bigger diagram.
   */
  const touching = new Map<number, { x: number; y: number }>()
  let pinch: { apart: number; mid: { x: number; y: number } } | null = null

  const apart = () => {
    const [a, b] = [...touching.values()]
    return Math.hypot(a.x - b.x, a.y - b.y)
  }
  const midpoint = () => {
    const [a, b] = [...touching.values()]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  }

  function trackTouch(event: PointerEvent) {
    if (event.pointerType === 'mouse') return
    touching.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (touching.size === 2) {
      // A second finger turns a drag into a zoom: nobody places a gate with two.
      board.destroy()
      pinch = { apart: apart(), mid: midpoint() }
    }
  }

  function onPinchMove(event: PointerEvent) {
    if (!touching.has(event.pointerId)) return
    touching.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (!pinch || touching.size !== 2) return
    event.preventDefault()
    // The two fingers carry the drawing along as they spread: it zooms about
    // their middle, and moves as far as their middle has.
    const mid = midpoint()
    pan = clampPan({ x: pan.x + mid.x - pinch.mid.x, y: pan.y + mid.y - pinch.mid.y })
    zoomTo((zoom * apart()) / pinch.apart, mid)
    pinch = { apart: apart(), mid }
  }

  function endTouch(event: PointerEvent) {
    touching.delete(event.pointerId)
    if (touching.size < 2) pinch = null
  }

  let menu = $state<{ x: number; y: number } | null>(null)

  function openContextMenu(event: MouseEvent) {
    event.preventDefault()

    // Keep the menu inside the viewport when right-clicking near an edge.
    menu = {
      x: Math.min(event.clientX, window.innerWidth - 260),
      y: Math.min(event.clientY, window.innerHeight - 300),
    }
  }

</script>

<svelte:window onkeydown={onUndoKey} />

<!-- Dropping a saved figure anywhere in the window reopens it. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="relative flex h-full flex-col bg-slate-50 text-slate-900"
  ondragenter={(e) => {
    if (e.dataTransfer?.types.includes('Files')) dragDepth += 1
  }}
  ondragleave={() => (dragDepth = Math.max(0, dragDepth - 1))}
  ondragover={(e) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
  }}
  ondrop={onDrop}
>
  <header class="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-4 py-2.5">
    <div class="flex items-baseline gap-2">
      <h1 class="text-base font-semibold tracking-tight">Misty States</h1>
      <span class="hidden text-xs text-slate-500 sm:inline">
        quantum state &amp; circuit diagrams
      </span>
    </div>

    <div class="ml-auto flex items-center gap-1.5">
      <button
        type="button"
        onclick={() => {
          shotsOpen = !shotsOpen
          if (shotsOpen) blochOpen = false
        }}
        disabled={!shotsOpen && !shooting.ok}
        title={shooting.ok ? 'Tally shots of the circuit against the odds' : shooting.message}
        aria-label="Shots"
        aria-pressed={shotsOpen}
        class="flex items-center gap-1.5 rounded border px-2 py-1 text-xs transition-colors
               disabled:cursor-not-allowed disabled:opacity-40
               {shotsOpen
          ? 'border-slate-800 bg-slate-800 text-white'
          : 'border-slate-300 bg-white text-slate-700 enabled:hover:bg-slate-50'}"
      >
        <Icon name="shots" />
        Shots
      </button>

      <button
        type="button"
        onclick={() => {
          blochOpen = !blochOpen
          if (blochOpen) shotsOpen = false
        }}
        disabled={!blochOpen && !bloch.ok}
        title={bloch.ok ? 'Show the qubit on a Bloch sphere' : `Only for one qubit: ${bloch.message}`}
        aria-label="Bloch sphere"
        aria-pressed={blochOpen}
        class="flex items-center gap-1.5 rounded border px-2 py-1 text-xs transition-colors
               disabled:cursor-not-allowed disabled:opacity-40
               {blochOpen
          ? 'border-slate-800 bg-slate-800 text-white'
          : 'border-slate-300 bg-white text-slate-700 enabled:hover:bg-slate-50'}"
      >
        <svg viewBox="0 0 20 20" class="h-3.5 w-3.5" aria-hidden="true">
          <circle cx="10" cy="10" r="7.4" fill="none" stroke="currentColor" stroke-width="1.5" />
          <ellipse cx="10" cy="10" rx="7.4" ry="2.6" fill="none" stroke="currentColor" stroke-width="1.1" />
          <path d="M10 10L14 5.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        </svg>
        Bloch
      </button>

      <button
        type="button"
        onclick={() => show('syntax')}
        aria-label="Syntax reference"
        aria-pressed={panel === 'syntax'}
        class="flex items-center gap-1.5 rounded border px-2 py-1 text-xs transition-colors
               {panel === 'syntax'
          ? 'border-slate-800 bg-slate-800 text-white'
          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}"
      >
        <Icon name="help" />
        Syntax
      </button>

      <button
        type="button"
        onclick={() => show('settings')}
        aria-label="Settings"
        aria-pressed={panel === 'settings'}
        class="flex items-center gap-1.5 rounded border px-2 py-1 text-xs transition-colors
               {panel === 'settings'
          ? 'border-slate-800 bg-slate-800 text-white'
          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}"
      >
        <svg viewBox="0 0 20 20" class="h-3.5 w-3.5" aria-hidden="true">
          <circle cx="10" cy="10" r="2.6" fill="none" stroke="currentColor" stroke-width="1.6" />
          <path
            d="M10 2.6v2M10 15.4v2M17.4 10h-2M4.6 10h-2M15.2 4.8l-1.4 1.4M6.2 13.8l-1.4 1.4M15.2 15.2l-1.4-1.4M6.2 6.2L4.8 4.8"
            fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"
          />
        </svg>
        Settings
      </button>
    </div>

  </header>

  <!--
    Stacked on a narrow screen, side by side once there is room. Stacked, the
    editor takes only the height it needs and the drawing gets the rest — with
    the reference hidden there is nothing else competing for the column, so
    handing the leftover space to the preview is the whole point.
  -->
  <!--
    The drawer is a column of this row, not a sheet over it: opening one takes
    width from the editor and the drawing rather than hiding them. A phone has
    no width to give, so there the panel is the page while it is open — the
    header stays, and the same button puts it away.
  -->
  <div class="flex min-h-0 flex-1">
  <!--
    The source, as a drawer of its own at the far left: the writing, then the
    tools, then the drawing. Nothing frames it — the text runs edge to edge, and
    its right edge drags like the column's. It slides in only; put away, it goes
    at once, as the other drawers do. On a phone it is the page while it is out,
    so it carries its own way back there.
  -->
  {#if sourceOpen}
    <aside
      in:slide={{ axis: 'x', duration: 160 }}
      aria-label="Source"
      style="--misty-source: {sourceWidth}px;"
      class="relative flex h-full w-full shrink-0 flex-col border-r border-slate-200 bg-white
             sm:w-[var(--misty-source)]"
    >
      <button
        type="button"
        onclick={() => (sourceOpen = false)}
        class="shrink-0 border-b border-slate-200 px-3 py-2 text-left text-xs text-slate-600 sm:hidden"
      >
        ‹ Back to the drawing
      </button>
      <SourceEditor bind:this={sourceEditor} bind:value={source} {accent} oninput={() => (typed = true)} />
      {#if !result.ok}
        <p class="shrink-0 border-t border-red-200 bg-red-50 px-3 py-2 font-mono text-xs text-red-700">
          {result.message}
        </p>
      {/if}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        onpointerdown={resizeSource}
        class="absolute top-0 right-0 z-20 hidden h-full w-2 translate-x-1/2 cursor-col-resize
               hover:bg-slate-300/60 sm:block"
      ></div>
    </aside>
  {/if}
  <main
    style="--misty-pane: {paneWidth}px;"
    class="grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] gap-0
           lg:grid-cols-[var(--misty-pane)_minmax(0,1fr)] lg:grid-rows-none
           {panel || blochOpen || shotsOpen || sourceOpen ? 'hidden sm:grid' : ''}"
  >
    <!-- Editor ------------------------------------------------------------ -->
    <!--
      A frame rather than one long scroll: the pickers and the name scroll in
      the top of it and the palette takes whatever is left, so the gates stay in
      view. The source itself is a drawer of its own, out to the left.
    -->
    <section
      class="flex max-h-[42vh] min-h-0 flex-col overflow-hidden border-slate-200
             lg:max-h-none lg:border-r"
    >
      <div class="flex min-h-0 flex-col gap-3 overflow-y-auto p-3 sm:p-4">

      <!--
        Side by side while the column is the whole page, so the two pickers cost
        one row's height rather than two and the drawing keeps the difference.
      -->
      <div class="grid gap-3 {libraryCount > 0 ? 'grid-cols-2' : 'grid-cols-1'} lg:grid-cols-1">
      <label class="flex flex-col gap-1">
        <span class="text-xs font-medium text-slate-500">Example</span>
        <select
          bind:value={examplePick}
          onchange={(e) => useExample((e.currentTarget as HTMLSelectElement).value)}
          onkeydown={(e) =>
            stepPicker(e, exampleIds, examplePick, (id) => {
              examplePick = id
              useExample(id)
            })}
          class="rounded border border-slate-300 bg-white px-2 py-1.5 text-sm"
        >
          <option value="">Choose an example…</option>
          {#each EXAMPLES as ex (ex.id)}
            <option value={ex.id}>{ex.title}</option>
          {/each}
        </select>
      </label>

      <!-- Hidden until there is a library: an empty picker says nothing. -->
      {#if libraryCount > 0}
        <label class="flex flex-col gap-1">
          <span class="text-xs font-medium text-slate-500">Library</span>
          <select
            bind:value={libraryPick}
            onchange={(e) => useLibrary((e.currentTarget as HTMLSelectElement).value)}
            onkeydown={(e) =>
              stepPicker(e, libraryIds, libraryPick, (id) => {
                libraryPick = id
                useLibrary(id)
              })}
            class="rounded border border-slate-300 bg-white px-2 py-1.5 text-sm"
          >
            <!-- The library says what it is; failing that, how big it is. -->
            <option value="">{libraryStore.doc.name || `${libraryCount} figures`}…</option>
            {#each libraryStore.doc.groups as group (group.label)}
              <optgroup label={group.label}>
                {#each group.entries as entry (entry.id)}
                  <option value={entry.id}>{entry.title}</option>
                {/each}
              </optgroup>
            {/each}
          </select>
        </label>
      {/if}
      </div>

      {#if libraryNote}
        <p class="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-500">
          {libraryNote}
        </p>
      {/if}

      <!--
        Under the pickers: what a figure is called and whether it is in the
        library belong with the choosing of it. No label —
        a text box with "Untitled" in it beside a Save button says what it is.
      -->
      <div class="flex shrink-0 items-center gap-2 text-xs">
        <input
          bind:value={name}
          placeholder="Untitled"
          spellcheck="false"
          aria-label="Diagram name"
          class="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1 text-slate-800
                 focus:border-slate-500 focus:outline-none"
        />
        <button
          type="button"
          onclick={saveToLibrary}
          disabled={!name.trim()}
          title={savedEntry
            ? 'Replace this diagram in the library'
            : 'Add this diagram to the library'}
          class="shrink-0 rounded border border-slate-300 bg-white px-2 py-1 text-slate-700
                 hover:bg-slate-50 disabled:opacity-40"
        >
          <!-- Short, because the tooltip carries the sentence and the button
               sits beside the name it is acting on. -->
          {savedEntry ? 'Update' : 'Add'}
        </button>
      </div>

      <!-- With the source put away, a mistake still has to be seen somewhere. -->
      {#if !result.ok && !sourceOpen}
        <p
          class="rounded border border-red-200 bg-red-50 px-2.5 py-2 font-mono text-xs text-red-700"
        >
          {result.message}
        </p>
      {/if}


      </div>

      <!--
        The space the reference used to take, given to the gates themselves.
        Only where there is room for it: on a phone the column is capped and
        every row of it competes with the drawing. `min-h-32` so a long error
        above cannot squeeze it away entirely.
      -->
      {#if definitions.length}
        <div class="hidden shrink-0 flex-col px-3 pb-3 sm:px-4 sm:pb-4 lg:flex">
          <DefinitionPalette {definitions} {theme} {dark} {accent} onpick={board.carryNew} />
        </div>
      {/if}
      <div class="hidden min-h-32 flex-1 flex-col px-3 pb-3 sm:px-4 sm:pb-4 lg:flex">
        <GatePalette {theme} {dark} {accent} onpick={board.carryNew} />
      </div>
    </section>

    <!-- Preview ----------------------------------------------------------- -->
    <section class="relative flex min-h-0 flex-col">
      <!--
        The divider, on this side of the line because the column opposite
        scrolls and would clip anything hanging off its edge. Wide enough to
        catch a pointer without being wide enough to see, and only where the
        columns are side by side — stacked, there is no width to trade.
      -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        onpointerdown={resizePane}
        class="absolute top-0 left-0 z-20 hidden h-full w-2 -translate-x-1/2 cursor-col-resize
               hover:bg-slate-300/60 lg:block"
      ></div>
      <div
        class="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-4 py-2 text-xs"
      >
        <!--
          At the near end of the bar, away from the file actions: it says how
          the drawing is being looked at, not what is being done to it. Only
          where there is room — on a phone a slider across the bar costs more
          than the drawing can spare, and Settings has one. Pinch and scroll
          work everywhere regardless.
        -->
        <!--
          First in the bar, nearest the drawer it opens. On every screen, unlike
          the zoom beside it: on a phone it is the only way to the text.
        -->
        <button
          type="button"
          onclick={() => (sourceOpen = !sourceOpen)}
          title={sourceOpen ? 'Put the source away' : 'Write the circuit as text'}
          aria-label="Source"
          aria-pressed={sourceOpen}
          class="flex shrink-0 items-center gap-1.5 rounded border px-2 py-1 transition-colors
                 {sourceOpen
            ? 'border-slate-800 bg-slate-800 text-white'
            : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}"
        >
          <svg viewBox="0 0 20 20" class="h-3.5 w-3.5" aria-hidden="true">
            <path
              d="M7 5.5L2.8 10L7 14.5M13 5.5l4.2 4.5L13 14.5"
              fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"
            />
          </svg>
          Source
        </button>

        <div class="hidden items-center gap-1.5 lg:flex">
          <button
            type="button"
            onclick={() => {
              zoom = 1
              pan = { x: 0, y: 0 }
            }}
            disabled={zoom === 1 && !pan.x && !pan.y}
            title="Back to 100%"
            class="rounded px-1 py-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800
                   disabled:hover:bg-transparent disabled:hover:text-slate-500"
          >
            Zoom
          </button>
          <input
            type="range"
            min={ZOOM_MIN}
            max={ZOOM_MAX}
            step="0.05"
            bind:value={zoom}
            class="w-24"
            aria-label="Zoom"
          />
          <span class="w-9 font-mono text-slate-500">{Math.round(zoom * 100)}%</span>
        </div>

        {#if hasAnswer}
          <button
            type="button"
            onclick={() => (answers = !answers)}
            aria-pressed={answers}
            title={answers ? 'Hide the answer' : 'Show the answer'}
            class="flex shrink-0 items-center gap-1.5 rounded border px-2 py-1 transition-colors
                   {answers
              ? 'border-slate-800 bg-slate-800 text-white'
              : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}"
          >
            <Icon name="eye" />
            <!--
              Both labels occupy one grid cell, so the button is as wide as the
              longer of them and does not resize as it is pressed — a control
              that moves under the pointer invites a second, unmeant click.
            -->
            <span class="grid">
              <span aria-hidden="true" class="invisible col-start-1 row-start-1">Show answer</span>
              <span class="col-start-1 row-start-1 text-center">
                {answers ? 'Answer' : 'Show answer'}
              </span>
            </span>
          </button>
        {/if}

        <div class="ml-auto flex flex-wrap items-center gap-1.5">
          <input
            bind:this={fileInput}
            type="file"
            accept=".svg,.png,.pdf,.txt,image/svg+xml,image/png,application/pdf,text/plain"
            class="hidden"
            onchange={(e) => {
              const input = e.currentTarget as HTMLInputElement
              void openFile(input.files?.[0])
              // Clear it, so picking the same file twice fires again.
              input.value = ''
            }}
          />
          <button
            type="button"
            onclick={() => fileInput?.click()}
            title="Open a figure saved from this app — its source travels inside the file"
            class="flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2 py-1
                   text-slate-700 hover:bg-slate-50"
          >
            <Icon name="open" />
            Open
          </button>

          <MenuButton label="Copy" icon="copy" items={copyItems} width="w-72" />
          <MenuButton label="Save" icon="download" items={saveItems} width="w-72" />
          <MenuButton
            label="Link"
            icon="link"
            items={linkItems}
            width="w-72"
            footer="Links open a page; the data URLs above are the image itself."
          />
        </div>
      </div>

      <!--
        Stepping and the written state get contextual rows of the same kind as
        playback: on only when asked for, and immediately above the drawing they
        describe rather than buried in the settings panel.
      -->
      {#if stepOn && canStep}
        <div
          class="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-1.5 text-xs"
        >
          <button
            type="button"
            onclick={() => (stepAt = Math.max(0, stepAt - 1))}
            disabled={stepAt === 0}
            aria-label="Back a layer"
            class="rounded p-1 text-slate-600 hover:bg-slate-200 hover:text-slate-900
                   disabled:text-slate-300 disabled:hover:bg-transparent"
          >
            <Icon name="stepBack" class="h-4 w-4" />
          </button>
          <input
            type="range"
            min="0"
            max={layerCount}
            step="1"
            bind:value={stepAt}
            class="min-w-20 flex-1"
            aria-label="Step through the circuit"
          />
          <button
            type="button"
            onclick={() => (stepAt = Math.min(layerCount, stepAt + 1))}
            disabled={stepAt === layerCount}
            aria-label="On a layer"
            class="rounded p-1 text-slate-600 hover:bg-slate-200 hover:text-slate-900
                   disabled:text-slate-300 disabled:hover:bg-transparent"
          >
            <Icon name="stepNext" class="h-4 w-4" />
          </button>
          <span class="shrink-0 whitespace-nowrap text-slate-500">{stepLabelFor}</span>
        </div>
      {/if}

      {#if diracOn && dirac?.length}
        <!-- Selectable, and one click copies the lot: the point of writing it
             out is to take it somewhere else. -->
        <button
          type="button"
          onclick={() => guard(() => copyText(dirac.join('\n')), 'State copied')}
          title="Copy"
          class="block w-full select-text overflow-x-auto border-b border-slate-200 bg-slate-50
                 px-4 py-1.5 text-left text-sm whitespace-nowrap text-slate-700
                 hover:bg-slate-100"
        >
          {#each dirac as line, i (i)}
            <span class="mr-4 inline-block whitespace-nowrap">{line}</span>
          {/each}
        </button>
      {/if}

      <!--
        Playback gets a row of its own rather than a corner of the zoom bar:
        it is what you are doing while looking at an animation, not a setting,
        and it appears only when there is something to play.
      -->
      {#if animation}
        <div
          class="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-slate-50
                 px-4 py-1.5 text-xs"
        >
          <div class="flex items-center gap-1">
            <button
              type="button"
              onclick={() => {
                pause()
                at = 0
              }}
              disabled={at === 0}
              title="Back to the start"
              class="rounded p-1.5 text-slate-600 hover:bg-slate-200 hover:text-slate-900
                     disabled:text-slate-300 disabled:hover:bg-transparent"
            >
              <Icon name="rewind" class="h-5 w-5" />
            </button>
            <button
              type="button"
              onclick={() => goToStep(-1)}
              disabled={stepNow === 0}
              title="Previous step"
              class="rounded p-1.5 text-slate-600 hover:bg-slate-200 hover:text-slate-900
                     disabled:text-slate-300 disabled:hover:bg-transparent"
            >
              <Icon name="stepBack" class="h-5 w-5" />
            </button>
            <button
              type="button"
              onclick={() => (playing ? pause() : play())}
              title={playing ? 'Pause' : 'Play'}
              class="rounded p-1.5 text-slate-700 hover:bg-slate-200 hover:text-slate-900"
            >
              <Icon name={playing ? 'pause' : 'play'} class="h-6 w-6" />
            </button>
            <button
              type="button"
              onclick={() => goToStep(1)}
              disabled={stepNow === animation.steps.length - 1}
              title="Next step"
              class="rounded p-1.5 text-slate-600 hover:bg-slate-200 hover:text-slate-900
                     disabled:text-slate-300 disabled:hover:bg-transparent"
            >
              <Icon name="stepNext" class="h-5 w-5" />
            </button>
            <button
              type="button"
              onclick={toggleRepeat}
              aria-pressed={repeat}
              title={repeat ? 'Repeating — click to play once' : 'Play once — click to repeat'}
              class="ml-1 flex items-center gap-1 rounded border px-1.5 py-1 transition-colors
                     {repeat
                ? 'border-slate-800 bg-slate-800 text-white'
                : 'border-slate-300 bg-white text-slate-500 hover:border-slate-400'}"
            >
              <Icon name="repeat" class="h-4 w-4" />
              <span class="text-[11px]">{repeat ? 'Repeat' : 'Once'}</span>
            </button>
          </div>

          <input
            type="range"
            list="misty-keyframes"
            min="0"
            max={finishAt}
            step="0.01"
            value={at}
            oninput={(e) => {
              pause()
              at = snap(Number((e.currentTarget as HTMLInputElement).value))
            }}
            class="min-w-24 flex-1"
            aria-label="Scrub the animation"
          />
          <!--
            Ticks under the slider, one per step, drawn by the browser at the
            positions the thumb travels through. The values are rounded onto the
            slider's own grid: a tick off the grid is silently not drawn, which
            is why only the one at nought used to appear. Snapping still uses
            the exact time, the two differing by less than a hundredth of a
            second.
          -->
          <datalist id="misty-keyframes">
            {#each animation.steps as step, i (i)}
              <option value={step.t.toFixed(2)}></option>
            {/each}
          </datalist>

          <span class="w-40 shrink-0 whitespace-nowrap text-right text-slate-500">
            {stepLabel}
            <span class="font-mono text-slate-400">
              {stepNow + 1}/{animation.steps.length}
            </span>
          </span>
        </div>
      {/if}

      <!--
        The verdict reads across the top of the drawing rather than sitting in
        the toolbar: it is about what is below it, and given a whole line it can
        say *what* did not check out instead of hiding that in a tooltip.

        Subtle by design even so — a verdict, not an error. A figure that does
        not check out still draws, because drawing a wrong one is sometimes the
        exercise, which is also why it can be waved away.
      -->
      {#if showCheck && check}
        <div
          role="status"
          class="flex items-center gap-2 border-b px-4 py-1.5 text-xs
                 {check.ok
            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
            : 'border-red-200 bg-red-50 text-red-800'}"
        >
          <svg viewBox="0 0 20 20" class="h-3.5 w-3.5 shrink-0" aria-hidden="true">
            {#if check.ok}
              <path
                d="M4.5 10.5l3.5 3.5 7.5-8"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            {:else}
              <path
                d="M5 5l10 10M15 5L5 15"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
              />
            {/if}
          </svg>
          <span class="shrink-0 font-medium">
            {check.ok ? 'Checks out' : "Doesn't check out"}
          </span>
          <span class="min-w-0 flex-1 truncate opacity-80" title={check.problems.join('\n')}>
            {check.ok
              ? `${check.checked} claim${check.checked === 1 ? '' : 's'} in this diagram`
              : check.problems.join(' · ')}
          </span>
          <button
            type="button"
            onclick={() => (dismissed = source)}
            aria-label="Dismiss the check"
            class="-mr-1 shrink-0 rounded px-1 opacity-60 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      {/if}

      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div
        role="img"
        aria-label="Rendered diagram. Right-click for copy and save options."
        oncontextmenu={openContextMenu}
        onwheel={onWheel}
        bind:this={previewEl}
        draggable={result.ok}
        ondragstart={onDragOut}
        onpointerdown={(e) => {
          trackTouch(e)
          // A press on a gate or qubit is the board's; an empty one is left for
          // a drag out. `pinch` means two fingers, which is never either.
          pressClaimed = !pinch && board.press(e)
        }}
        onpointermove={onPinchMove}
        onpointerup={endTouch}
        onpointercancel={endTouch}
        title="Drag the figure into slides; scroll to pan, pinch to zoom"
        style="touch-action: pan-x pan-y;"
        class="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-8
               {dark ? 'checkerboard-dark' : 'checkerboard'}
               {carry.carrying ? 'ring-2 ring-slate-400 ring-inset' : ''}"
      >
        <!--
          Faded while the source will not parse.

          What is on screen then is the last drawing that worked, kept so the
          pane does not go blank mid-keystroke — but it is no longer of the text
          in the box, and nothing can be dragged onto it, because a drop would
          be worked out against a source the author has since changed and would
          throw their edit away. Saying that with the message alone left the
          picture looking live and the pointer looking broken.
        -->
        <div
          data-preview
          class="transition-opacity {result.ok ? '' : 'opacity-40 grayscale'}"
          style="transform: translate({pan.x}px, {pan.y}px) scale({zoom}); transform-origin: center;
                 --misty-play: paused; --misty-at: -{at}s;"
        >
          <!-- A wrapper of its own, so the drag can hold the drawing still
               without the template overwriting the transform each render. -->
          <div bind:this={anchorEl} class="relative" style="transform-origin: center;">
            <!-- Generated by our own renderer; all values are escaped in svg.ts. -->
            {@html onScreen}
            {#if pulses.length && result.ok && result.geometry}
              <ShotPulse {pulses} geometry={result.geometry} svg={onScreen} />
            {/if}
          </div>
        </div>
      </div>

      <!--
        Calculate and Animate, in the corner of the drawing.

        Tiles of the same make as the gate palette's — white, a slate edge that
        darkens under the pointer — so they read as part of the app rather than
        laid on top of it. Both are toggles, and pressed looks the way every
        other pressed toggle here does. The pane ignores the pointer around them
        so a drag across the drawing is not caught by the gap between.
      -->
      <div class="pointer-events-none absolute right-4 bottom-4 z-10 flex gap-2">
        <button
          type="button"
          onclick={takeShot}
          disabled={!shooting.ok || running || stepOn || animated}
          title={!shooting.ok
            ? shooting.message
            : stepOn
              ? 'Turn off stepping to take a shot'
              : animated
                ? 'Stop animating to take a shot'
                : 'Run the circuit once: each measurement shows what it read'}
          class="pointer-events-auto flex h-16 w-16 flex-col items-center justify-center gap-1
                 rounded-lg border border-slate-300 bg-white text-slate-700 shadow-sm transition-colors
                 disabled:cursor-not-allowed disabled:opacity-50
                 enabled:hover:border-slate-400 enabled:hover:bg-slate-50 enabled:hover:text-slate-900"
        >
          <Icon name="shot" class="h-6 w-6" />
          <span class="text-[11px] font-medium">Shot</span>
        </button>
        <button
          type="button"
          onclick={flipAnimate}
          disabled={!!animateBlocked}
          aria-pressed={animated}
          title={animateBlocked ?? (animated ? 'Stop animating (removes `animate`)' : 'Watch the qubits move through the gates (adds `animate`)')}
          class="pointer-events-auto flex h-16 w-16 flex-col items-center justify-center gap-1
                 rounded-lg border shadow-sm transition-colors
                 disabled:cursor-not-allowed disabled:opacity-50
                 {animated
            ? 'border-slate-800 bg-slate-800 text-white hover:bg-slate-700'
            : 'border-slate-300 bg-white text-slate-700 enabled:hover:border-slate-400 enabled:hover:bg-slate-50 enabled:hover:text-slate-900'}"
        >
          <Icon name={animated ? 'pause' : 'play'} class="h-6 w-6" />
          <span class="text-[11px] font-medium">Animate</span>
        </button>
        <button
          type="button"
          onclick={addCalculate}
          disabled={!!calculateBlocked}
          aria-pressed={calculated}
          title={calculateBlocked ??
            (calculated
              ? 'Take the worked-out state off the end of the circuit'
              : 'Work out the state at the end of the circuit (adds `calculate`, and starts the qubits white if no input is given)')}
          class="pointer-events-auto flex h-16 w-16 flex-col items-center justify-center gap-1
                 rounded-lg border shadow-sm transition-colors
                 disabled:cursor-not-allowed disabled:opacity-50
                 {calculated
            ? 'border-slate-800 bg-slate-800 text-white hover:bg-slate-700'
            : 'border-slate-300 bg-white text-slate-700 enabled:hover:border-slate-400 enabled:hover:bg-slate-50 enabled:hover:text-slate-900'}"
        >
          <Icon name="equals" class="h-6 w-6" />
          <span class="text-[11px] font-medium">Calculate</span>
        </button>
      </div>
    </section>
  </main>

  {#if shotsOpen}
    <SidePanel title="Shots" onclose={() => (shotsOpen = false)}>
      <ShotsPanel
        shapes={shooting.ok ? shooting.shapes : []}
        odds={shooting.ok ? shooting.odds : []}
        {tally}
        total={shotTotal}
        last={lastShot?.record ?? null}
        {running}
        runSize={RUN_SIZE}
        blocked={shooting.ok ? (stepOn ? 'Turn off stepping to take shots.' : animated ? 'Stop animating to take shots.' : null) : shooting.message}
        onshot={takeShot}
        onrun={runShots}
        onreset={resetShots}
      />
    </SidePanel>
  {/if}

  {#if blochOpen}
    <SidePanel title="Bloch sphere" onclose={() => (blochOpen = false)}>
      {#if bloch.ok}
        <BlochSphere path={bloch.path} at={blochLayers} {theme} {accent} {shapeOrder} />
      {:else}
        <p class="p-4 text-sm text-slate-500">
          A Bloch sphere shows a single qubit. {bloch.message[0].toUpperCase() + bloch.message.slice(1)}.
        </p>
      {/if}
    </SidePanel>
  {/if}

  <SettingsPanel
    open={panel === 'settings'}
    {theme}
    {dark}
    {accent}
    {pngScale}
    {separator}
    {cloudFluff}
    {cloudPad}
    {qubitSize}
    {factorCalculated}
    {exactOdds}
    {keepSign}
    {coefficients}
    phaseDial={phaseDial}
    {animateInside}
    {movieFps}
    {checking}
    {dragFormat}
    {shapeOrder}
    {canStep}
    {stepOn}
    {diracOn}
    {zoom}
    zoomMin={ZOOM_MIN}
    zoomMax={ZOOM_MAX}
    onzoomchange={(v: number) => (zoom = v)}
    hasDirac={!!dirac?.length}
    onstepchange={(v: boolean) => (stepOn = v)}
    ondiracchange={(v: boolean) => (diracOn = v)}
    onclose={() => (panel = null)}
    oneditlibrary={() => {
      panel = null
      libraryOpen = true
    }}
    onthemechange={(t) => (theme = t)}
    ondarkchange={(d) => (dark = d)}
    onaccentchange={(a) => (accent = a)}
    onpngscalechange={(s) => (pngScale = s)}
    onseparatorchange={(v) => (separator = v)}
    oncloudfluffchange={(v) => (cloudFluff = v)}
    oncloudpadchange={(v) => (cloudPad = v)}
    onqubitsizechange={(v) => (qubitSize = v)}
    onfactorchange={(v) => (factorCalculated = v)}
    onexactoddschange={(v) => (exactOdds = v)}
    onkeepsignchange={(v) => (keepSign = v)}
    oncoefficientschange={(v) => (coefficients = v)}
    ondialchange={(v) => (phaseDial = v)}
    oninsidechange={(v) => (animateInside = v)}
    onfpschange={(v) => (movieFps = v)}
    oncheckingchange={(v) => (checking = v)}
    ondragformatchange={(v) => (dragFormat = v)}
    onshapeorderchange={(o) => (shapeOrder = o)}
  />

  {#if panel === 'syntax'}
    <SidePanel title="Syntax" onclose={() => (panel = null)}>
      <SyntaxHelp {theme} {dark} {accent} onpick={board.carryNew} />
    </SidePanel>
  {/if}
  </div>

  {#if dragDepth > 0}
    <div
      class="pointer-events-none absolute inset-3 z-50 flex items-center justify-center rounded-lg
             border-2 border-dashed border-slate-400 bg-white/80 text-sm font-medium text-slate-600"
    >
      Drop an SVG, PNG or PDF saved from this app to keep editing it
    </div>
  {/if}

  {#if menu}
    <!-- Click-away backdrop; sits under the menu. -->
    <button
      type="button"
      aria-label="Close menu"
      onclick={() => (menu = null)}
      oncontextmenu={(e) => {
        e.preventDefault()
        menu = null
      }}
      class="fixed inset-0 z-30 cursor-default"
    ></button>
    <div class="fixed z-40 w-64" style="left: {menu.x}px; top: {menu.y}px;">
      <MenuItems
        items={contextItems}
        onpick={(item) => {
          menu = null
          void item.run()
        }}
      />
    </div>
  {/if}

  {#if libraryOpen}
    <LibraryEditor onclose={() => (libraryOpen = false)} />
  {/if}

  {#if dial}
  {#key dial.gate}
  <!--
    Turning previews the way a drag does — drawn from what the source *would*
    be, written only when the dial is let go — so one turn is one edit.
  -->
  <AngleDial
    angle={dial.angle}
    at={dial.at}
    avoid={dial.avoid}
    onpreview={(deg) => {
      const edit = setAngle(dial!.source, dial!.doc, dial!.gate, deg)
      dragPreview = edit ? { source: edit.source, line: edit.line } : null
    }}
    oncommit={(deg) => {
      const edit = setAngle(dial!.source, dial!.doc, dial!.gate, deg)
      dragPreview = null
      if (edit) source = edit.source
    }}
    onclose={() => {
      dragPreview = null
      dial = null
    }}
  />
  {/key}
{/if}

{#if carry.carrying && carry.at}
    <!--
      What you are holding, drawn under the pointer. Transparent to the pointer
      itself, or it would be the thing every move landed on.
    -->
    <div
      class="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2 rounded border
             px-2 py-1 font-mono text-xs shadow-lg
             {carry.removing
        ? 'border-red-400 bg-red-50/95 text-red-700 line-through'
        : 'border-slate-400 bg-white/90 text-slate-700'}"
      style="left: {carry.at.x}px; top: {carry.at.y}px;"
    >
      {heldName}
    </div>
  {/if}

  {#if toast}
    <div
      class="pointer-events-none fixed bottom-5 left-1/2 -translate-x-1/2 rounded-full
             bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg"
    >
      {toast}
    </div>
  {/if}
</div>
