import type { SaveData, RunRecord } from '../engine/save'
import type { HudState, ResultsView } from '../game/game'
import { formatTime } from '../game/rules'

export type UiActions = {
  start: () => void
  resume: () => void
  restart: () => void
  title: () => void
  pause: () => void
  settings: (patch: Partial<SaveData>) => void
}

type Screen = 'boot' | 'title' | 'hud' | 'paused' | 'settings' | 'sources' | 'results'

const PIPS = 3

export class Ui {
  screen: Screen = 'boot'
  private readonly root: HTMLElement
  private readonly actions: UiActions
  private readonly save: SaveData
  private settingsFrom: Screen = 'title'
  private sourcesFrom: Screen = 'title'
  private toastTimer = 0
  private readonly touch: boolean

  constructor(actions: UiActions, save: SaveData) {
    this.actions = actions
    this.save = save
    this.root = document.getElementById('ui')!
    this.touch = window.matchMedia('(pointer: coarse) and (hover: none)').matches
    this.root.innerHTML = this.template()
    this.root.addEventListener('click', event => this.onClick(event))
    this.root.addEventListener('input', event => this.onInput(event))
    window.addEventListener('keydown', event => {
      if (event.code === 'Escape' && (this.screen === 'settings' || this.screen === 'sources')) {
        event.preventDefault()
        event.stopImmediatePropagation()
        this.back()
      }
    }, true)
    this.bindSettings()
    document.documentElement.classList.toggle('is-touch', this.touch)
    this.show('boot')
  }

