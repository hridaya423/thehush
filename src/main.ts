import './styles/main.css'
import { AudioEngine } from './engine/audio'
import { Input } from './engine/input'
import { GameLoop } from './engine/loop'
import { Renderer, suggestQuality } from './engine/renderer'
import { SAVE_KEY, SaveStore, type SaveData } from './engine/save'
import { Game } from './game/game'
import { Ui, type UiActions } from './ui/ui'

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game')!
  const save = new SaveStore()
  if (safeGet(SAVE_KEY) === null) save.update({ quality: suggestQuality() })

  const input = new Input(canvas)
  const audio = new AudioEngine()
  const renderer = new Renderer(canvas, save.data.quality)
  let game: Game
  let ui: Ui
  let loop: GameLoop

  const applySettings = (data: SaveData) => {
    audio.setVolumes(data.bedVolume, data.sfxVolume, data.muted)
    input.sensitivity = data.sensitivity
    input.invertY = data.invertY
    if (game) game.reducedMotion = data.reducedMotion
    document.documentElement.classList.toggle('reduce-motion', data.reducedMotion)
  }

  const setPaused = (paused: boolean) => {
    if (!game || !loop) return
    if (paused) {
      if (game.mode !== 'playing') return
      game.pause()
      loop.paused = true
    } else {
      if (game.mode !== 'paused') return
      game.resume()
      loop.paused = false
      loop.resetAccumulator()
    }
  }

  const startRun = () => {
    if (!game) return
    // The start button keeps focus after a click; blur it so the first Space press leaps
    // instead of activating a hidden button and restarting the run.
    ;(document.activeElement as HTMLElement | null)?.blur()
    audio.unlock()
    input.lockPointer()
    game.showTutorial = !save.data.hasPlayed
    game.startRun()
    loop.paused = false
    loop.resetAccumulator()
  }

  const actions: UiActions = {
    start: startRun,
    resume: () => setPaused(false),
    restart: startRun,
    title: () => {
      input.unlockPointer()
      game.toTitle()
      ui.showTitle()
      if (loop) { loop.paused = false; loop.resetAccumulator() }
    },
    pause: () => setPaused(true),
    settings: patch => {
      save.update(patch)
      applySettings(save.data)
      if (patch.quality) renderer.setQuality(patch.quality)
    },
  }

  ui = new Ui(actions, save.data)
  game = new Game(renderer, input, audio, {
    hud: state => ui.setHud(state),
    hush: value => ui.setHush(value),
    hushText: text => ui.setHushText(text),
    toast: text => ui.setToast(text),
    results: result => {
      const history = save.addRun(result)
      result.bestTimeMs = save.data.bestTimeMs
      ui.showResults(result, history)
    },
    mode: mode => {
      if (mode === 'playing' || mode === 'hush') ui.showHud()
      else if (mode === 'paused') ui.showPause()
      else if (mode === 'attract') ui.showTitle()
    },
  })
  game.reducedMotion = save.data.reducedMotion
  applySettings(save.data)

  // Touch layer: a floating stick, separate leap and pulse buttons, drag-to-look on the water.
  const stick = document.querySelector<HTMLElement>('[data-stick]')
  const knob = document.querySelector<HTMLElement>('[data-stick-knob]')
  const leap = document.querySelector<HTMLElement>('[data-touch-leap]')
  const scan = document.querySelector<HTMLElement>('[data-touch-scan]')
  if (stick && knob && leap && scan) {
    let stickId: number | null = null
    const setStick = (event: PointerEvent) => {
      const rect = stick.getBoundingClientRect()
      const cx = rect.left + rect.width / 2
      const cy = rect.top + rect.height / 2
      const radius = rect.width * 0.36
      let dx = event.clientX - cx
      let dy = event.clientY - cy
      const length = Math.hypot(dx, dy)
      if (length > radius) {
        dx = (dx / length) * radius
        dy = (dy / length) * radius
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`
      const nx = dx / radius
      const ny = -dy / radius
      const magnitude = Math.hypot(nx, ny)
      const dead = 0.16
      if (magnitude < dead) input.setTouchMove(0, 0)
      else {
        const scale = Math.min(1, (magnitude - dead) / (1 - dead)) / magnitude
        input.setTouchMove(nx * scale, ny * scale)
      }
    }
    stick.addEventListener('pointerdown', event => {
      event.preventDefault()
      stickId = event.pointerId
      stick.setPointerCapture(event.pointerId)
      setStick(event)
    })
    stick.addEventListener('pointermove', event => {
      if (event.pointerId === stickId) setStick(event)
    })
    const releaseStick = (event: PointerEvent) => {
      if (event.pointerId !== stickId) return
      stickId = null
      knob.style.transform = ''
      input.setTouchMove(0, 0)
    }
    stick.addEventListener('pointerup', releaseStick)
    stick.addEventListener('pointercancel', releaseStick)
    // A quick tap must still clear a shelf: hold the jump flag for a beat before cutting it.
    let leapDown = false
    let leapSince = 0
    let leapTimer = 0
    leap.addEventListener('pointerdown', event => {
      event.preventDefault()
      leap.setPointerCapture(event.pointerId)
      leap.classList.add('is-down')
      leapDown = true
      leapSince = performance.now()
      window.clearTimeout(leapTimer)
      input.setTouchButton('jump', true)
    })
    const releaseLeap = () => {
      leapDown = false
      leap.classList.remove('is-down')
      const remaining = Math.max(0, 240 - (performance.now() - leapSince))
      window.clearTimeout(leapTimer)
      leapTimer = window.setTimeout(() => {
        if (!leapDown) input.setTouchButton('jump', false)
      }, remaining)
    }
    leap.addEventListener('pointerup', releaseLeap)
    leap.addEventListener('pointercancel', releaseLeap)
    scan.addEventListener('pointerdown', event => {
      event.preventDefault()
      scan.setPointerCapture(event.pointerId)
      scan.classList.add('is-down')
      input.setTouchButton('scan', true)
    })
    const releaseScan = () => {
      scan.classList.remove('is-down')
      input.setTouchButton('scan', false)
    }
    scan.addEventListener('pointerup', releaseScan)
    scan.addEventListener('pointercancel', releaseScan)
    let lookId: number | null = null
    let lookX = 0
    let lookY = 0
    canvas.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'touch' || lookId !== null) return
      lookId = event.pointerId
      lookX = event.clientX
      lookY = event.clientY
      canvas.setPointerCapture(event.pointerId)
    })
    canvas.addEventListener('pointermove', event => {
      if (event.pointerId !== lookId) return
      input.addTouchLook(event.clientX - lookX, event.clientY - lookY)
      lookX = event.clientX
      lookY = event.clientY
    })
    const endLook = (event: PointerEvent) => {
      if (event.pointerId === lookId) lookId = null
    }
    canvas.addEventListener('pointerup', endLook)
    canvas.addEventListener('pointercancel', endLook)
  }

  loop = new GameLoop({
    beforeFrame: frameSeconds => input.update(frameSeconds),
    step: dt => { game.step(dt); input.endStep() },
    render: (alpha, frameSeconds) => {
      if (input.consume('pause')) {
        const modal = ui.screen === 'settings' || ui.screen === 'sources'
        if (!modal) {
          if (game.mode === 'playing') setPaused(true)
          else if (game.mode === 'paused') setPaused(false)
          else if (game.mode === 'results') {
            input.unlockPointer()
            game.toTitle()
            ui.showTitle()
          }
        }
      }
      game.render(alpha, frameSeconds)
      input.endFrame()
    },
  })

  if (import.meta.env.DEV) {
    const [{ registerGameTuning }, { tuning }] = await Promise.all([
      import('../scripts/manus-tuning/adapter.js'),
      import('./game/tuning'),
    ])
    await registerGameTuning(tuning)
  }

  ui.show('boot')
  await document.fonts.ready
  loop.start()
  window.setTimeout(() => {
    if (game.mode === 'attract') ui.showTitle()
  }, 500)

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.mode === 'playing') setPaused(true)
  })
  document.addEventListener('pointerdown', () => audio.unlock(), { once: true })
  document.addEventListener('keydown', () => audio.unlock(), { once: true })
  document.title = 'THE HUSH'

  // Read-only test hook used by the smoke test.
  ;(window as unknown as { __game: unknown }).__game = { game, ui, save, audio, renderer, input, setPaused }
}

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

boot().catch(error => {
  console.error(error)
  const el = document.getElementById('ui')
  if (el) el.innerHTML = `<div class="fatal">Failed to start: ${String((error as Error)?.message ?? error).replace(/[<>&]/g, '')}</div>`
})
