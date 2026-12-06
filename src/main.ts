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
    audio.unlock()
    input.lockPointer()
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

  loop = new GameLoop({
    beforeFrame: frameSeconds => input.update(frameSeconds),
    step: dt => game.step(dt),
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
