import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { ModelCompleteResult, On, RenderSurface } from 'claude-code'

import {
  EXPERT_CAP, GP_CAP, LESSON_HINT, ORIGINAL_CAP, RAINBOW,
  boosted, capSvg, cleanReply, gpAsk, lessonSvg, letters, noteFor, parseReply, skillBody,
} from '../hooks/bar'

const band = <S extends RenderSurface>(surface: S, isWorking = false) =>
  ({
    plugin: 'generational-prompter-mod',
    surface,
    component: 'AbovePrompt',
    props: { hasSurvey: false, isCollapsed: false, isWorking, maxRows: 10, bodyColumns: 120, scroll: { offset: 0, bodyRows: 10 }, view: {} },
  }) as const

// Nothing sits beneath the plugin: these hooks stand for the engine, and
// record the effort each request reaches it with and each command run.
// With `isClockMocked`, the test's mock.clock answers $.clock instead.
function engine(on: On, contextPercent = 9, isClockMocked = false) {
  const efforts: unknown[] = []
  const contexts: (readonly string[])[] = []
  const runs: string[] = []
  const toasts: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'ultra' } }))
  on('command.run', (_, e) => {
    runs.push(e.command)
    return { text: '' }
  })
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { tokens: 18000, window: 200000, percent: contextPercent },
      rateLimits: [
        { kind: 'seven_day', percentUsed: 42 },
        { kind: 'five_hour', percentUsed: 5 },
      ],
    },
  }))
  on('prompt.submit', (_, e) => {
    contexts.push(e.context ?? [])
    return { text: e.text, context: e.context }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_, e) {
    efforts.push(e.agentId ? `${e.agentId}:${e.effort}` : e.effort)
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn' as const, usage: null }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('ui.toast', (_, e) => {
    toasts.push(String((e as { text?: unknown }).text ?? ''))
    return { value: undefined }
  })
  if (!isClockMocked) {
    on('clock.now', () => ({ value: 1_000_000 }))
    on('clock.every', () => ({ value: undefined }))
    on('clock.after', () => ({ value: undefined }))
  }
  // The engine's own band beneath: an empty box.
  on('ui.render', ($, e) => {
    const { Box } = $.ui.resolve(e)
    return <Box />
  })
  return { efforts, contexts, runs, toasts }
}

async function step($: Engine, turnId: string, index: number, effort: string, agentId?: string, model = 'claude-opus-5-5') {
  const stream = $.turn.step({ turnId, index, model, effort: effort as 'medium', messageCount: 1, ...(agentId ? { agentId } : {}) })
  let r = await stream.next()
  while (!r.done) r = await stream.next()
}

const start = ($: Engine, turnId: string) => $.turn.start({ text: 'go', turnId })
const complete = ($: Engine, turnId: string) =>
  $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId, reason: 'answer' })
const submit = ($: Engine, text: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
const ultra = ($: Engine) =>
  $.command.run({ command: 'ultra', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 100 } })

