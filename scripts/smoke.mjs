// End-to-end smoke test: `pnpm build` first, then `pnpm smoke`. Serves dist/, boots THE HUSH in
// headless Chromium, and checks the sonar economy, checkpoints, the soft fall reset, results,
// settings/privacy and the phone layout. SwiftShader is slow: every assertion waits on state.
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const port = 4300 + Math.floor(Math.random() * 500)
const url = `http://127.0.0.1:${port}/`
const out = process.env.SHOTS_DIR ?? 'shots'
mkdirSync(out, { recursive: true })

const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' })
let browser
const guard = setTimeout(() => fail('timed out'), 240_000)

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
  for (let i = 0; i < 100; i += 1) {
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
    y: game.playerPosition.y,
    z: game.playerPosition.z,
    maxPlatform: game.maxPlatform,
    checkpoint: game.checkpointIndex,
    charges: game.charges.charges,
    pings: game.pings,
    falls: game.falls,
    pulses: game.pulse.activeSlots(game.pulse.uniforms.uTime.value).length,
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
    const faces = [...document.fonts].map(face => face.family.replaceAll('"', '').replaceAll("'", ''))
    if (!faces.includes('Instrument Serif')) throw new Error('Instrument Serif did not load')
    if (!faces.includes('IBM Plex Mono')) throw new Error('IBM Plex Mono did not load')
    const title = document.querySelector('[data-screen="title"]')?.textContent ?? ''
    if (!title.includes('No microphone')) throw new Error('privacy statement missing')
    if (!title.includes('a sonar platformer')) throw new Error('sonar framing missing')
  })
  await page.screenshot({ path: `${out}/01-title.png` })
  if (external.length) throw new Error(`external request before play: ${external.join(', ')}`)

  await page.click('section[data-screen="title"] [data-action="start"]')
  await page.waitForSelector('[data-screen="hud"].is-active')
  await page.waitForFunction(() => window.__game.game.mode === 'playing', null, { timeout: 10_000 })
  const start = await state(page)
  if (start.charges !== 3 || start.maxPlatform !== 0) throw new Error(`bad start state ${JSON.stringify(start)}`)
  await page.screenshot({ path: `${out}/02-hud.png` })

  await page.keyboard.down('Space')
  await page.waitForFunction(() => window.__game.game.jumps >= 1, null, { timeout: 5_000 })
  const jumped = await state(page)
  if (jumped.pings !== 0 || jumped.charges !== 3) throw new Error(`space sent a pulse: ${jumped.pings}`)
  if (jumped.jumps < 1) throw new Error('space did not leap: ' + JSON.stringify(jumped))
  await page.keyboard.up('Space')
  await page.waitForTimeout(900)

  await page.keyboard.press('KeyE')
  await page.waitForFunction(() => window.__game.game.pings >= 1, null, { timeout: 10_000 })
  const pinged = await state(page)
  if (pinged.charges > 2) throw new Error(`E did not spend a pulse: ${pinged.charges}`)
  if (pinged.pulses < 1) throw new Error('no active sonar wavefront')
  await page.screenshot({ path: `${out}/03-pulse.png` })

  await page.waitForTimeout(300)
  await page.keyboard.press('KeyE')
  await page.waitForFunction(() => window.__game.game.pings >= 2, null, { timeout: 10_000 })
  const scanned = await state(page)
  if (scanned.pings < 2 || scanned.charges > 2) throw new Error(`second E did not spend a pulse: ${scanned.charges}`)
  console.log(`smoke: sonar spent ${scanned.pings} pings, ${scanned.charges} left`)

  await page.evaluate(() => window.__game.game.debugTeleport(6))
  await page.waitForFunction(() => window.__game.game.checkpointIndex >= 1, null, { timeout: 10_000 })
  const checkpoint = await state(page)
  if (checkpoint.charges !== 3) throw new Error('checkpoint did not refill pulses')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/04-checkpoint.png` })
  console.log('smoke: checkpoint jellyfish refilled the lungs')

  await page.evaluate(() => window.__game.game.debugFall())
  await page.waitForFunction(() => window.__game.game.mode === 'hush', null, { timeout: 5000 })
  const hushLine = await page.locator('[data-hush-text]').textContent()
  if (hushLine !== 'you slipped. the dark returns you.') throw new Error(`wrong Hush line: ${hushLine}`)
  await page.waitForTimeout(250)
  await page.screenshot({ path: `${out}/05-hush.png` })
  await page.waitForFunction(() => window.__game.game.mode === 'playing', null, { timeout: 15_000 })
  const respawn = await state(page)
  if (respawn.falls !== 1) throw new Error('fall was not counted')
  if (respawn.checkpoint < 1) throw new Error('respawn lost the checkpoint')
  console.log('smoke: the dark returned the diver to the last checkpoint')

  await page.evaluate(() => window.__game.game.debugTeleport(window.__game.game.level.goalId))
  await page.waitForSelector('[data-screen="results"].is-active', { timeout: 10_000 })
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${out}/06-results.png` })
  const result = await page.evaluate(() => ({
    history: JSON.parse(localStorage.getItem('thehush.save.v3') ?? '{}').history?.length ?? 0,
    best: JSON.parse(localStorage.getItem('thehush.save.v3') ?? '{}').bestTimeMs,
    platforms: document.querySelector('[data-metric="platforms"]')?.textContent,
    disclaimer: document.querySelector('[data-screen="results"] .privacy-line')?.textContent,
  }))
  if (result.history < 1) throw new Error('run was not saved')
  if (!(result.best > 0)) throw new Error('best time was not recorded')
  if (!result.platforms?.includes('/ 30')) throw new Error(`platform total missing: ${result.platforms}`)
  if (!result.disclaimer?.includes('No microphone')) throw new Error('results privacy line missing')
  console.log(`smoke: results saved, best ${result.best} ms`)

  await page.click('section[data-screen="results"] [data-action="sources"]')
  await page.waitForSelector('[data-screen="sources"].is-active')
  const sources = await page.locator('section[data-screen="sources"]').textContent()
  if (!sources?.includes('No microphone.') || !sources?.includes('Not a medical device.')) throw new Error('sources copy missing')
  await page.screenshot({ path: `${out}/07-sources.png` })
  await page.click('section[data-screen="sources"] [data-action="back"]')
  await page.waitForSelector('[data-screen="results"].is-active')

  await page.click('section[data-screen="results"] [data-action="restart"]')
  await page.waitForSelector('[data-screen="hud"].is-active')
  await page.keyboard.press('KeyP')
  await page.waitForSelector('[data-screen="paused"].is-active')
  if ((await state(page)).mode !== 'paused') throw new Error('P did not pause')
  await page.click('section[data-screen="paused"] [data-action="settings"]')
  await page.waitForSelector('[data-screen="settings"].is-active')
  await page.screenshot({ path: `${out}/08-settings.png` })
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-screen="paused"].is-active')
  if ((await state(page)).mode !== 'paused') throw new Error('Escape from settings resumed the dive')
  await page.click('section[data-screen="paused"] [data-action="resume"]')
  await page.waitForSelector('[data-screen="hud"].is-active')
  console.log('smoke: pause, settings and resume work')

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const phonePage = await phone.newPage()
  phonePage.on('pageerror', e => errors.push(String(e)))
  await phonePage.goto(url, { waitUntil: 'networkidle' })
  await phonePage.waitForSelector('[data-screen="title"].is-active')
  await phonePage.waitForTimeout(700)
  await phonePage.screenshot({ path: `${out}/09-phone-title.png` })
  await phonePage.tap('section[data-screen="title"] [data-action="start"]')
  await phonePage.waitForSelector('[data-screen="hud"].is-active')
  await phonePage.waitForTimeout(500)
  await phonePage.screenshot({ path: `${out}/10-phone-hud.png` })
  await phone.close()

  if (errors.length) throw new Error(`console errors:\n  ${errors.join('\n  ')}`)
  if (external.length) throw new Error(`external requests: ${external.join(', ')}`)
  await browser.close()
  cleanup()
  console.log(`smoke: OK — screenshots in ${out}/`)
} catch (error) {
  await fail(error?.message ?? String(error))
}
