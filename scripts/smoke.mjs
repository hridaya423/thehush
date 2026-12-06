// End-to-end smoke test: `pnpm build` first, then `pnpm smoke`. Serves dist/, boots THE HUSH in
// headless Chromium, plays the keyboard fallback from title to results, and fails on console errors.
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const port = 4300 + Math.floor(Math.random() * 500)
const url = `http://127.0.0.1:${port}/`
const out = process.env.SHOTS_DIR ?? 'shots'
mkdirSync(out, { recursive: true })

const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' })
let browser
const guard = setTimeout(() => fail('timed out'), 180_000)

function cleanup() {
  clearTimeout(guard)
  try { server.kill('SIGTERM') } catch {}
}
async function fail(message) {
  console.error(`smoke: FAIL — ${message}`)
  await browser?.close().catch(() => {})
  cleanup()
  process.exit(1)
}
async function waitForServer() {
  for (let i = 0; i < 80; i += 1) {
    try { if ((await fetch(url)).ok) return } catch {}
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  throw new Error('preview server did not start')
}
const state = page => page.evaluate(() => {
  const { game } = window.__game
  return {
    mode: game.mode,
    screen: window.__game.ui.screen,
    s: game.s,
    voicedTime: game.stats.voicedTime,
    jelly: game.stats.jellyfish,
    gates: game.stats.gates,
    phrases: game.voice.phraseCount,
    kelp: game.world.kelpOpen,
  }
})

try {
  await waitForServer()
  browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] })
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'en-US' })
  const errors = []
  const external = []
  const page = await context.newPage()
  page.on('console', m => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', e => errors.push(String(e)))
  page.on('response', r => r.status() >= 400 && errors.push(`HTTP ${r.status()} ${r.url()}`))
  page.on('request', r => {
    const href = r.url()
    if (!href.startsWith(url) && !href.startsWith('data:') && !href.startsWith('blob:')) external.push(href)
  })
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-screen="title"].is-active', { timeout: 30_000 })
  await page.evaluate(async () => {
    await document.fonts.ready
    if (![...document.fonts].some(face => face.family.replaceAll('"', '').replaceAll("'", '') === 'ManusCC0' && face.status === 'loaded')) throw new Error('ManusCC0 did not load')
    const privacy = document.querySelector('.privacy')?.textContent ?? ''
    if (!privacy.includes('This game listens to your voice to play. Sound is processed on this device and never leaves it.')) throw new Error('privacy statement missing')
  })
  await page.screenshot({ path: `${out}/01-title.png` })
  if (external.length) throw new Error(`external request before play: ${external.join(', ')}`)

  await page.click('[data-action="dive-keyboard"]')
  await page.waitForSelector('[data-screen="hud"].is-active')
  await page.waitForTimeout(900)
  await page.keyboard.down('Space')
  // SwiftShader can render this scene at only a few frames per second; wait on game state rather
  // than a fixed hold so the smoke test measures the mechanic, not the headless GPU.
  await page.waitForFunction(() => window.__game.game.stats.voicedTime >= 0.4, null, { timeout: 20_000 })
  await page.keyboard.down('ArrowUp')
  await page.waitForTimeout(500)
  await page.keyboard.up('ArrowUp')
  await page.keyboard.up('Space')
  await page.waitForTimeout(300)
  const played = await state(page)
  await page.screenshot({ path: `${out}/02-playing.png` })
  if (played.mode !== 'playing') throw new Error(`expected playing, got ${played.mode}`)
  if (played.voicedTime < 0.3) throw new Error(`voice time did not accumulate (${played.voicedTime})`)
  if (played.s < 2) throw new Error(`dive did not move (${played.s})`)
  if (played.jelly < 1) throw new Error('no jellyfish woke')
  console.log(`smoke: moved ${played.s.toFixed(1)} m, voiced ${played.voicedTime.toFixed(1)} s, ${played.jelly} jellyfish`)

  await page.keyboard.press('KeyP')
  await page.waitForSelector('[data-screen="paused"].is-active')
  if ((await state(page)).mode !== 'paused') throw new Error('P did not pause')
  await page.click('.screen-pause [data-action="settings"]')
  await page.waitForSelector('[data-screen="settings"].is-active')
  await page.screenshot({ path: `${out}/03-settings.png` })
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-screen="paused"].is-active')
  if ((await state(page)).mode !== 'paused') throw new Error('Escape from settings resumed the dive')
  await page.click('.screen-pause [data-action="resume"]')
  await page.waitForSelector('[data-screen="hud"].is-active')
  await page.waitForTimeout(200)

  // The Hush: full black, exact line, then a checkpoint restart.
  await page.evaluate(() => window.__game.game.debugHush())
  await page.waitForSelector('[data-hush-text].is-active', { timeout: 20_000 })
  const hushLine = await page.locator('[data-hush-text]').textContent()
  if (hushLine !== 'you drifted. your last light is still here.') throw new Error(`wrong Hush line: ${hushLine}`)
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${out}/04-hush.png` })
  await page.waitForFunction(() => window.__game.game.mode === 'playing', null, { timeout: 25_000 })
  console.log('smoke: Hush closed and restarted at the checkpoint')

  // Kelp: four separate strong bursts inside five seconds, after the pod call releases the mic.
  await page.evaluate(() => window.__game.game.debugPlace(window.__game.game.world.layout.kelpS - 20))
  // debugPlace can cross several checkpoints, whose pod calls arrive over the next few seconds and
  // deliberately mute the microphone. Wait until that whole sequence has played out.
  const placedAt = await page.evaluate(() => window.__game.game.time)
  await page.waitForFunction(since => {
    const game = window.__game.game
    return game.time > since + 5.5 && !game.podActive
  }, placedAt, { timeout: 40_000 })
  for (let i = 1; i <= 4; i += 1) {
    await page.waitForFunction(() => !window.__game.game.podActive && !window.__game.game.prevStrong, null, { timeout: 10_000 })
    await page.keyboard.down('Space')
    await page.waitForFunction(target => {
      const game = window.__game.game
      return game.kelpWindow.count(game.time) >= target
    }, i, { timeout: 10_000 })
    await page.keyboard.up('Space')
    if (i < 4) {
      await page.waitForFunction(() => !window.__game.game.prevStrong, null, { timeout: 5000 })
    } else {
      await page.waitForFunction(() => window.__game.game.kelpDone, null, { timeout: 5000 })
    }
  }
  await page.waitForFunction(() => window.__game.game.world.kelpOpen, null, { timeout: 20_000 })
  const kelp = await state(page)
  await page.screenshot({ path: `${out}/05-kelp.png` })
  if (!kelp.kelp) throw new Error('four strong bursts did not part the kelp')
  console.log('smoke: kelp wall opened')

  // Finale and results through the real game methods.
  await page.evaluate(() => window.__game.game.debugFinish())
  await page.waitForSelector('[data-screen="results"].is-active', { timeout: 10_000 })
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${out}/06-results.png` })
  const result = await page.evaluate(() => ({
    bars: document.querySelectorAll('.bars i').length,
    disclaimer: document.querySelector('.disclaimer')?.textContent,
    longest: document.querySelector('[data-metric="longest"]')?.textContent,
    jelly: document.querySelector('[data-metric="jelly"]')?.textContent,
    history: JSON.parse(localStorage.getItem('thehush.save.v2') ?? '{}').history?.length ?? 0,
  }))
  if (result.bars !== 35) throw new Error(`expected 35 history bars, got ${result.bars}`)
  if (!result.disclaimer?.includes('Not a medical device')) throw new Error('medical disclaimer missing')
  if (!result.jelly?.includes('/ 30')) throw new Error(`jellyfish total missing: ${result.jelly}`)
  if (result.history < 1) throw new Error('session was not saved')
  console.log(`smoke: results ${result.longest?.trim()} longest, ${result.history} saved session(s)`)

  await page.click('.screen-results [data-action="sources"]')
  await page.waitForSelector('[data-screen="sources"].is-active')
  await page.screenshot({ path: `${out}/07-sources.png` })
  await page.click('.screen-sources [data-action="back"]')
  await page.waitForSelector('[data-screen="results"].is-active')

  const phone = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  const phonePage = await phone.newPage()
  phonePage.on('pageerror', e => errors.push(String(e)))
  await phonePage.goto(url, { waitUntil: 'networkidle' })
  await phonePage.waitForSelector('[data-screen="title"].is-active')
  await phonePage.waitForTimeout(800)
  await phonePage.screenshot({ path: `${out}/08-phone-title.png` })
  await phonePage.tap('[data-action="dive-keyboard"]')
  await phonePage.waitForSelector('[data-screen="hud"].is-active')
  await phonePage.waitForTimeout(800)
  await phonePage.screenshot({ path: `${out}/09-phone-hud.png` })
  await phone.close()

  if (errors.length) throw new Error(`console errors:\n  ${errors.join('\n  ')}`)
  if (external.length) throw new Error(`external requests: ${external.join(', ')}`)
  await browser.close()
  cleanup()
  console.log(`smoke: OK — screenshots in ${out}/`)
} catch (error) {
  await fail(error?.message ?? String(error))
}