  show(screen: Screen): void {
    this.screen = screen
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-screen]')) {
      const active = el.dataset.screen === screen
      el.classList.toggle('is-active', active)
      el.setAttribute('aria-hidden', String(!active))
    }
    this.root.dataset.screen = screen
    requestAnimationFrame(() => {
      this.root.querySelector<HTMLElement>(`[data-screen="${screen}"] [data-focus]`)?.focus({ preventScroll: true })
    })
  }

  showTitle(): void {
    this.refreshTitle()
    this.show('title')
  }

  showHud(): void {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    this.show('hud')
  }

  showPause(): void { this.show('paused') }

  showSettings(from: Screen): void {
    this.settingsFrom = from
    this.refreshSettings()
    this.show('settings')
  }

  showSources(): void {
    this.sourcesFrom = this.screen
    this.show('sources')
  }

  private refreshTitle(): void {
    this.text('[data-best-title]', this.save.bestTimeMs === null ? 'no crossing yet' : `best crossing ${formatTime(this.save.bestTimeMs / 1000)}`)
  }

  setHud(state: HudState): void {
    this.text('[data-hud-section]', state.section)
    this.text('[data-hud-platforms]', `${state.platforms} / ${state.platformsTotal}`)
    this.text('[data-hud-checkpoints]', `${state.checkpoints} / ${state.checkpointsTotal}`)
    this.text('[data-hud-echoes]', `${state.echoes} / ${state.echoesTotal}`)
    this.text('[data-hud-depth]', `${Math.round(state.depth)} m`)
    this.text('[data-hud-time]', formatTime(state.time))
    this.text('[data-hud-hint]', this.touch ? this.touchHint(state.hint) : state.hint)
    const kicker = this.root.querySelector<HTMLElement>('[data-hint-kicker]')
    if (kicker) {
      kicker.textContent = state.tutorial > 0 ? `first descent · ${state.tutorial} / 4` : ''
      kicker.classList.toggle('is-on', state.tutorial > 0)
    }
    const bar = this.root.querySelector<HTMLElement>('[data-hud-progress]')
    if (bar) bar.style.width = `${Math.max(2, (state.platforms / state.platformsTotal) * 100)}%`
    const pips = this.root.querySelectorAll<HTMLElement>('[data-pip]')
    pips.forEach((pip, i) => {
      pip.classList.toggle('is-full', i < state.charges)
      pip.classList.toggle('is-low', state.charges === 0)
    })
    const recharge = this.root.querySelector<HTMLElement>('[data-recharge]')
    if (recharge) {
      const value = state.charges >= state.maxCharges ? 1 : state.recharge
      recharge.style.width = `${Math.round(value * 100)}%`
      recharge.parentElement?.classList.toggle('is-full', state.charges >= state.maxCharges)
    }
    this.text('[data-hud-charge-count]', `${state.charges} / ${state.maxCharges}`)
    this.root.querySelectorAll<HTMLElement>('[data-flow]').forEach((mark, i) => {
      mark.classList.toggle('is-on', i < state.flow)
    })
  }

  private touchHint(hint: string): string {
    return hint
      .replace(/^move with w a s d\./i, 'push the stick to move.')
      .replace(/^press e\./i, 'press pulse.')
      .replace(/^space leaps\./i, 'leap jumps.')
  }

  setHush(value: number): void {
    const overlay = this.root.querySelector<HTMLElement>('[data-hush]')
    if (!overlay) return
    overlay.style.opacity = String(value)
    overlay.classList.toggle('is-on', value > 0.01)
  }

  setHushText(text: string | null): void {
    this.text('[data-hush-text]', text ?? '')
  }

  setToast(text: string | null): void {
    const el = this.root.querySelector<HTMLElement>('[data-toast]')
    if (!el) return
    window.clearTimeout(this.toastTimer)
    if (!text) {
      el.classList.remove('is-on')
      return
    }
    el.textContent = text
    el.classList.add('is-on')
    this.toastTimer = window.setTimeout(() => el.classList.remove('is-on'), 2600)
  }

  showResults(view: ResultsView, history: RunRecord[]): void {
    const date = new Date(view.date)
    this.text('[data-result-kicker]', view.completed ? 'the beacon answered' : 'the dark keeps what it catches')
    this.text('[data-result-title]', view.completed ? 'you reached the light' : 'a crossing, unfinished')
    this.text('[data-result-date]', date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) + ' · ' + date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))
    this.text('[data-result-index]', String(history.length + 1).padStart(2, '0'))
    const metrics: Array<[string, string, string]> = [
      ['time', formatTime(view.timeMs / 1000), 'crossing time'],
      ['platforms', `${view.platforms} / ${view.platformsTotal}`, 'platforms reached'],
      ['pings', `${view.pings}`, 'sonar pings'],
      ['falls', `${view.falls}`, 'returns from the dark'],
      ['checkpoints', `${view.checkpoints} / ${view.checkpointsTotal}`, 'jellyfish found'],
      ['echoes', `${view.echoes} / ${view.echoesTotal}`, 'echoes found'],
    ]
    for (const [key, value, label] of metrics) {
      this.text(`[data-metric="${key}"]`, value)
      this.text(`[data-metric-label="${key}"]`, label)
    }
    const best = this.save.bestTimeMs
    this.text('[data-result-best]', best === null ? 'first crossing' : `best ${formatTime(best / 1000)}`)
    const bars = this.root.querySelector<HTMLElement>('[data-history]')
    if (bars) {
      const recent = history.slice(-7)
      const max = Math.max(1, ...recent.map(r => r.timeMs))
      bars.innerHTML = recent.map((r, i) => {
        const h = Math.max(4, Math.round((r.timeMs / max) * 100))
        return `<div class="history-bar" title="${formatTime(r.timeMs / 1000)}"><i style="height:${h}%"></i><span>${i + 1}</span></div>`
      }).join('')
    }
    this.show('results')
  }

  private onClick(event: MouseEvent): void {
    const target = event.target as HTMLElement
    const action = target.closest<HTMLElement>('[data-action]')?.dataset.action
    if (!action) {
      const back = target.closest<HTMLElement>('[data-back]')
      if (back) this.back()
      return
    }
    switch (action) {
      case 'start': this.actions.start(); break
      case 'resume': this.actions.resume(); break
      case 'restart': this.actions.restart(); break
      case 'title': this.actions.title(); break
      case 'pause': this.actions.pause(); break
      case 'settings': this.actions.settings({}); this.showSettings(this.screen); break
      case 'sources': this.showSources(); break
      case 'back': this.back(); break
    }
  }

  private back(): void {
    if (this.screen === 'settings') this.show(this.settingsFrom)
    else if (this.screen === 'sources') this.show(this.sourcesFrom)
  }

  private onInput(event: Event): void {
    const el = event.target as HTMLInputElement | HTMLSelectElement
    const key = el.dataset.setting as keyof SaveData | undefined
    if (!key) return
    if (el.type === 'checkbox') this.actions.settings({ [key]: el.checked } as Partial<SaveData>)
    else if (el.type === 'range') this.actions.settings({ [key]: Number(el.value) } as Partial<SaveData>)
    else this.actions.settings({ [key]: el.value } as Partial<SaveData>)
  }

  private bindSettings(): void {
    this.refreshSettings()
  }

  private refreshSettings(): void {
    for (const el of this.root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-setting]')) {
      const key = el.dataset.setting as keyof SaveData
      const value = this.save[key]
      if (el.type === 'checkbox') (el as HTMLInputElement).checked = value === true
      else el.value = String(value)
    }
  }

  private text(selector: string, value: string): void {
    const el = this.root.querySelector<HTMLElement>(selector)
    if (el && el.textContent !== value) el.textContent = value
  }

  private template(): string {
    return /* html */ `
      <div class="screen boot" data-screen="boot" aria-hidden="false">
        <div class="boot-mark">THE HUSH</div>
        <div class="boot-sub">a sonar platformer</div>
        <div class="boot-line"><i></i></div>
        <p class="boot-note">no microphone · no account · nothing leaves this device</p>
      </div>

      <section class="screen title-screen" data-screen="title" aria-hidden="true">
        <header class="title-head">
          <div class="title-orbit" aria-hidden="true"><i></i></div>
          <p class="kicker">a sonar platformer</p>
          <h1 tabindex="-1" data-focus><span class="title-the">the</span><span class="title-hush">hush</span></h1>
          <p class="lede">The trench is black. The shelves are there, but you cannot see their edges until a pulse finds them.</p>
        </header>
        <div class="title-body">
          <div class="title-actions">
            <button class="button primary" data-action="start">begin the descent <span>space</span></button>
            <div class="title-links">
              <button class="button" data-action="settings">settings</button>
              <span class="sep">/</span>
              <button class="button" data-action="sources">sources &amp; privacy</button>
            </div>
            <p class="best-line" data-best-title>no crossing yet</p>
          </div>
          <p class="touch-notes">stick to move · drag to look · leap to jump · pulse to listen</p>
          <div class="controls-grid">
            <div><b>space</b><span>leap · hold</span></div>
            <div><b>e</b><span>send a pulse</span></div>
            <div><b>wasd</b><span>move</span></div>
            <div><b>shift</b><span>run</span></div>
            <div><b>mouse</b><span>look</span></div>
            <div><b>p</b><span>pause</span></div>
          </div>
        </div>
        <div class="title-foot">
          <p class="privacy-line">No microphone. No account. Nothing leaves this device.</p>
          <p class="footnote">Three pulses. Stand still to recharge. Reach the beacon. No fail state.</p>
        </div>
      </section>

      <section class="screen hud" data-screen="hud" aria-hidden="true">
        <div class="hud-top">
          <div class="hud-section"><span class="micro">the descent</span><b data-hud-section>the shelf</b></div>
          <div class="hud-progress-wrap"><div class="hud-progress"><i data-hud-progress></i></div><span data-hud-platforms>1 / 42</span></div>
          <div class="hud-time"><span class="micro">crossing</span><b data-hud-time>0:00</b></div>
          <button class="pause-button" data-action="pause" aria-label="Pause"><span class="pause-key">P · </span>pause</button>
        </div>
        <div class="charge-panel">
          <div class="charge-head"><span class="micro">sonar</span><b data-hud-charge-count>3 / 3</b></div>
          <div class="pips">${Array.from({ length: PIPS }, () => '<i data-pip class="pip is-full"></i>').join('')}</div>
          <div class="recharge-track"><i data-recharge></i></div>
          <div class="flow"><span class="micro">resonance</span><div class="flow-marks">${Array.from({ length: PIPS }, () => '<i data-flow></i>').join('')}</div></div>
          <div class="charge-key">e · pulse</div>
        </div>
        <div class="hud-bottom">
          <p class="hint-kicker" data-hint-kicker></p>
          <div class="hint" data-hud-hint>e sends a pulse. space leaps.</div>
          <div class="hud-stats">
            <span>checkpoints <b data-hud-checkpoints>1 / 5</b></span>
            <span>echoes <b data-hud-echoes>0 / 6</b></span>
            <span>depth <b data-hud-depth>0 m</b></span>
          </div>
        </div>
        <div class="touch-ui" aria-hidden="true">
          <div class="stick" data-stick><i data-stick-knob></i></div>
          <button class="touch-button touch-scan" data-touch-scan aria-label="Send a sonar pulse">pulse</button>
          <button class="touch-button touch-leap" data-touch-leap aria-label="Leap">leap</button>
        </div>
        <div class="toast" data-toast role="status"></div>
        <div class="hush-overlay" data-hush><p data-hush-text></p></div>
      </section>

      <section class="screen panel-screen" data-screen="paused" aria-hidden="true">
        <div class="panel">
          <p class="kicker">the water waits</p>
          <h2>paused</h2>
          <p class="panel-copy">Take a breath. The platforms will still be there, invisible as ever.</p>
          <div class="panel-actions stacked">
            <button class="button primary" data-action="resume" data-focus>return to the dark</button>
            <div class="panel-links">
              <button class="button" data-action="restart">restart</button>
              <button class="button" data-action="settings">settings</button>
              <button class="button quiet" data-action="title">title</button>
            </div>
          </div>
        </div>
      </section>

      <section class="screen panel-screen" data-screen="settings" aria-hidden="true">
        <div class="panel wide">
          <p class="kicker">comforts</p>
          <h2>settings</h2>
          <div class="settings-grid">
            <label>ambience <input type="range" min="0" max="1" step="0.01" data-setting="bedVolume"><output>low · high</output></label>
            <label>effects <input type="range" min="0" max="1" step="0.01" data-setting="sfxVolume"><output>low · high</output></label>
            <label class="check"><input type="checkbox" data-setting="muted"> mute all sound</label>
            <label>quality <select data-setting="quality"><option value="low">low</option><option value="medium">medium</option><option value="high">high</option></select></label>
            <label class="check"><input type="checkbox" data-setting="reducedMotion"> reduce camera motion</label>
            <label class="check"><input type="checkbox" data-setting="invertY"> invert mouse y</label>
            <label>mouse sensitivity <input type="range" min="0.3" max="2" step="0.05" data-setting="sensitivity"><output>slow · fast</output></label>
          </div>
          <div class="panel-actions"><button class="button primary" data-action="back" data-focus>back</button></div>
        </div>
      </section>

      <section class="screen panel-screen" data-screen="sources" aria-hidden="true">
        <div class="panel wide">
          <p class="kicker">sources &amp; privacy</p>
          <h2>a quiet, local game</h2>
          <div class="sources-copy">
            <p><b>No microphone.</b> The sonar is a key press, not a recording. This game never asks for microphone permission and never listens.</p>
            <p><b>No account, no tracking.</b> Settings and run history stay in this browser's local storage. There are no analytics, ads or remote saves. Clearing site data erases everything.</p>
            <p><b>One optional network request.</b> If a Mirelo ambience loop is configured at build time, the game fetches that audio file. Without it, every sound is synthesized in the browser.</p>
            <p><b>Not a medical device.</b> THE HUSH is a game about attention and the dark, not a diagnosis, treatment or substitute for care.</p>
          </div>
          <div class="panel-actions"><button class="button primary" data-action="back" data-focus>back</button></div>
        </div>
      </section>

      <section class="screen results-screen" data-screen="results" aria-hidden="true">
        <div class="results-card">
          <p class="kicker" data-result-kicker>the beacon answered</p>
          <h2 data-result-title>you reached the light</h2>
          <p class="result-date"><span data-result-date></span><span class="result-index"> · crossing <b data-result-index>01</b></span></p>
          <div class="result-metrics">
            <div><span>time</span><b data-metric="time">0:00</b><small data-metric-label="time"></small></div>
            <div><span>platforms</span><b data-metric="platforms">1 / 42</b><small data-metric-label="platforms"></small></div>
            <div><span>pings</span><b data-metric="pings">0</b><small data-metric-label="pings"></small></div>
            <div><span>falls</span><b data-metric="falls">0</b><small data-metric-label="falls"></small></div>
            <div><span>checkpoints</span><b data-metric="checkpoints">1 / 5</b><small data-metric-label="checkpoints"></small></div>
            <div><span>echoes</span><b data-metric="echoes">0 / 6</b><small data-metric-label="echoes"></small></div>
          </div>
          <div class="result-history"><div class="history-head"><span>recent crossings</span><b data-result-best>first crossing</b></div><div class="history" data-history></div></div>
          <div class="panel-actions">
            <button class="button primary" data-action="restart" data-focus>dive again</button>
            <button class="button" data-action="title">title</button>
            <button class="button quiet" data-action="sources">sources</button>
          </div>
          <p class="privacy-line">No microphone. No tracking. Nothing left this device.</p>
        </div>
      </section>
    `
  }
}
