import './styles/main.css'
import { AudioEngine } from './engine/audio'
import { Input } from './engine/input'
import { GameLoop } from './engine/loop'
import { Renderer, suggestQuality } from './engine/renderer'
import { SAVE_KEY, SaveStore, type SaveData } from './engine/save'
import { Game } from './game/game'
import { Voice } from './game/voice'
import { Ui, type UiActions } from './ui/ui'

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game')!
  const save = new SaveStore()
  if (safeGet(SAVE_KEY) === null) save.update({ quality: suggestQuality() })

  const input = new Input(canvas)
  const audio = new AudioEngine()
  const voice = new Voice(audio.ctx)
  const renderer = new Renderer(canvas, save.data.quality)
  let game: Game
  let ui: Ui
  let loop: GameLoop

  const applySettings = (data: SaveData) => {
    audio.setVolumes(data.bedVolume, data.sfxVolume, data.muted)
    if (game) game.reducedMotion = data.reducedMotion
    document.documentElement.classList.toggle('reduce-motion', data.reducedMotion)
  }

  const setPaused = (paused: boolean) => {
    if (!game || !loop) return
    if (paused) {
      if (game.mode !== 'playing' && game.mode !== 'finale') return
      game.pause()
      loop.paused = true
    } else {
      if (game.mode !== 'paused') return
      game.resume()
      loop.paused = false
      loop.resetAccumulator()
    }
  }

  const startDive = async () => {
    if (!game) return
    audio.unlock()
    try {
      await voice.start()
      ui.setBusy(false)
      game.startCalibration()
    } catch (error) {
      console.warn('[thehush] microphone unavailable', error)
      ui.setBusy(false)
      ui.micError('No microphone yet. Allow microphone access in the browser, or dive with the keyboard.')
    }
  }

  const actions: UiActions = {
    dive: () => void startDive(),
    diveKeyboard: () => {
      audio.unlock()
      voice.stop()
      game.startKeyboard()
    },
    resume: () => setPaused(false),
    restart: () => {
      audio.unlock()
      game.restart()
      if (loop) {
        loop.paused = false
        loop.resetAccumulator()
      }
    },
    title: () => {
      voice.stop()
      game.toTitle()
      ui.showTitle()
    },
    pause: () => setPaused(true),
    settings: patch => {
      save.update(patch)
      applySettings(save.data)
      if (patch.quality) renderer.setQuality(patch.quality)
    },
  }

  ui = new Ui(actions, save.data)
  game = new Game(renderer, input, voice, audio, {
    hud: state => ui.setHud(state),
    calibration: view => ui.setCalibration(view),
    hush: value => ui.setHush(value),
    hushText: text => ui.setHushText(text),
    strain: on => ui.setStrain(on),
    pod: text => ui.setPod(text),
    results: result => {
      const history = save.addSession(result)
      ui.showResults(result, history)
    },
    mode: mode => {
      if (mode === 'playing' || mode === 'hush') ui.showHud()
      else if (mode === 'calibrating') ui.showCalibration()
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
        // Escape closes Settings/Sources in the UI; it must not also toggle the dive.
        const modal = ui.screen === 'settings' || ui.screen === 'sources'
        if (!modal) {
          if (game.mode === 'playing' || game.mode === 'finale') setPaused(true)
          else if (game.mode === 'paused') setPaused(false)
        }
      }
      game.render(alpha, frameSeconds)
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
    if (document.hidden && (game.mode === 'playing' || game.mode === 'finale')) setPaused(true)
  })
  window.addEventListener('beforeunload', () => voice.stop())
  document.addEventListener('pointerdown', () => audio.unlock(), { once: true })
  document.addEventListener('keydown', () => audio.unlock(), { once: true })
  document.title = 'THE HUSH'

  // Read-only test hook used by the smoke test.
  ;(window as unknown as { __game: unknown }).__game = { game, ui, save, voice, audio, renderer, input, setPaused }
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
