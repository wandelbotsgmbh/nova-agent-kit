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
) {
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.blit', () => ({ value: answer() }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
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
  const image = await ui.find({ type: 'Image' })
  await ui.unmount()
  return image === undefined ? 'blocks' : 'hd'
}

async function turn($: Parameters<Parameters<typeof test>[1]>[0], turnId: string) {
  await $.turn.start({ text: 'hi', turnId })
}

test('a session whose terminal answered the image probe late gets the image at its first prompt', async ($, on) => {
  const clock = mock.clock(on)
  sharedStore(on, {})
  let canDraw = false
  await start($, on, () => (canDraw ? {} : { deny: 'the Image draws its alt here' }))
  expect(await drawing($)).toBe('hd')
  await clock.advance(8000)
  expect(await drawing($)).toBe('blocks')

  // The tab comes to the front; the terminal draws images now.
  canDraw = true
  await turn($, 't1')
  expect(await drawing($)).toBe('hd')
  await clock.advance(1000)
  expect(await drawing($)).toBe('hd')
})

test('a terminal without images goes back to blocks after the one check at the first prompt', async ($, on) => {
  const clock = mock.clock(on)
  sharedStore(on, {})
  await start($, on, () => ({ deny: 'the Image draws its alt here' }))
  // Drawing the image starts the probe.
  expect(await drawing($)).toBe('hd')
  await clock.advance(8000)
  expect(await drawing($)).toBe('blocks')

  await turn($, 't1')
  expect(await drawing($)).toBe('hd')
  await clock.advance(1000)
  expect(await drawing($)).toBe('blocks')

  // Only once: later prompts leave it on blocks.
  await turn($, 't2')
  expect(await drawing($)).toBe('blocks')
})