const REFRAME_MD = '---\nname: reframe\ndescription: test\n---\n\n# Reframe\n\nName the expert terms.\n'
const SHARPEN_MD = '---\nname: sharpen\ndescription: test\n---\n\n# Sharpen\n\nDeeper, not bigger.\n'
const usage = { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

const DRAFT = 'make the car go boom but not dumb boom, like way better'
const EXPERT = 'Build a staged vehicle destruction effect with rigid-body fracture and a secondary fireball.'
const REPLY =
  '<words>\n' +
  'rigid-body fracture | breaking a solid into pieces that fly by real physics\n' +
  '- secondary explosion | a second, later blast set off by the first\n' +
  '3. debris field | where the broken pieces land and stay\n' +
  '</words>\n' +
  `<prompt>\n${EXPERT}\n</prompt>`

// The prompt box, the pstack files and the model, as the Generational Prompter
// button meets them. `drafts` answers each read of the box in turn (the last one
// repeats) until something fills it; then it holds what was filled. `answer` is
// the model's reply. `hasSkills: false` leaves the pstack files out.
function world(on: On, drafts: string[], answer: () => Promise<ModelCompleteResult>, hasSkills = true) {
  const filled: { text: string; mode: string }[] = []
  const asks: { model: string; effort: unknown; prompt: string }[] = []
  const forks: string[] = []
  const traces: string[] = []
  const box: { text: string | null } = { text: null }
  let reads = 0
  on('prompt.read', () => {
    const text = box.text ?? drafts[Math.min(reads++, drafts.length - 1)] ?? ''
    return { value: { text, cursor: text.length } }
  })
  // The press's trace file: kept in memory, never written to disk.
  on('fs.write', (_, e) => {
    traces.push(e.text)
    return { value: undefined }
  })
  on('fs.read', (_, e) => {
    if (hasSkills && e.path.endsWith('/pstack/reframe/SKILL.md')) return { value: REFRAME_MD }
    if (hasSkills && e.path.endsWith('/pstack/sharpen/SKILL.md')) return { value: SHARPEN_MD }
    return { deny: 'no such file' }
  })
  on('model.fork', (_, e) => {
    forks.push(e.prompt)
    return { value: { isAnswered: false, reason: 'nothing-to-fork' } }
  })
  on('model.complete', async (_, e) => {
    asks.push({ model: e.model, effort: e.effort, prompt: e.prompt })
    return { value: await answer() }
  })
  on('prompt.fill', (_, e) => {
    filled.push({ text: e.text, mode: e.mode })
    box.text = e.text
    return { isFilled: true }
  })
  return { filled, asks, forks, traces, box }
}

const sources = async (ui: { findAll: (q: { type: string }) => Promise<{ props: Record<string, unknown> }[]> }) =>
  (await ui.findAll({ type: 'Svg' })).map(s => String(s.props.source))

test('the terminal draws circle glyphs and a rainbow Generational Prompter Button', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(band('terminal'))
  expect(await ui.find({ type: 'Button', key: 'master-prompt' })).toBe(undefined)
  expect((await ui.find({ type: 'Button', key: 'generational-prompter' }))?.text).toContain('Generational Prompter')
  const first = (await ui.findAll({ type: 'Text' })).find(t => t.text === 'G')
  expect(first?.props.color).toBe(RAINBOW[0])
  expect((await ui.find({ type: 'Text', text: '9%' }))?.text).toBe(' 9%')
  expect((await ui.find({ type: 'Text', text: '42%' }))?.text).toBe(' 42%')
  expect((await ui.find({ type: 'Text', text: '◑' }))?.text).toBe('◑')
  // No lesson row before a rewrite.
  expect(await ui.find({ type: 'Button', key: 'gp-restore' })).toBe(undefined)
  await ui.unmount()
})

test('the desktop draws rings and the Generational Prompter key cap', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount(band('desktop'))
  expect(await ui.find({ type: 'Button', key: 'generational-prompter' })).toBe(undefined)
  const svgs = await sources(ui)
  expect(svgs).toHaveLength(4)
  expect(svgs[3]).toBe(capSvg(GP_CAP, 'rest'))
  // The Versed main action: a light fill, ink letters, no rainbow; the spectrum passes only while on.
  expect(capSvg(GP_CAP, 'rest')).toContain('<rect class="cap" width="185" height="28" rx="6" fill="#edece7"/>')
  expect(capSvg(GP_CAP, 'rest')).toContain('fill="#131312">Generational Prompter<')
  expect(capSvg(GP_CAP, 'rest')).not.toContain(RAINBOW[0])
  expect(capSvg(GP_CAP, 'rest')).not.toContain('class="band"')
  expect(capSvg(GP_CAP, 'on')).toContain('class="band"')
  expect(capSvg(GP_CAP, 'on')).toContain('@keyframes')
  expect(capSvg(ORIGINAL_CAP, 'rest')).not.toContain('#edece7')
  expect(capSvg(GP_CAP, 'rest')).not.toContain('@keyframes')
  expect(capSvg(ORIGINAL_CAP, 'rest')).toContain('>Original draft<')
  expect(await ui.find({ type: 'Client', key: 'generational-prompter' })).not.toBe(undefined)
  expect(await ui.find({ type: 'Client', key: 'gp-restore' })).toBe(undefined)
  await ui.unmount()
})

