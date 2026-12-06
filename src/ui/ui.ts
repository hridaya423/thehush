import type { SaveData, SessionRecord } from '../engine/save'
import type { CalibrationView, HudState, ResultsView } from '../game/game'

export type UiActions = {
  dive: () => void
  diveKeyboard: () => void
  resume: () => void
  restart: () => void
  title: () => void
  pause: () => void
  settings: (patch: Partial<SaveData>) => void
}

type Screen = 'boot' | 'title' | 'calibrating' | 'hud' | 'paused' | 'settings' | 'sources' | 'results'

const LIGHT_COUNT = 30

/**
 * DOM overlay: title, calibration, HUD, pause, settings, sources and the results card. Every
 * screen is black and high-contrast; nothing flashes and no full-screen brightness ramp is
 * shorter than 300 ms.
 */
export class Ui {
  screen: Screen = 'boot'
  private readonly root: HTMLElement
  private readonly actions: UiActions
  private readonly save: SaveData
  private settingsFrom: Screen = 'title'
  private sourcesFrom: Screen = 'title'
  private lastCalLine = ''
  private lastHud: Partial<HudState> = {}
  private lastPod: string | null = null
  private lastJelly = -1

  constructor(actions: UiActions, save: SaveData) {
    this.actions = actions
    this.save = save
    this.root = document.getElementById('ui')!
    this.root.innerHTML = this.template()
    this.root.addEventListener('click', event => this.onClick(event))
    this.root.addEventListener('input', event => this.onInput(event))
    // Capture phase: the game input listens on the window bubble, so this must run first or
    // Escape would both close Settings and resume the paused dive.
    window.addEventListener('keydown', event => {
      if (event.code === 'Escape' && (this.screen === 'settings' || this.screen === 'sources')) {
        event.preventDefault()
        event.stopImmediatePropagation()
        this.back()
      }
    }, true)
    this.bindSettings()
    this.show('boot')
  }

  // ─── screens ────────────────────────────────────────────────────────────

