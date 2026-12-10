// The NOVA bot's behaviour. test/nova-bot.test.mjs runs this with `claude plugin test`
// on a copy of plugin/; it lives here because everything under nova-bot/ ships.
import { expect, mock, test } from 'claude-code/testing'

type Engine = Parameters<Parameters<typeof test>[1]>[0]
type On = Parameters<Parameters<typeof test>[1]>[1]
type Clock = ReturnType<typeof mock.clock>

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
function sharedStore(on: On, files: Record<string, unknown>, gate: Gate = {}) {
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

// What Claude Code answers a blit of the bot's test image with: `{}` where the terminal
// session draws images, a refusal naming the alt text where it draws none.
const DRAWS = () => ({})
const ALT = () => ({ deny: 'the Image draws its alt here' })

// Starts a session and lets the bot ask whether images are drawn (it asks on its first
// drawing, and Claude Code answers `terminal()` each time).
async function start($: Engine, on: On, clock: Clock, terminal: () => { deny?: string } = DRAWS) {
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.blit', () => ({ value: terminal() }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await isShown($)
  await clock.advance(600)
}

// The robot is an image with a quip beside it; hidden, or where no images are drawn,
// the band holds neither.
async function isShown($: Engine): Promise<boolean> {
  const ui = await $.ui.mount(BAND)
  const robot = await ui.find({ type: 'Image', key: 'bot-hd' })
  const quip = await ui.find({ type: 'Text', text: /\S/ })
  await ui.unmount()
  expect(robot === undefined).toBe(quip === undefined)
  return robot !== undefined
}

test('a bot hidden in another open session disappears here too', async ($, on) => {
  const clock = mock.clock(on)
  const files: Record<string, unknown> = {}
  sharedStore(on, files)
  await start($, on, clock)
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
  await start($, on, clock)

  // Hidden elsewhere a moment ago; this session has not looked yet.
  files['nova-bot.isHidden'] = true
  await $.command.run({ command: 'nova-bot', args: '' })

  expect(files['nova-bot.isHidden']).toBe(false)
  await clock.advance(0)
  expect(await isShown($)).toBe(true)
})

test('/nova-bot off twice keeps the bot hidden, in this and later sessions', async ($, on) => {
  const clock = mock.clock(on)
  const files: Record<string, unknown> = {}
  sharedStore(on, files)
  await start($, on, clock)

  await $.command.run({ command: 'nova-bot', args: 'off' })
  await $.command.run({ command: 'nova-bot', args: 'off' })

  expect(files['nova-bot.isHidden']).toBe(true)
  expect(await isShown($)).toBe(false)
})

test('a later session starts with the stored choice', async ($, on) => {
  const clock = mock.clock(on)
  sharedStore(on, { 'nova-bot.isHidden': true })
  await start($, on, clock)

  expect(await isShown($)).toBe(false)
})

test('a sync that read the store before /nova-bot off does not bring the bot back', async ($, on) => {
  const clock = mock.clock(on)
  const files: Record<string, unknown> = { 'nova-bot.isHidden': false }
  const gate: Gate = {}
  sharedStore(on, files, gate)
  await start($, on, clock)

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

test('the robot shows only once Claude Code has taken the test image', async ($, on) => {
  const clock = mock.clock(on)
  sharedStore(on, {})
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.blit', () => ({ value: {} }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  // Not asked yet: an invisible test image, no robot.
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Image', key: 'probe' })).toBeDefined()
  await ui.unmount()
  expect(await isShown($)).toBe(false)

  await clock.advance(600)
  expect(await isShown($)).toBe(true)
})

test('a session where Claude Code answers late still gets the robot', async ($, on) => {
  const clock = mock.clock(on)
  sharedStore(on, {})
  let refusals = 2
  await start($, on, clock, () => (refusals-- > 0 ? ALT() : DRAWS()))
  expect(await isShown($)).toBe(false)

  await clock.advance(8000)
  expect(await isShown($)).toBe(true)
})

test('where Claude Code draws no images there is no robot, and /nova-bot on says why', async ($, on) => {
  const clock = mock.clock(on)
  const files: Record<string, unknown> = {}
  sharedStore(on, files)
  await start($, on, clock, ALT)
  await clock.advance(8000)

  expect(await isShown($)).toBe(false)
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Image' })).toBeUndefined()
  await ui.unmount()

  const reply = await $.command.run({ command: 'nova-bot', args: 'on' })
  expect(reply.text).toMatch(/draws no images/)
  // The choice itself is kept for sessions that do draw images.
  expect(files['nova-bot.isHidden']).toBe(false)
  expect(await isShown($)).toBe(false)
})

test('the style arguments are gone', async ($, on) => {
  const clock = mock.clock(on)
  const files: Record<string, unknown> = {}
  sharedStore(on, files)
  await start($, on, clock)

  const reply = await $.command.run({ command: 'nova-bot', args: 'blocks' })
  expect(reply.text).toMatch(/Usage: \/nova-bot \[on \| off\]/)
  expect(await isShown($)).toBe(true)
})

test('a session started again asks anew whether images are drawn', async ($, on) => {
  const clock = mock.clock(on)
  sharedStore(on, {})
  let terminal = DRAWS
  await start($, on, clock, () => terminal())
  expect(await isShown($)).toBe(true)

  // Resumed in a terminal session that draws none: the earlier answer must not stand.
  terminal = ALT
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await isShown($)).toBe(false)
  await isShown($)
  await clock.advance(8000)
  expect(await isShown($)).toBe(false)
})