test('a click turns the draft into an expert prompt with reframe then sharpen, and shows the 3 words', async ($, on) => {
  const { toasts } = engine(on, 9, true)
  const clock = mock.clock(on)
  let release: (() => void) | undefined
  const gate = new Promise<void>(resolve => {
    release = resolve
  })
  const { filled, asks, forks, traces } = world(on, [DRAFT], async () => {
    await gate
    return { isAnswered: true, text: REPLY, usage }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount(band('desktop'))
  await ui.pointer({ type: 'down', x: 3, y: 0, button: 'left', in: 'generational-prompter' })
  await clock.advance(1)
  // While Claude writes, the cap is on and shimmers.
  expect((await sources(ui))[3]).toBe(capSvg(GP_CAP, 'on'))
  // Claude Opus 5.5 at medium effort writes it, never a fork of the session.
  expect(asks.map(a => [a.model, a.effort])).toEqual([['claude-opus-5-5', 'medium']])
  expect(forks).toEqual([])
  const ask = asks[0]?.prompt ?? ''
  expect(ask).toContain('Name the expert terms.')
  expect(ask).toContain('Deeper, not bigger.')
  expect(ask.indexOf('<skill name="reframe"')).toBeLessThan(ask.indexOf('<skill name="sharpen"'))
  expect(ask).not.toContain('description: test')
  expect(ask).toContain(`<draft>\n${DRAFT}\n</draft>`)

  release?.()
  await clock.settle()
  // Only the expert prompt lands in the box: no words block, no tags.
  expect(filled).toEqual([{ text: EXPERT, mode: 'replace' }])
  const svgs = await sources(ui)
  expect(svgs[3]).toBe(capSvg(GP_CAP, 'rest'))
  // The lesson row: the words as an interactive Svg (CSS hover), and the Original draft cap.
  const lessonNode = (await ui.findAll({ type: 'Svg' })).find(s => String(s.props.source).includes('Expert words'))
  expect(lessonNode?.props.isInteractive).toBe(true)
  const lesson = String(lessonNode?.props.source)
  for (const term of ['rigid-body fracture', 'secondary explosion', 'debris field']) expect(lesson).toContain(term)
  expect(lesson).toContain('breaking a solid into pieces that fly by real physics')
  expect(String(lessonNode?.props.alt)).toContain('debris field, where the broken pieces land and stay')
  expect(svgs).toContain(capSvg(ORIGINAL_CAP, 'rest'))
  expect(await ui.find({ type: 'Client', key: 'gp-restore' })).not.toBe(undefined)
  expect(toasts.at(-1)).toContain('Hover the expert words')
  // The trace says how long the press took.
  expect(traces.at(-1)).toMatch(/seconds: \d/)
  await ui.unmount()
})

test('Original draft puts the draft back, and Expert prompt brings the prompt back, keeping edits', async ($, on) => {
  engine(on, 9, true)
  const clock = mock.clock(on)
  const { filled, box } = world(on, [DRAFT], async () => ({ isAnswered: true, text: REPLY, usage }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount(band('desktop'))
  await ui.pointer({ type: 'down', x: 3, y: 0, button: 'left', in: 'generational-prompter' })
  await clock.advance(1)
  await clock.settle()
  expect(filled.map(f => f.text)).toEqual([EXPERT])

  await ui.pointer({ type: 'down', x: 3, y: 0, button: 'left', in: 'gp-restore' })
  await clock.advance(1)
  await clock.settle()
  expect(filled.map(f => f.text)).toEqual([EXPERT, DRAFT])
  expect(await sources(ui)).toContain(capSvg(EXPERT_CAP, 'rest'))

  // You edit the draft, then go back to the expert prompt, then to the draft again.
  box.text = `${DRAFT}!!`
  await ui.pointer({ type: 'down', x: 3, y: 0, button: 'left', in: 'gp-restore' })
  await clock.advance(1)
  await clock.settle()
  await ui.pointer({ type: 'down', x: 3, y: 0, button: 'left', in: 'gp-restore' })
  await clock.advance(1)
  await clock.settle()
  expect(filled.map(f => f.text)).toEqual([EXPERT, DRAFT, EXPERT, `${DRAFT}!!`])
  await ui.unmount()
})

test('the terminal shows the words in color, a meaning on hover, and the 8 key swaps', async ($, on) => {
  engine(on, 9, true)
  const clock = mock.clock(on)
  const { filled } = world(on, [DRAFT], async () => ({ isAnswered: true, text: REPLY, usage }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(band('terminal'))
  await ui.press({ key: 'generational-prompter' })
  await clock.advance(1)
  await clock.settle()
  expect((await ui.find({ type: 'Text', text: 'rigid-body fracture' }))?.props.bold).toBe(true)
  expect((await ui.find({ type: 'Text', text: LESSON_HINT }))?.text).toBe(LESSON_HINT)
  // Each meaning waits hidden, as a card over the hint line, until its word is
  // hovered (the hover itself is the surface's: a mounted tree's props omit it).
  const card = await ui.find({ type: 'Box', key: 'gp-meaning-1' })
  expect(card?.props.display).toBe('none')
  expect(card?.props.position).toBe('absolute')
  expect(card?.text).toBe('secondary explosion: a second, later blast set off by the first')
  const restore = await ui.find({ type: 'Button', key: 'gp-restore' })
  expect(restore?.text).toBe('Original draft')
  expect(restore?.props.hotkey).toBe('8')

  await ui.press({ key: 'gp-restore' })
  await clock.advance(1)
  await clock.settle()
  expect(filled.map(f => f.text)).toEqual([EXPERT, DRAFT])
  expect((await ui.find({ type: 'Button', key: 'gp-restore' }))?.text).toBe('Expert prompt')
  await ui.unmount()
})

test('sending a message ends the lesson row', async ($, on) => {
  engine(on, 9, true)
  const clock = mock.clock(on)
  world(on, [DRAFT], async () => ({ isAnswered: true, text: REPLY, usage }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(band('terminal'))
  await ui.press({ key: 'generational-prompter' })
  await clock.advance(1)
  await clock.settle()
  expect(await ui.find({ type: 'Button', key: 'gp-restore' })).not.toBe(undefined)
  await submit($, EXPERT)
  expect(await ui.find({ type: 'Button', key: 'gp-restore' })).toBe(undefined)
  await ui.unmount()
})

test('an empty draft asks for one first and calls no model', async ($, on) => {
  const { toasts } = engine(on, 9, true)
  const clock = mock.clock(on)
  const { filled, asks } = world(on, ['   '], async () => ({ isAnswered: true, text: 'x', usage }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(band('terminal'))
  await ui.press({ key: 'generational-prompter' })
  await clock.advance(1)
  await ui.unmount()
  expect(asks).toEqual([])
  expect(filled).toEqual([])
  expect(toasts.at(-1)).toContain('Type what you want first')
})

test('without its pstack files it says so and calls no model', async ($, on) => {
  const { toasts } = engine(on, 9, true)
  const clock = mock.clock(on)
  const { filled, asks } = world(on, [DRAFT], async () => ({ isAnswered: true, text: REPLY, usage }), false)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(band('terminal'))
  await ui.press({ key: 'generational-prompter' })
  await clock.advance(1)
  await ui.unmount()
  expect(asks).toEqual([])
  expect(filled).toEqual([])
  expect(toasts.at(-1)).toContain('missing its pstack skills')
})

test('a draft changed while Claude writes is left as it is', async ($, on) => {
  const { toasts } = engine(on, 9, true)
  const clock = mock.clock(on)
  const { filled } = world(on, ['first draft', 'first draft, then more'], async () => ({ isAnswered: true, text: REPLY, usage }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(band('terminal'))
  await ui.press({ key: 'generational-prompter' })
  await clock.advance(1)
  expect(await ui.find({ type: 'Button', key: 'gp-restore' })).toBe(undefined)
  await ui.unmount()
  expect(filled).toEqual([])
  expect(toasts.at(-1)).toContain('stays as you left it')
})

test('a rewrite that times out leaves the draft as it is', async ($, on) => {
  const { toasts } = engine(on, 9, true)
  const clock = mock.clock(on)
  const { filled, asks } = world(on, ['plan the launch'], async () => ({ isAnswered: false, reason: 'aborted', usage }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(band('terminal'))
  await ui.press({ key: 'generational-prompter' })
  await clock.advance(1)
  await ui.unmount()
  expect(asks.map(a => a.model)).toEqual(['claude-opus-5-5'])
  expect(filled).toEqual([])
  expect(toasts.at(-1)).toContain('Your draft is unchanged')
})

test('/ultra before sending runs only the next message at xhigh, and tells Claude', async ($, on) => {
  const { efforts, contexts } = engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  await ultra($)
  await submit($, 'why is the build slow?')
  expect(contexts[0]).toEqual([noteFor('xhigh')])

  await start($, 't1')
  await step($, 't1', 0, 'medium')
  await step($, 't1', 1, 'medium', 'a1')
  await step($, 't1', 2, 'medium')
  await complete($, 't1')

  await submit($, 'thanks')
  expect(contexts[1]).toEqual([])
  await start($, 't2')
  await step($, 't2', 0, 'medium')

  expect(efforts).toEqual(['xhigh', 'a1:medium', 'xhigh', 'medium'])
})

test('/ultra while Claude works raises the rest of that turn only', async ($, on) => {
  const { efforts } = engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  await start($, 't1')
  await step($, 't1', 0, 'high')
  await ultra($)
  const ui = await $.ui.mount(band('terminal', true))
  // Compact would cut the running turn's own context, so it hides while Claude works.
  expect(await ui.find({ type: 'Button', key: 'compact' })).toBe(undefined)
  await ui.unmount()
  await step($, 't1', 1, 'high')
  await complete($, 't1')

  await start($, 't2')
  await step($, 't2', 0, 'high')

  expect(efforts).toEqual(['high', 'xhigh', 'high'])
})

test('a second /ultra cancels', async ($, on) => {
  const { efforts, contexts } = engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  await ultra($)
  await ultra($)
  await submit($, 'one')
  await start($, 't1')
  await step($, 't1', 0, 'medium')
  await complete($, 't1')

  await ultra($)
  await submit($, 'two')
  await start($, 't2')
  await step($, 't2', 0, 'medium')

  expect(contexts[0]).toEqual([])
  expect(efforts).toEqual(['medium', 'xhigh'])
})

test('Compact shows while idle, runs /compact, and leads from 70% full', async ($, on) => {
  const { runs } = engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount(band(surface))
    const button = await ui.find({ type: 'Button', key: 'compact' })
    expect(button?.text).toBe('Compact')
    expect(button?.props.variant).toBe(undefined)
    await ui.unmount()
  }

  const ui = await $.ui.mount(band('terminal'))
  await ui.press({ key: 'compact' })
  await ui.unmount()
  expect(runs).toEqual(['compact'])
})

test('from 70% full, Compact is the main action', async ($, on) => {
  engine(on, 75)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount(band('desktop'))
  const button = await ui.find({ type: 'Button', key: 'compact' })
  expect(button?.text).toBe('Compact now')
  expect(button?.props.variant).toBe('primary')
  await ui.unmount()
})

test('the boost never lowers a level, and gives 4.6 models high', () => {
  expect(boosted('claude-opus-5-5', 'max')).toBe(null)
  expect(boosted('claude-opus-5-5', 'xhigh')).toBe(null)
  expect(boosted('claude-opus-5-5', 'high')).toBe('xhigh')
  expect(boosted('claude-opus-4-6', 'medium')).toBe('high')
  expect(boosted('claude-haiku-4-5', undefined)).toBe(null)
  expect(boosted('claude-opus-5-5', 8000)).toBe(null)
})

test('the shimmer runs a lighter band through the word', () => {
  expect(letters('ultrathink', null).map(l => l.color)).toEqual([...RAINBOW, ...RAINBOW.slice(0, 3)])
  const lit = letters('ultrathink', 5)
  expect(lit.filter(l => !RAINBOW.includes(l.color)).map(l => l.ch).join('')).toBe('tra')
})

test('the skills lose their frontmatter, and the ask credits pstack and skips links', () => {
  expect(skillBody(REFRAME_MD)).toBe('# Reframe\n\nName the expert terms.')
  expect(skillBody('# No frontmatter')).toBe('# No frontmatter')
  expect(cleanReply('  Just the prompt.  ')).toBe('Just the prompt.')
  expect(cleanReply('Plan...\n```text\nThe prompt.\n```\nNext: rung 1')).toBe('The prompt.')
  const ask = gpAsk('R', 'S', 'my draft')
  expect(ask).toContain('<skill name="reframe" from="pstack by Lauren Tan, MIT">\nR\n</skill>')
  expect(ask).toContain('<skill name="sharpen" from="pstack by Lauren Tan, MIT">\nS\n</skill>')
  expect(ask).toContain('cannot open a link')
  expect(ask).toContain('<draft>\nmy draft\n</draft>')
})

test('the reply gives up its prompt and at most 3 words, whatever the form', () => {
  expect(parseReply(REPLY)).toEqual({
    prompt: EXPERT,
    words: [
      { term: 'rigid-body fracture', meaning: 'breaking a solid into pieces that fly by real physics' },
      { term: 'secondary explosion', meaning: 'a second, later blast set off by the first' },
      { term: 'debris field', meaning: 'where the broken pieces land and stay' },
    ],
  })
  // No closing tag, a fourth word, a line without a bar.
  expect(parseReply('<words>\na | 1\nb | 2\nno bar here\nc | 3\nd | 4\n</words>\n<prompt>\nP')).toEqual({
    prompt: 'P',
    words: [
      { term: 'a', meaning: '1' },
      { term: 'b', meaning: '2' },
      { term: 'c', meaning: '3' },
    ],
  })
  // No tags at all: the whole reply is the prompt.
  expect(parseReply('Just a prompt.')).toEqual({ prompt: 'Just a prompt.', words: [] })
})

test('the lesson row reveals one meaning per hovered chip, with no script', () => {
  const { source, height } = lessonSvg([
    { term: 'alpha', meaning: 'first' },
    { term: 'beta', meaning: 'second' },
  ])
  expect(height).toBe(52)
  expect(source).toContain('.m{visibility:hidden}')
  expect(source).toContain('.c0:hover~.m0{visibility:visible}')
  expect(source).toContain('.c1:hover~.m1{visibility:visible}')
  expect(source).toContain('.c:hover~.h{visibility:hidden}')
  expect(source).not.toContain('<script')
  expect(source).not.toContain('.c2:hover')
  // Versed: thin-line chips, the hovered word in its own hue on a tint, and no dot anywhere.
  expect(source).toContain('.c0:hover rect{fill:#2be5a9;fill-opacity:.12;stroke:#2be5a9;stroke-opacity:.45}')
  expect(source).toContain('.c1:hover .t{fill:#f9901e}')
  expect(source).not.toContain('<circle')
})
