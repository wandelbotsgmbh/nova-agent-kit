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

// One store file shared by every session, as the engine keeps a plugin's own.
function sharedStore(on: Parameters<Parameters<typeof test>[1]>[1], files: Record<string, unknown>) {
  on('store.get', (_, e) => ({ value: files[e.key] }))
  on('store.set', (_, e) => {
    files[e.key] = JSON.parse(JSON.stringify(e.value))
    return { value: undefined }
  })
}

async function start($: Parameters<Parameters<typeof test>[1]>[0], on: Parameters<Parameters<typeof test>[1]>[1]) {
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  // The image probe: a terminal that draws images.
  on('ui.blit', () => ({ value: {} }))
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
