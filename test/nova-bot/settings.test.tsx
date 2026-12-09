// The NOVA bot's /nova-bot choice. test/nova-bot.test.mjs runs this with `claude plugin test`
// on a copy of plugin/; it lives here because everything under nova-bot/ ships.
import { expect, mock, test } from 'claude-code/testing'

const BAND = {
  plugin: 'nova',
  component: 'AbovePrompt',
  surface: 'terminal',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 6,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 6 },
  },
} as const

// One store file shared by every session, as the engine keeps a plugin's own. While
// `gate.held` is set, a read takes its value at once and answers only on `gate.release()`.
type Gate = { held?: Promise<void>; release?: () => void }
function sharedStore(on: Parameters<Parameters<typeof test>[1]>[1], files: Record<string, unknown>, gate: Gate = {}) {
  on('store.get', async (_, e) => {
    const value = files[e.key]
    if (gate.held) await gate.held
    return { value }
  })
  on('store.set', (_, e) => {
    files[e.key] = JSON.parse(JSON.stringify(e.value))
    return { value: undefined }
  })
}

// `answer` is the terminal's answer to each blit of the robot's image: `{}` draws it,
// `{ deny }` naming the alt is a terminal that draws no images (yet).
async function start(
  $: Parameters<Parameters<typeof test>[1]>[0],
  on: Parameters<Parameters<typeof test>[1]>[1],
  answer: () => { deny?: string } = () => ({}),
  env: Record<string, string> = { TERM_PROGRAM: 'Orca' },
) {
  mock.env(on, env)
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.blit', () => ({ value: answer() }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
}

// The bot draws its quip beside the robot; hidden, the band holds none of it.
async function isShown($: Parameters<Parameters<typeof test>[1]>[0]): Promise<boolean> {
  const ui = await $.ui.mount(BAND)
  const shown = (await ui.find({ type: 'Text', text: /\S/ })) !== undefined
  await ui.unmount()
  return shown
}

test('a bot hidden in another open session disappears here too', async ($, on) => {
  const clock = mock.clock(on)
  const files: Record<string, unknown> = {}
  sharedStore(on, files)
  await start($, on)
  expect(await isShown($)).toBe(true)

  // Another session runs /nova-bot off: it writes the shared store, nothing else.
  files['nova-bot.isHidden'] = true
  await clock.advance(3000)

  expect(await isShown($)).toBe(false)
})

test('a bare /nova-bot toggles what is stored, not what this session last saw', async ($, on) => {
  const clock = mock.clock(on)
  const files: Record<string, unknown> = {}
  sharedStore(on, files)
  await start($, on)

  // Hidden elsewhere a moment ago; this session has not looked yet.
  files['nova-bot.isHidden'] = true
  await $.command.run({ command: 'nova-bot', args: '' })

  expect(files['nova-bot.isHidden']).toBe(false)
  await clock.advance(0)
  expect(await isShown($)).toBe(true)
})

test('/nova-bot off twice keeps the bot hidden, in this and later sessions', async ($, on) => {
  mock.clock(on)
  const files: Record<string, unknown> = {}
  sharedStore(on, files)
  await start($, on)

  await $.command.run({ command: 'nova-bot', args: 'off' })
  await $.command.run({ command: 'nova-bot', args: 'off' })

  expect(files['nova-bot.isHidden']).toBe(true)
  expect(await isShown($)).toBe(false)
})

test('a later session starts with the stored choice', async ($, on) => {
  mock.clock(on)
  sharedStore(on, { 'nova-bot.isHidden': true })
  await start($, on)

  expect(await isShown($)).toBe(false)
})

test('a sync that read the store before /nova-bot off does not bring the bot back', async ($, on) => {
  const clock = mock.clock(on)
  const files: Record<string, unknown> = { 'nova-bot.isHidden': false }
  const gate: Gate = {}
  sharedStore(on, files, gate)
  await start($, on)

  // The periodic sync reads "shown" and is held there...
  gate.held = new Promise(resolve => (gate.release = resolve))
  await clock.advance(2000)
  // ...while the person hides the bot; then the sync's read answers.
  await $.command.run({ command: 'nova-bot', args: 'off' })
  gate.held = undefined
  gate.release?.()
  await clock.advance(0)

  expect(files['nova-bot.isHidden']).toBe(true)
  expect(await isShown($)).toBe(false)
})

test('a style chosen in another open session applies here too', async ($, on) => {
  const clock = mock.clock(on)
  const files: Record<string, unknown> = { 'nova-bot.style': 'hd' }
  sharedStore(on, files)
  await start($, on)
  expect(await drawing($)).toBe('hd')

  files['nova-bot.style'] = 'blocks'
  await clock.advance(3000)

  expect(await drawing($)).toBe('blocks')
})

async function drawing($: Parameters<Parameters<typeof test>[1]>[0]): Promise<'hd' | 'blocks'> {
  const ui = await $.ui.mount(BAND)
  const image = await ui.find({ type: 'Image', key: 'bot-hd' })
  await ui.unmount()
  return image === undefined ? 'blocks' : 'hd'
}

const ALT = { deny: 'the Image draws its alt here' }

test('a session whose terminal answers the image query late switches to the image by itself', async ($, on) => {
  const clock = mock.clock(on)
  sharedStore(on, {})
  let canDraw = false
  await start($, on, () => (canDraw ? {} : ALT))
  // Drawing the image starts the probe; three refusals fall back to blocks.
  expect(await drawing($)).toBe('hd')
  await clock.advance(8000)
  expect(await drawing($)).toBe('blocks')

  // The tab comes to the front and the terminal answers: no prompt needed.
  canDraw = true
  await clock.advance(5000)
  expect(await drawing($)).toBe('hd')
})

test('a terminal that never draws images stays on blocks', async ($, on) => {
  const clock = mock.clock(on)
  sharedStore(on, {})
  await start($, on, () => ALT)
  expect(await drawing($)).toBe('hd')
  await clock.advance(8000)
  expect(await drawing($)).toBe('blocks')

  await clock.advance(30_000)
  expect(await drawing($)).toBe('blocks')
})

test('a terminal known to draw no images gets blocks at once and is not asked', async ($, on) => {
  const clock = mock.clock(on)
  sharedStore(on, {})
  let asked = 0
  await start($, on, () => (asked++, {}), { TERM_PROGRAM: 'Apple_Terminal' })

  expect(await drawing($)).toBe('blocks')
  await clock.advance(30_000)
  expect(await drawing($)).toBe('blocks')
  expect(asked).toBe(0)
})