  show(screen: Screen): void {
    this.screen = screen
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-screen]')) {
      const active = el.dataset.screen === screen
      el.classList.toggle('is-active', active)
      el.setAttribute('aria-hidden', String(!active))
    }
    this.root.dataset.screen = screen
    requestAnimationFrame(() => {
      const first = this.root.querySelector<HTMLElement>(`[data-screen="${screen}"] [data-focus]`)
      first?.focus({ preventScroll: true })
    })
  }

  showTitle(error?: string): void {
    const el = this.root.querySelector<HTMLElement>('[data-mic-error]')
    if (el) {
      el.textContent = error ?? ''
      el.hidden = !error
    }
    this.show('title')
  }

  showCalibration(): void {
    this.lastCalLine = ''
    this.show('calibrating')
  }

  showHud(): void {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    this.show('hud')
  }

  showPause(): void {
    this.show('paused')
  }

  showSettings(from: Screen): void {
    this.settingsFrom = from
    this.refreshSettings()
    this.show('settings')
  }

  showSources(): void {
    this.sourcesFrom = this.screen
    this.show('sources')
  }

  showResults(view: ResultsView, history: SessionRecord[]): void {
    const date = new Date(view.date)
    this.text('[data-date]', date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ' · ' + date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))
    const metrics: Array<[string, string, string, number, number, string]> = [
      ['longest', view.longestNote.toFixed(1), 's', view.longestNote, 30, 'longest held note'],
      ['target', view.targetTime.toFixed(1), 's', view.targetTime, 30, 'time at or above target'],
      ['pitch', view.highHz > 0 ? `${Math.round(view.lowHz)}–${Math.round(view.highHz)}` : '—', 'Hz', view.semitones, 24, 'pitch range'],
      ['voiced', view.voicedTime.toFixed(1), 's', view.voicedTime, 60, 'total voiced time'],
      ['jelly', `${view.jellyfish}`, `/ ${LIGHT_COUNT}`, view.jellyfish, LIGHT_COUNT, 'jellyfish woken'],
    ]
    for (const [key, value, unit, raw, max, label] of metrics) {
      const metric = this.root.querySelector<HTMLElement>(`[data-metric="${key}"]`)
      if (metric) metric.innerHTML = `${value}<small>${unit}</small>`
      const bars = this.root.querySelector<HTMLElement>(`[data-bars="${key}"]`)
      if (bars) bars.innerHTML = this.bars(history, key, raw, max, label)
    }
    this.text('[data-target-pct]', `${Math.round(view.targetPct)}%`)
    this.text('[data-pitch-st]', `${view.semitones.toFixed(1)} st`)
    this.text('[data-gates]', `${view.gates}`)
    this.text('[data-phrases]', `${view.phrases}`)
    this.show('results')
  }

  private bars(history: SessionRecord[], key: string, current: number, max: number, label: string): string {
    const recent = history.slice(-7)
    const values = recent.map(record => {
      if (key === 'longest') return record.longestNote
      if (key === 'target') return record.targetTime
      if (key === 'pitch') return record.semitones
      if (key === 'voiced') return record.voicedTime
      return record.jellyfish
    })
    if (values.length === 0) values.push(current)
    while (values.length < 7) {
      values.unshift(0)
      recent.unshift({ date: '' } as SessionRecord)
    }
    const ceiling = Math.max(max * 0.25, ...values, current, 0.001)
    return values
      .map((value, index) => {
        const height = Math.max(3, Math.round((value / ceiling) * 100))
        const record = recent[index]
        const when = record?.date ? new Date(record.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : ''
        return `<i style="height:${height}%" title="${label} ${value.toFixed(1)} · ${when}"></i>`
      })
      .join('')
  }

  // ─── live values ────────────────────────────────────────────────────────

  setCalibration(view: CalibrationView): void {
    if (view.line !== this.lastCalLine) {
      this.lastCalLine = view.line
      this.text('[data-cal-line]', view.line)
    }
    const progress = this.root.querySelector<HTMLElement>('[data-cal-progress]')
    if (progress) progress.style.transform = `scaleX(${view.progress})`
    const meter = this.root.querySelector<HTMLElement>('[data-cal-meter]')
    if (meter) meter.style.transform = `scaleY(${Math.max(0.02, view.level)})`
    this.text('[data-cal-time]', `${Math.ceil(10 - view.progress * 10)}`)
  }

  setHud(state: HudState): void {
    this.setText('section', state.section)
    this.setText('gates', `${state.gates}/${state.gatesTotal}`)
    this.setText('jelly', `${state.jelly}/${state.jellyTotal}`)
    this.setText('hint', state.hint)
    const voice = this.root.querySelector<HTMLElement>('[data-voice]')
    if (voice) {
      const on = Math.round(state.voice * 12)
      if (Number(voice.dataset.on) !== on) {
        voice.dataset.on = String(on)
        for (const [i, tick] of [...voice.querySelectorAll<HTMLElement>('i')].entries()) tick.classList.toggle('is-on', i < on)
      }
    }
    const pitch = this.root.querySelector<HTMLElement>('[data-pitch]')
    if (pitch) pitch.style.setProperty('--pitch', String(state.pitch))
    if (state.jelly !== this.lastJelly) {
      this.lastJelly = state.jelly
      const lights = this.root.querySelector<HTMLElement>('[data-lights]')
      if (lights) {
        const items = [...lights.querySelectorAll<HTMLElement>('i')]
        for (const [i, item] of items.entries()) item.classList.toggle('is-on', i < state.jelly)
      }
    }
    const kelp = this.root.querySelector<HTMLElement>('[data-kelp]')
    if (kelp) {
      kelp.classList.toggle('is-active', state.kelp.active)
      kelp.classList.toggle('is-open', state.kelp.open)
      const dots = kelp.querySelectorAll<HTMLElement>('.kelp-dot')
      for (const [i, dot] of [...dots].entries()) dot.classList.toggle('is-on', i < state.kelp.count)
      const count = kelp.querySelector<HTMLElement>('[data-kelp-count]')
      if (count) count.textContent = state.kelp.open ? 'open' : `${state.kelp.count} / ${state.kelp.needed}`
    }
    if (state.pod !== this.lastPod) {
      this.lastPod = state.pod
      this.setPod(state.pod)
    }
    const keyboard = this.root.querySelector<HTMLElement>('[data-keyboard]')
    if (keyboard) keyboard.classList.toggle('is-active', state.keyboard)
    this.lastHud = state
  }

  setHush(value: number): void {
    this.root.style.setProperty('--hush', String(Math.min(1, Math.max(0, value))))
  }

  setStrain(on: boolean): void {
    this.root.querySelector('[data-strain]')?.classList.toggle('is-on', on)
  }

  setPod(text: string | null): void {
    const el = this.root.querySelector<HTMLElement>('[data-pod]')
    if (!el) return
    el.textContent = text ?? ''
    el.classList.toggle('is-active', !!text)
  }

  setHushText(text: string | null): void {
    const el = this.root.querySelector<HTMLElement>('[data-hush-text]')
    if (!el) return
    el.textContent = text ?? ''
    el.classList.toggle('is-active', !!text)
  }

  micError(message: string): void {
    this.showTitle(message)
  }

  // ─── settings ───────────────────────────────────────────────────────────

  private bindSettings(): void {
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-setting-toggle]')) {
      button.addEventListener('click', () => {
        const key = button.dataset.settingToggle as 'muted' | 'reducedMotion'
        this.actions.settings({ [key]: !this.save[key] })
        this.refreshSettings()
      })
    }
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-quality]')) {
      button.addEventListener('click', () => {
        this.actions.settings({ quality: button.dataset.quality as SaveData['quality'] })
        this.refreshSettings()
      })
    }
  }

  refreshSettings(): void {
    const setRange = (name: 'bedVolume' | 'sfxVolume') => {
      const input = this.root.querySelector<HTMLInputElement>(`[name="${name}"]`)
      if (!input) return
      input.value = String(this.save[name])
      input.style.setProperty('--fill', `${this.save[name] * 100}%`)
    }
    setRange('bedVolume')
    setRange('sfxVolume')
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-setting-toggle]')) {
      const key = button.dataset.settingToggle as 'muted' | 'reducedMotion'
      button.setAttribute('aria-pressed', String(this.save[key]))
      const value = button.querySelector('em')
      if (value) value.textContent = this.save[key] ? 'on' : 'off'
    }
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-quality]')) {
      button.setAttribute('aria-pressed', String(button.dataset.quality === this.save.quality))
    }
  }

  private onInput(event: Event): void {
    const input = event.target as HTMLInputElement
    if (input.type !== 'range') return
    const key = input.name as 'bedVolume' | 'sfxVolume'
    const value = Number(input.value)
    input.style.setProperty('--fill', `${value * 100}%`)
    this.actions.settings({ [key]: value })
  }

  // ─── events ─────────────────────────────────────────────────────────────

  private onClick(event: MouseEvent): void {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action]')
    if (!target) return
    const action = target.dataset.action
    if (!action) return
    switch (action) {
      case 'dive':
        target.blur()
        this.setBusy(true)
        this.actions.dive()
        break
      case 'dive-keyboard':
        target.blur()
        this.actions.diveKeyboard()
        break
      case 'resume':
        this.actions.resume()
        break
      case 'restart':
        this.actions.restart()
        break
      case 'title':
        this.actions.title()
        break
      case 'pause':
        this.actions.pause()
        break
      case 'settings':
        this.showSettings(this.screen)
        break
      case 'sources':
        this.showSources()
        break
      case 'back':
        this.back()
        break
    }
  }

  private back(): void {
    if (this.screen === 'settings') {
      this.refreshSettings()
      this.show(this.settingsFrom === 'paused' ? 'paused' : 'title')
    } else if (this.screen === 'sources') {
      this.show(this.sourcesFrom === 'results' ? 'results' : this.sourcesFrom === 'paused' ? 'paused' : 'title')
    }
  }

  setBusy(busy: boolean): void {
    const button = this.root.querySelector<HTMLButtonElement>('[data-action="dive"]')
    if (!button) return
    button.disabled = busy
    button.textContent = busy ? 'listening for a microphone…' : 'dive'
  }

  // ─── helpers ────────────────────────────────────────────────────────────

  private setText(key: keyof HudState, value: string): void {
    if (this.lastHud[key] === value) return
    const el = this.root.querySelector<HTMLElement>(`[data-hud="${key}"]`)
    if (el) el.textContent = value
  }

  private text(selector: string, value: string): void {
    const el = this.root.querySelector<HTMLElement>(selector)
    if (el) el.textContent = value
  }

  private template(): string {
    const lights = Array.from({ length: LIGHT_COUNT }, () => '<i></i>').join('')
    const ticks = Array.from({ length: 12 }, () => '<i></i>').join('')
    return /* html */ `
<section class="screen screen-boot" data-screen="boot">
  <img class="boot-icon" src="./favicon.png" width="48" height="48" alt="" />
  <div class="boot-mark">THE HUSH</div>
  <div class="boot-bar" role="progressbar" aria-label="Loading the trench"><i></i></div>
  <div class="boot-line">preparing the trench</div>
</section>

<section class="screen screen-title" data-screen="title">
  <div class="title-main">
    <p class="eyebrow">a voice-powered dive</p>
    <h1 class="wordmark">THE<br />HUSH</h1>
    <p class="pitch-copy">Around nine in ten people with Parkinson's develop a quiet voice. The treatment works — and it is boring. So we made the drill the game.</p>
    <p class="pitch-copy strong">Your loudness is the light. A held note is how you swim. A pitch glide is how you steer. No hands.</p>
    <div class="privacy">
      <span class="privacy-dot"></span>
      <span>This game listens to your voice to play. Sound is processed on this device and never leaves it.</span>
    </div>
    <div class="cta">
      <button class="btn btn-primary" data-action="dive" data-focus>dive</button>
      <button class="btn" data-action="dive-keyboard">dive with keyboard</button>
    </div>
    <p class="mic-error" data-mic-error hidden></p>
    <nav class="title-links">
      <button data-action="settings">settings</button>
      <button data-action="sources">sources &amp; safety</button>
    </nav>
    <p class="footnote">Inspired by loud-voice therapy. Not endorsed by LSVT Global. Nobody with Parkinson's has tested this game yet.</p>
  </div>
  <aside class="title-instrument" aria-label="How your voice becomes the world">
    <p class="eyebrow">the instrument is you</p>
    <div class="instrument-row"><span class="instrument-glyph">◉</span><div><b>loudness</b><span>light · speed</span></div></div>
    <div class="instrument-row"><span class="instrument-glyph">↟</span><div><b>a held note</b><span>forward motion</span></div></div>
    <div class="instrument-row"><span class="instrument-glyph">↕</span><div><b>pitch</b><span>rise · dive</span></div></div>
    <div class="instrument-row"><span class="instrument-glyph">◌</span><div><b>silence</b><span>the Hush closes in</span></div></div>
    <p class="instrument-note">hands free by design<br />five-minute sessions<br />headphones optional</p>
  </aside>
</section>

<section class="screen screen-cal" data-screen="calibrating">
  <div class="cal-inner">
    <p class="eyebrow">calibrating your voice</p>
    <p class="cal-line" data-cal-line aria-live="polite">find a comfortable distance from the microphone</p>
    <div class="cal-meter"><i data-cal-meter></i></div>
    <div class="cal-progress"><i data-cal-progress></i></div>
    <p class="cal-time"><b data-cal-time>10</b> seconds</p>
  </div>
</section>

<section class="screen screen-hud" data-screen="hud">
  <div class="hush-vignette" aria-hidden="true"></div>
  <div class="strain-vignette" data-strain aria-hidden="true"></div>
  <header class="hud-top">
    <div class="hud-section"><span class="hud-label">section</span><b data-hud="section">the trench</b></div>
    <div class="hud-counts">
      <span class="hud-count"><b data-hud="gates">0/24</b><em>gates</em></span>
      <span class="hud-count hud-lights"><b data-hud="jelly">0/30</b><em>lights</em><span class="lights" data-lights>${lights}</span></span>
    </div>
    <button class="hud-pause" data-action="pause" aria-label="Pause">❚❚</button>
  </header>
  <div class="pod-line" data-pod aria-live="polite"></div>
  <div class="hush-line" data-hush-text aria-live="assertive"></div>
  <div class="kelp-prompt" data-kelp>
    <span class="kelp-title">say it loud: I'm on my way.</span>
    <span class="kelp-dots"><i class="kelp-dot"></i><i class="kelp-dot"></i><i class="kelp-dot"></i><i class="kelp-dot"></i></span>
    <span class="kelp-count" data-kelp-count>0 / 4</span>
  </div>
  <footer class="hud-bottom">
    <div class="voice-meter"><span class="hud-label">voice</span><div class="ticks" data-voice>${ticks}</div></div>
    <p class="hud-hint" data-hud="hint"></p>
    <div class="pitch-meter"><span class="hud-label">pitch</span><div class="pitch-track" data-pitch><i></i></div></div>
  </footer>
  <div class="keyboard-flag" data-keyboard>keyboard fallback · space sings · ↑↓ bends</div>
</section>

<section class="screen screen-pause" data-screen="paused">
  <div class="modal">
    <p class="eyebrow">the trench waits</p>
    <h2>paused</h2>
    <p class="modal-copy">Take your time. The Hush does not move while you are here.</p>
    <div class="modal-actions">
      <button class="btn btn-primary" data-action="resume" data-focus>resume</button>
      <button class="btn" data-action="restart">restart dive</button>
      <button class="btn" data-action="settings">settings</button>
      <button class="btn" data-action="title">surface</button>
    </div>
    <p class="key-note">P resumes · space sings · ↑ ↓ bend the note</p>
  </div>
</section>

<section class="screen screen-settings" data-screen="settings">
  <div class="modal modal-wide">
    <p class="eyebrow">settings</p>
    <h2>the room around you</h2>
    <div class="settings-grid">
      <div class="settings-group">
        <h3>sound</h3>
        <label class="slider"><span>ambience</span><input type="range" name="bedVolume" min="0" max="1" step="0.05" /></label>
        <label class="slider"><span>events</span><input type="range" name="sfxVolume" min="0" max="1" step="0.05" /></label>
        <div class="setting-row"><span>mute all</span><button class="toggle" data-setting-toggle="muted" aria-pressed="false"><i></i><em>off</em></button></div>
        <p class="setting-note">All game audio stays quiet beneath your voice and ducks 12 dB whenever you sing.</p>
      </div>
      <div class="settings-group">
        <h3>picture</h3>
        <div class="setting-row"><span>graphics</span><div class="seg"><button data-quality="low">low</button><button data-quality="medium">medium</button><button data-quality="high">high</button></div></div>
        <div class="setting-row"><span>reduce camera motion</span><button class="toggle" data-setting-toggle="reducedMotion" aria-pressed="false"><i></i><em>off</em></button></div>
        <p class="setting-note">No flashing. Every full-screen brightness change is a ramp of 300 ms or longer.</p>
      </div>
    </div>
    <div class="modal-actions row"><button class="btn" data-action="back" data-focus>back</button></div>
  </div>
</section>

<section class="screen screen-sources" data-screen="sources">
  <div class="modal modal-sources">
    <p class="eyebrow">sources &amp; safety</p>
    <h2>what this is</h2>
    <div class="sources-body">
      <p><b>A practice companion.</b> The Hush turns loud-voice drills — sustained "ah", pitch glides and functional phrases — into a five-minute dive. It is inspired by the structure of LSVT LOUD: 16 one-hour sessions, four times a week for four weeks. It is not that programme, not a replacement for it, and not endorsed by LSVT Global.</p>
      <p><b>What the research says.</b> Up to 89% of people with Parkinson's develop speech or voice changes. The treatment works, but it is hard to sustain because the drills are repetitive and because a quiet voice is hard to hear. This game gives loudness a visible consequence: light, motion and the shape of the trench.</p>
      <p><b>Nobody with Parkinson's has tested this game yet.</b> It is a prototype, not evidence. If you have Parkinson's, talk to your speech and language therapist before using it.</p>
      <p><b>Privacy.</b> The microphone is read through the Web Audio API on this device. Your voice is never uploaded and never written to disk. The six longest phrases are held only in memory and disappear when the tab closes. Session numbers stay in this browser's localStorage.</p>
      <p><b>Comfort.</b> Hands-free controls are there for tremor. High contrast and no red are deliberate. There is no fail state, no score penalty and no jump scare. If you feel strained or dizzy, stop and rest. The amber edge means "easy. loud, not strained."</p>
      <p><b>Not a medical device.</b> This is not diagnosis, treatment, or a replacement for a speech and language therapist.</p>
      <h3>Sources</h3>
      <ul class="source-list">
        <li><a href="https://med.stanford.edu/parkinsons/treating-PD/speech-therapy" target="_blank" rel="noreferrer">Stanford Medicine — Speech therapy in Parkinson's</a></li>
        <li><a href="https://nm.org/conditions-and-care-areas/rehabilitation-services/speech-therapy/Components/specialty-treatments-and-services/LSVT%20LOUD-SPEAK%20OUT" target="_blank" rel="noreferrer">Northwestern Medicine — LSVT LOUD / SPEAK OUT</a></li>
        <li><a href="https://www.asha.org/siteassets/ebp/value-of-slp-in-treating-people-with-parkinsons-factsheet.pdf" target="_blank" rel="noreferrer">ASHA — Value of the SLP in treating people with Parkinson's (PDF)</a></li>
      </ul>
      <p class="credits">Built with Three.js. All geometry, light and sound are procedural. Type: ManusCC0 (CC0 1.0). No generated images or voices.</p>
    </div>
    <div class="modal-actions row"><button class="btn" data-action="back" data-focus>back</button></div>
  </div>
</section>

<section class="screen screen-results" data-screen="results">
  <div class="results">
    <p class="eyebrow">session complete · <span data-date></span></p>
    <h2>the pod sings back</h2>
    <p class="results-sub">Every number below is yours. Nothing left this device.</p>
    <div class="metric-grid">
      <article class="metric">
        <span class="metric-label">longest held note</span>
        <b class="metric-value" data-metric="longest">0.0<small>s</small></b>
        <div class="bars" data-bars="longest"></div>
      </article>
      <article class="metric">
        <span class="metric-label">at or above target</span>
        <b class="metric-value" data-metric="target">0.0<small>s</small></b>
        <span class="metric-sub"><b data-target-pct>0%</b> of voiced time</span>
        <div class="bars" data-bars="target"></div>
      </article>
      <article class="metric">
        <span class="metric-label">pitch range</span>
        <b class="metric-value" data-metric="pitch">—<small>Hz</small></b>
        <span class="metric-sub"><b data-pitch-st>0.0 st</b> lowest to highest</span>
        <div class="bars" data-bars="pitch"></div>
      </article>
      <article class="metric">
        <span class="metric-label">total voiced time</span>
        <b class="metric-value" data-metric="voiced">0.0<small>s</small></b>
        <div class="bars" data-bars="voiced"></div>
      </article>
      <article class="metric">
        <span class="metric-label">jellyfish woken</span>
        <b class="metric-value" data-metric="jelly">0<small>/ 30</small></b>
        <div class="bars" data-bars="jelly"></div>
      </article>
      <article class="metric metric-notes">
        <span class="metric-label">this dive</span>
        <span class="metric-sub"><b data-gates>0</b> gates passed</span>
        <span class="metric-sub"><b data-phrases>0</b> phrases kept in memory</span>
        <span class="metric-sub">last 7 sessions · small bars</span>
      </article>
    </div>
    <div class="results-actions">
      <button class="btn btn-primary" data-action="restart" data-focus>dive again</button>
      <button class="btn" data-action="title">surface</button>
      <button class="btn" data-action="sources">sources &amp; safety</button>
    </div>
    <p class="disclaimer">A practice companion. Not a medical device and not a replacement for a speech and language therapist.</p>
  </div>
</section>`
  }
}
