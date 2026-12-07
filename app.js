/**
 * OpenVideo — 纯静态网页播放器。
 *
 * 设计目标：零构建、零框架（除了可选的 hls.js），双击 index.html 就能用，
 * 直接托管到 GitHub Pages / 任意静态服务器也能用。
 *
 * 浏览器能力分工：
 * - MP4 / WebM / Ogg：交给原生 <video>
 * - HLS (.m3u8)：Safari / iOS 原生支持；其它浏览器走 hls.js（MSE）
 * - 字幕：<track> + WebVTT
 * - 画中画、全屏：优先用标准 API，iOS 回退到 webkitEnterFullscreen
 *
 * 内容来源：
 * - 公开视频源：NASA（公共领域，免 Key）与 Pexels（免费素材，需免费 API Key）
 * - 开源示例：CC BY 3.0 / CC0 素材
 * - 其余内容由使用者自己提供（本地文件或自己的直链）
 */
(() => {
  'use strict'

  const $ = (selector, root = document) => root.querySelector(selector)
  const STORE_KEY = 'openvideo:v1'
  const PEXELS_KEY_STORE = 'openvideo:pexels-key'
  const NASA_API = 'https://images-api.nasa.gov/search'
  const NASA_ASSETS = 'https://images-assets.nasa.gov/video'
  const PEXELS_API = 'https://api.pexels.com/videos/search'
  const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value))
  }

  /** 开源示例：每一项都标了作品、许可证与署名。 */
  const SAMPLES = [
    {
      title: 'Big Buck Bunny · HLS 多码率',
      url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
      license: 'CC BY 3.0',
      credit: '© Blender Foundation · bigbuckbunny.org',
    },
    {
      title: 'Big Buck Bunny · 预告片 (MP4)',
      url: 'https://media.w3.org/2010/05/bunny/trailer.mp4',
      license: 'CC BY 3.0',
      credit: '© Blender Foundation · bigbuckbunny.org',
    },
    {
      title: 'Sintel · 预告片 (MP4)',
      url: 'https://media.w3.org/2010/05/sintel/trailer.mp4',
      license: 'CC BY 3.0',
      credit: '© Blender Foundation · sintel.org',
    },
    {
      title: '花朵 · 无版权素材 (MP4)',
      url: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
      license: 'CC0',
      credit: 'MDN Web Docs · 公共领域',
    },
  ]

  const el = {
    player: $('#player'),
    video: $('#video'),
    spinner: $('#spinner'),
    bigPlay: $('#bigPlay'),
    errorBox: $('#errorBox'),
    errorTitle: $('#errorTitle'),
    errorText: $('#errorText'),
    controls: $('#controls'),
    seek: $('#seek'),
    timeLabel: $('#timeLabel'),
    playPause: $('#playPause'),
    playUse: $('#playUse'),
    prevBtn: $('#prevBtn'),
    nextBtn: $('#nextBtn'),
    muteBtn: $('#muteBtn'),
    muteUse: $('#muteUse'),
    volume: $('#volume'),
    rate: $('#rate'),
    quality: $('#quality'),
    subtitle: $('#subtitle'),
    pipBtn: $('#pipBtn'),
    fsBtn: $('#fsBtn'),
    fsUse: $('#fsUse'),
    nowTitle: $('#nowTitle'),
    nowSource: $('#nowSource'),
    urlForm: $('#urlForm'),
    urlInput: $('#urlInput'),
    fileInput: $('#fileInput'),
    provNasa: $('#provNasa'),
    provPexels: $('#provPexels'),
    sourceForm: $('#sourceForm'),
    sourceQuery: $('#sourceQuery'),
    sourceList: $('#sourceList'),
    sourceHint: $('#sourceHint'),
    pexelsKeyRow: $('#pexelsKeyRow'),
    pexelsKey: $('#pexelsKey'),
    pexelsKeySave: $('#pexelsKeySave'),
    samples: $('#samples'),
    playlist: $('#playlist'),
    count: $('#count'),
    clearList: $('#clearList'),
    subFile: $('#subFile'),
    subForm: $('#subForm'),
    subUrl: $('#subUrl'),
    themeToggle: $('#themeToggle'),
    themeUse: $('#themeUse'),
    toast: $('#toast'),
  }

  const state = {
    entries: [],
    index: -1,
    hls: null,
    tracks: [],
    pendingSeek: 0,
    objectUrls: new Set(),
    idleTimer: 0,
    lastSaveAt: 0,
    toastTimer: 0,
    subtitleMode: -1,
    provider: 'nasa',
  }

  const prefs = loadPrefs()

  /* ------------------------------------------------------------------ 偏好 */

  function loadPrefs() {
    const fallback = { volume: 1, muted: false, rate: 1, theme: 'auto', positions: {}, entries: [] }
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}')
      const positions = raw.positions && typeof raw.positions === 'object' ? raw.positions : {}
      return {
        volume: clamp(Number(raw.volume ?? 1), 0, 1),
        muted: raw.muted === true,
        rate: RATES.includes(Number(raw.rate)) ? Number(raw.rate) : 1,
        theme: ['auto', 'dark', 'light'].includes(raw.theme) ? raw.theme : 'auto',
        positions,
        entries: Array.isArray(raw.entries)
          ? raw.entries.filter((item) => item && typeof item.url === 'string' && !item.url.startsWith('blob:')).slice(0, 50)
          : fallback.entries,
      }
    } catch {
      return fallback
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        volume: prefs.volume,
        muted: prefs.muted,
        rate: prefs.rate,
        theme: prefs.theme,
        positions: prefs.positions,
        entries: state.entries
          .filter((entry) => !entry.url.startsWith('blob:'))
          .map((entry) => ({
            url: entry.url,
            title: entry.title,
            license: entry.license,
            credit: entry.credit,
            altUrl: entry.altUrl,
          }))
          .slice(0, 50),
      }))
    } catch {
      /* 隐私模式下 localStorage 可能不可写，忽略即可。 */
    }
  }

  function readPexelsKey() {
    try {
      return (localStorage.getItem(PEXELS_KEY_STORE) || '').trim()
    } catch {
      return ''
    }
  }

  /* ------------------------------------------------------------------ 提示 */

  function toast(message, ms = 2400) {
    el.toast.textContent = message
    el.toast.classList.add('is-visible')
    clearTimeout(state.toastTimer)
    state.toastTimer = setTimeout(() => el.toast.classList.remove('is-visible'), ms)
  }

  function showError(title, detail) {
    el.errorTitle.textContent = title
    el.errorText.textContent = detail
    el.errorBox.hidden = false
    el.spinner.hidden = true
  }

  function hideError() {
    el.errorBox.hidden = true
  }

  /* ------------------------------------------------------------------ 主题 */

  function effectiveTheme() {
    if (prefs.theme !== 'auto') return prefs.theme
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  }

  function applyTheme() {
    const root = document.documentElement
    if (prefs.theme === 'auto') root.removeAttribute('data-theme')
    else root.setAttribute('data-theme', prefs.theme)
    const dark = effectiveTheme() === 'dark'
    el.themeUse.setAttribute('href', dark ? '#i-sun' : '#i-moon')
    el.themeToggle.setAttribute('aria-label', dark ? '切换到浅色主题' : '切换到深色主题')
  }

  /* ------------------------------------------------------------------ 列表 */

  function guessTitle(url) {
    try {
      const name = decodeURIComponent(new URL(url, location.href).pathname.split('/').filter(Boolean).pop() || '')
      return name || '未命名视频'
    } catch {
      return '未命名视频'
    }
  }

  function renderSamples() {
    el.samples.textContent = ''
    SAMPLES.forEach((sample) => {
      const item = document.createElement('li')
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'item'

      const title = document.createElement('span')
      title.className = 'item__title'
      title.textContent = sample.title

      const meta = document.createElement('span')
      meta.className = 'item__url'
      meta.textContent = `${sample.license} · ${sample.credit}`

      button.append(title, meta)
      button.addEventListener('click', () => addEntry({ ...sample }))
      item.append(button)
      el.samples.append(item)
    })
  }

  /* ------------------------------------------------------------ 公开视频源 */

  function selectProvider(provider) {
    state.provider = provider
    const pexels = provider === 'pexels'
    el.provNasa.classList.toggle('btn--primary', !pexels)
    el.provPexels.classList.toggle('btn--primary', pexels)
    el.provNasa.setAttribute('aria-pressed', String(!pexels))
    el.provPexels.setAttribute('aria-pressed', String(pexels))
    el.pexelsKeyRow.hidden = !pexels
    el.sourceQuery.placeholder = pexels ? '搜索：城市 / 海洋 / 森林 / 机器 …' : '搜索：apollo / mars / launch …'
    el.sourceList.textContent = ''
    if (pexels) {
      el.pexelsKey.value = readPexelsKey()
      el.sourceHint.textContent = readPexelsKey()
        ? 'Pexels：输入关键词搜索免费素材视频。'
        : 'Pexels 需要免费 API Key：到 pexels.com/api 申请后填到下面，只保存在本机浏览器。'
    } else {
      el.sourceHint.textContent = 'NASA：公共领域视频，搜索后点击即播。'
    }
  }

  function sourceQuery() {
    return (el.sourceQuery.value || '').trim()
  }

  function runSearch(term) {
    const query = (typeof term === 'string' ? term : sourceQuery()) || (state.provider === 'pexels' ? 'nature' : 'apollo')
    return state.provider === 'pexels' ? searchPexels(query) : searchNasa(query)
  }

  function renderSourceList(items, query, providerName) {
    el.sourceList.textContent = ''
    if (items.length === 0) {
      el.sourceHint.textContent = `没搜到「${query}」的视频，换个关键词试试。`
      return
    }
    items.forEach((item) => {
      const listItem = document.createElement('li')
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'item'

      const title = document.createElement('span')
      title.className = 'item__title'
      title.textContent = item.title

      const meta = document.createElement('span')
      meta.className = 'item__url'
      meta.textContent = item.meta

      button.append(title, meta)
      button.addEventListener('click', item.play)
      listItem.append(button)
      el.sourceList.append(listItem)
    })
    el.sourceHint.textContent = `${providerName}：「${query}」找到 ${items.length} 条，点击即播。`
  }

  async function searchNasa(term) {
    el.sourceHint.textContent = `正在 NASA 影像库里搜索「${term}」…`
    try {
      const response = await fetch(`${NASA_API}?media_type=video&page_size=12&q=${encodeURIComponent(term)}`)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = await response.json()
      const raw = (data.collection && data.collection.items) || []
      const items = raw
        .filter((item) => item && item.data && item.data[0] && item.data[0].nasa_id)
        .map((item) => {
          const info = item.data[0]
          const date = typeof info.date_created === 'string' ? info.date_created.slice(0, 10) : ''
          return {
            title: info.title || info.nasa_id,
            meta: [date, 'NASA · 公共领域'].filter(Boolean).join(' · '),
            play: () => playNasa(info.nasa_id, info.title || info.nasa_id),
          }
        })
      renderSourceList(items, term, 'NASA')
    } catch (error) {
      el.sourceList.textContent = ''
      el.sourceHint.textContent = `NASA 搜索失败：${error.message}。需要联网，部分网络环境访问不到。`
    }
  }

  async function searchPexels(term) {
    const key = readPexelsKey()
    if (!key) {
      el.sourceList.textContent = ''
      el.sourceHint.textContent = '先填 Pexels API Key：到 pexels.com/api 免费申请，粘贴到上面的输入框。'
      return
    }
    el.sourceHint.textContent = `正在 Pexels 里搜索「${term}」…`
    try {
      const response = await fetch(`${PEXELS_API}?query=${encodeURIComponent(term)}&per_page=12&orientation=landscape`, {
        headers: { Authorization: key },
      })
      if (response.status === 401) {
        el.sourceHint.textContent = 'Pexels 拒绝了请求：API Key 无效或已过期，请重新申请并保存。'
        return
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = await response.json()
      const items = (data.videos || []).map((video) => {
        const title = (video.alt || `Pexels 视频 #${video.id}`).slice(0, 120)
        const author = video.user && video.user.name ? video.user.name : 'Pexels'
        return {
          title,
          meta: `Pexels License · ${author}`,
          play: () => playPexels(video, title, author),
        }
      })
      renderSourceList(items, term, 'Pexels')
    } catch (error) {
      el.sourceList.textContent = ''
      el.sourceHint.textContent = `Pexels 搜索失败：${error.message}。`
    }
  }

  function playNasa(id, title) {
    const base = `${NASA_ASSETS}/${encodeURIComponent(id)}/${encodeURIComponent(id)}`
    addEntry({
      title,
      url: `${base}~preview.mp4`,
      altUrl: `${base}~orig.mp4`,
      license: 'NASA 公共领域',
      credit: 'images.nasa.gov',
    })
  }

  function pickPexelsFile(video) {
    const files = (video.video_files || []).filter((file) => (
      file && typeof file.link === 'string' && (file.file_type === 'video/mp4' || /\.mp4(\?|$)/i.test(file.link))
    ))
    if (files.length === 0) return undefined
    const byWidth = files.slice().sort((a, b) => (a.width || 0) - (b.width || 0))
    const preferred = byWidth.find((file) => (file.width || 0) >= 1280) || byWidth[byWidth.length - 1]
    return preferred.link
  }

  function playPexels(video, title, author) {
    const url = pickPexelsFile(video)
    if (!url) {
      toast('这条素材没有可直接播放的 MP4')
      return
    }
    addEntry({
      title,
      url,
      license: 'Pexels License',
      credit: `Pexels · ${author}`,
    })
  }

  function renderPlaylist() {
    el.playlist.textContent = ''
    state.entries.forEach((entry, index) => {
      const item = document.createElement('li')

      const select = document.createElement('button')
      select.type = 'button'
      select.className = 'item'
      select.setAttribute('aria-current', String(index === state.index))
      const title = document.createElement('span')
      title.className = 'item__title'
      title.textContent = entry.title
      const source = document.createElement('span')
      source.className = 'item__url'
      source.textContent = entry.url.startsWith('blob:') ? '本地文件' : entry.url
      select.append(title, source)
      select.addEventListener('click', () => playIndex(index))

      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'btn btn--icon remove'
      remove.title = '移除'
      remove.setAttribute('aria-label', `移除 ${entry.title}`)
      remove.innerHTML = '<svg class="icon"><use href="#i-close"/></svg>'
      remove.addEventListener('click', (event) => {
        event.stopPropagation()
        removeEntry(index)
      })

      item.append(select, remove)
      el.playlist.append(item)
    })

    el.count.textContent = state.entries.length > 0 ? `(${state.entries.length})` : ''
    el.prevBtn.disabled = state.index <= 0
    el.nextBtn.disabled = state.index < 0 || state.index >= state.entries.length - 1
    el.clearList.disabled = state.entries.length === 0
  }

  function addEntry(input, { autoplay = true } = {}) {
    const source = typeof input === 'string' ? { url: input } : input
    const url = (source.url || '').trim()
    if (!url) return
    const existing = state.entries.findIndex((entry) => entry.url === url)
    if (existing >= 0) {
      if (autoplay) playIndex(existing)
      else toast('这个视频已经在列表里了')
      return
    }
    state.entries.push({
      url,
      title: (source.title || guessTitle(url)).slice(0, 120),
      license: source.license,
      credit: source.credit,
      altUrl: source.altUrl,
      usedAlt: false,
      subs: [],
    })
    renderPlaylist()
    savePrefs()
    if (autoplay) playIndex(state.entries.length - 1)
  }

  function removeEntry(index) {
    const [entry] = state.entries.splice(index, 1)
    if (entry && entry.url.startsWith('blob:')) revokeObjectUrl(entry.url)
    if (index < state.index) state.index -= 1
    else if (index === state.index) {
      state.index = -1
      destroyHls()
      el.video.removeAttribute('src')
      el.video.load()
      el.nowTitle.textContent = '还没有载入视频'
      el.nowSource.textContent = '粘贴一个 .mp4 / .m3u8 地址，或者把本地文件拖进来。'
      clearTracks()
    }
    renderPlaylist()
    savePrefs()
  }

  function clearPlaylist() {
    state.entries.forEach((entry) => {
      if (entry.url.startsWith('blob:')) revokeObjectUrl(entry.url)
    })
    state.entries = []
    state.index = -1
    destroyHls()
    el.video.removeAttribute('src')
    el.video.load()
    clearTracks()
    renderPlaylist()
    savePrefs()
    toast('列表已清空')
  }

  /* ------------------------------------------------------------------ 播放 */

  function revokeObjectUrl(url) {
    try {
      URL.revokeObjectURL(url)
    } catch {
      /* 忽略 */
    }
    state.objectUrls.delete(url)
  }

  function destroyHls() {
    if (state.hls) {
      state.hls.destroy()
      state.hls = null
    }
  }

  function playIndex(index) {
    const entry = state.entries[index]
    if (!entry) return
    state.index = index
    renderPlaylist()
    loadEntry(entry)
  }

  function loadEntry(entry) {
    destroyHls()
    hideError()
    clearTracks()
    el.quality.hidden = true
    el.quality.textContent = ''
    el.nowTitle.textContent = entry.title
    entry.usedAlt = false

    const parts = [entry.url.startsWith('blob:') ? '本地文件' : entry.url]
    if (entry.license) parts.push(entry.license)
    if (entry.credit) parts.push(entry.credit)
    el.nowSource.textContent = parts.join(' · ')

    state.pendingSeek = Number(prefs.positions[entry.url] ?? 0)
    state.subtitleMode = -1

    const isHls = /\.m3u8(\?|#|$)/i.test(entry.url)
    const nativeHls = el.video.canPlayType('application/vnd.apple.mpegurl') !== ''

    el.spinner.hidden = false
    el.video.removeAttribute('src')
    el.video.load()

    if (isHls && !nativeHls && window.Hls && window.Hls.isSupported()) {
      const hls = new window.Hls({ enableWorker: true })
      state.hls = hls
      hls.on(window.Hls.Events.MEDIA_ATTACHED, () => hls.loadSource(entry.url))
      hls.on(window.Hls.Events.MANIFEST_PARSED, (_event, data) => {
        buildQualityOptions(data.levels || [])
        void startPlayback()
      })
      hls.on(window.Hls.Events.LEVEL_SWITCHED, (_event, data) => {
        if (el.quality.value === '-1') {
          const level = hls.levels?.[data.level]
          toast(`自动画质：${level?.height ? `${level.height}p` : '加载中'}`, 1400)
        }
      })
      hls.on(window.Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) {
          showError('HLS 加载失败', '网络错误或跨域被拦截：确认地址带 CORS 头（Access-Control-Allow-Origin），或在同源服务器上托管。')
          hls.startLoad()
        } else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError()
        } else {
          showError('HLS 播放失败', String(data.details || data.type))
          destroyHls()
        }
      })
      hls.attachMedia(el.video)
    } else {
      el.video.src = entry.url
      void startPlayback()
    }
  }

  async function startPlayback() {
    try {
      await el.video.play()
    } catch {
      el.spinner.hidden = true
      showBigPlay()
    }
  }

  function showBigPlay() {
    el.bigPlay.hidden = false
    el.bigPlay.setAttribute('aria-label', '播放')
  }

  function hideBigPlay() {
    el.bigPlay.hidden = true
  }

  function togglePlay() {
    if (el.video.paused || el.video.ended) {
      void startPlayback()
    } else {
      el.video.pause()
    }
  }

  function seekBy(seconds) {
    if (!Number.isFinite(el.video.duration)) return
    el.video.currentTime = clamp(el.video.currentTime + seconds, 0, el.video.duration)
    bumpActivity()
  }

  function seekToRatio(ratio) {
    if (!Number.isFinite(el.video.duration)) return
    el.video.currentTime = clamp(ratio, 0, 1) * el.video.duration
    bumpActivity()
  }

  /* ------------------------------------------------------------------ 进度 */

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
    const total = Math.floor(seconds)
    const h = Math.floor(total / 3600)
    const m = Math.floor((total % 3600) / 60)
    const s = total % 60
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
  }

  function syncProgress() {
    const duration = el.video.duration
    const ratio = Number.isFinite(duration) && duration > 0 ? el.video.currentTime / duration : 0
    el.seek.value = String(Math.round(ratio * 1000))
    el.seek.style.setProperty('--progress', `${(ratio * 100).toFixed(2)}%`)
    el.timeLabel.textContent = `${formatTime(el.video.currentTime)} / ${formatTime(duration)}`
    savePosition()
  }

  function savePosition(force = false) {
    if (state.index < 0) return
    const entry = state.entries[state.index]
    if (!entry || entry.url.startsWith('blob:')) return
    const now = Date.now()
    if (!force && now - state.lastSaveAt < 4000) return
    state.lastSaveAt = now
    const position = el.video.currentTime
    if (!Number.isFinite(position) || position < 5) return
    prefs.positions[entry.url] = Math.round(position)
    const keys = Object.keys(prefs.positions)
    if (keys.length > 30) delete prefs.positions[keys[0]]
    savePrefs()
  }

  /* ------------------------------------------------------------------ 字幕 */

  function addTrack(url, label, objectUrl = false) {
    if (objectUrl) state.objectUrls.add(url)
    const track = document.createElement('track')
    track.kind = 'subtitles'
    track.label = label
    track.srclang = /[\u4e00-\u9fa5]/.test(label) ? 'zh' : 'en'
    track.src = url
    el.video.append(track)
    state.tracks.push({ element: track, label, url })
    renderSubtitleOptions()
    toast(`已加载字幕：${label}`)
  }

  function clearTracks() {
    state.tracks.forEach(({ element, url }) => {
      element.remove()
      if (url.startsWith('blob:')) revokeObjectUrl(url)
    })
    state.tracks = []
    state.subtitleMode = -1
    renderSubtitleOptions()
  }

  function renderSubtitleOptions() {
    el.subtitle.textContent = ''
    const off = document.createElement('option')
    off.value = '-1'
    off.textContent = '字幕：关'
    el.subtitle.append(off)
    state.tracks.forEach((track, index) => {
      const option = document.createElement('option')
      option.value = String(index)
      option.textContent = track.label
      el.subtitle.append(option)
    })
    el.subtitle.value = String(state.subtitleMode)
  }

  function setSubtitleMode(index) {
    state.subtitleMode = index
    state.tracks.forEach((track, i) => {
      const textTrack = track.element.track
      if (textTrack) textTrack.mode = i === index ? 'showing' : 'disabled'
    })
    el.subtitle.value = String(index)
  }

  function addSubtitleFile(file) {
    const url = URL.createObjectURL(file)
    addTrack(url, file.name.replace(/\.vtt$/i, ''), true)
    setSubtitleMode(state.tracks.length - 1)
  }

  function addSubtitleUrl(rawUrl) {
    const url = rawUrl.trim()
    if (!url) return
    addTrack(url, guessTitle(url).replace(/\.vtt$/i, ''))
    setSubtitleMode(state.tracks.length - 1)
  }

  /* ------------------------------------------------------------------ 画质 */

  function buildQualityOptions(levels) {
    el.quality.textContent = ''
    if (!levels.length) {
      el.quality.hidden = true
      return
    }
    const auto = document.createElement('option')
    auto.value = '-1'
    auto.textContent = '自动'
    el.quality.append(auto)
    levels.forEach((level, index) => {
      const option = document.createElement('option')
      option.value = String(index)
      option.textContent = level.height ? `${level.height}p` : `${Math.round((level.bitrate || 0) / 1000)} kbps`
      el.quality.append(option)
    })
    el.quality.value = '-1'
    el.quality.hidden = false
  }

  /* ------------------------------------------------------------------ 全屏 / 画中画 */

  async function toggleFullscreen() {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {})
      return
    }
    const target = el.player
    if (target.requestFullscreen) {
      await target.requestFullscreen().catch(() => {})
      return
    }
    if (typeof el.video.webkitEnterFullscreen === 'function') el.video.webkitEnterFullscreen()
  }

  async function togglePictureInPicture() {
    if (!document.pictureInPictureEnabled) return
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture()
      else await el.video.requestPictureInPicture()
    } catch {
      toast('当前视频不支持画中画')
    }
  }

  /* ------------------------------------------------------------------ 交互 */

  function bumpActivity() {
    el.player.classList.remove('is-idle')
    clearTimeout(state.idleTimer)
    if (!el.video.paused) {
      state.idleTimer = setTimeout(() => el.player.classList.add('is-idle'), 2800)
    }
  }

  function applyVolume() {
    el.video.volume = prefs.volume
    el.video.muted = prefs.muted
    el.volume.value = String(prefs.volume)
    el.volume.style.setProperty('--volume', `${(prefs.volume * 100).toFixed(0)}%`)
    const muted = prefs.muted || prefs.volume === 0
    el.muteUse.setAttribute('href', muted ? '#i-mute' : '#i-volume')
    el.muteBtn.setAttribute('aria-label', muted ? '取消静音' : '静音')
  }

  function toggleMute() {
    prefs.muted = !prefs.muted
    if (!prefs.muted && prefs.volume === 0) prefs.volume = 0.6
    applyVolume()
    savePrefs()
  }

  function handleFiles(files) {
    for (const file of files) {
      const name = file.name || ''
      if (/\.vtt$/i.test(name) || file.type === 'text/vtt') {
        addSubtitleFile(file)
        continue
      }
      if (file.type.startsWith('video/') || /\.(mp4|webm|ogv|ogg|m3u8|mpd|mov|mkv)$/i.test(name)) {
        const url = URL.createObjectURL(file)
        state.objectUrls.add(url)
        addEntry({ url, title: name })
        continue
      }
      toast(`跳过不支持的文件：${name}`)
    }
  }

  /* ------------------------------------------------------------------ 事件绑定 */

  function bindEvents() {
    el.playPause.addEventListener('click', togglePlay)
    el.bigPlay.addEventListener('click', () => {
      hideBigPlay()
      void startPlayback()
    })
    el.prevBtn.addEventListener('click', () => playIndex(state.index - 1))
    el.nextBtn.addEventListener('click', () => playIndex(state.index + 1))
    el.muteBtn.addEventListener('click', toggleMute)
    el.fsBtn.addEventListener('click', () => void toggleFullscreen())
    el.pipBtn.addEventListener('click', () => void togglePictureInPicture())

    el.volume.addEventListener('input', () => {
      prefs.volume = clamp(Number(el.volume.value), 0, 1)
      prefs.muted = prefs.volume === 0
      applyVolume()
      savePrefs()
    })

    el.seek.addEventListener('input', () => {
      if (!Number.isFinite(el.video.duration)) return
      el.video.currentTime = (Number(el.seek.value) / 1000) * el.video.duration
      el.seek.style.setProperty('--progress', `${(Number(el.seek.value) / 10).toFixed(2)}%`)
    })
    el.seek.addEventListener('change', () => savePosition(true))

    el.rate.addEventListener('change', () => {
      prefs.rate = Number(el.rate.value) || 1
      el.video.playbackRate = prefs.rate
      savePrefs()
    })

    el.quality.addEventListener('change', () => {
      if (!state.hls) return
      const level = Number(el.quality.value)
      state.hls.currentLevel = level
      if (level === -1) toast('已切换到自动画质', 1500)
    })

    el.subtitle.addEventListener('change', () => setSubtitleMode(Number(el.subtitle.value)))

    el.video.addEventListener('click', () => {
      // 控制条隐藏时，第一次点击只负责把控制条叫回来，避免误触暂停。
      if (el.player.classList.contains('is-idle')) {
        bumpActivity()
        return
      }
      togglePlay()
    })
    el.video.addEventListener('dblclick', () => void toggleFullscreen())
    el.video.addEventListener('play', () => {
      el.playUse.setAttribute('href', '#i-pause')
      el.playPause.setAttribute('aria-label', '暂停')
      hideBigPlay()
      bumpActivity()
    })
    el.video.addEventListener('pause', () => {
      el.playUse.setAttribute('href', '#i-play')
      el.playPause.setAttribute('aria-label', '播放')
      el.player.classList.remove('is-idle')
      showBigPlay()
    })
    el.video.addEventListener('waiting', () => { el.spinner.hidden = false })
    el.video.addEventListener('playing', () => { el.spinner.hidden = true })
    el.video.addEventListener('canplay', () => { el.spinner.hidden = true })
    el.video.addEventListener('timeupdate', syncProgress)
    el.video.addEventListener('durationchange', syncProgress)
    el.video.addEventListener('volumechange', applyVolume)
    el.video.addEventListener('ratechange', () => {
      el.rate.value = String(el.video.playbackRate)
    })

    el.video.addEventListener('loadedmetadata', () => {
      el.spinner.hidden = true
      if (state.pendingSeek > 5 && state.pendingSeek < el.video.duration - 5) {
        el.video.currentTime = state.pendingSeek
        toast(`从上次位置继续：${formatTime(state.pendingSeek)}`)
      }
      state.pendingSeek = 0
      el.video.playbackRate = prefs.rate
      el.rate.value = String(prefs.rate)
      syncProgress()
    })

    el.video.addEventListener('ended', () => {
      savePosition(true)
      if (state.index >= 0 && state.index < state.entries.length - 1) {
        playIndex(state.index + 1)
      } else {
        showBigPlay()
      }
    })

    el.video.addEventListener('error', () => {
      const entry = state.entries[state.index]
      // NASA 片库优先试压缩版，失败时自动回退到原片。
      if (entry && entry.altUrl && entry.usedAlt !== true) {
        entry.usedAlt = true
        el.video.src = entry.altUrl
        void startPlayback()
        return
      }
      const codes = {
        1: '播放被中止。',
        2: '网络错误，视频没有加载下来。',
        3: '解码失败：文件可能损坏，或者编码方式不受支持。',
        4: '这个格式当前浏览器不支持。优先试 MP4（H.264 + AAC）或 HLS。',
      }
      const code = el.video.error && el.video.error.code
      showError('播放失败', codes[code] || '未知错误。如果是远程地址，检查它是否允许跨域访问。')
    })

    document.addEventListener('fullscreenchange', () => {
      el.fsUse.setAttribute('href', document.fullscreenElement ? '#i-exit-full' : '#i-full')
    })

    el.player.addEventListener('pointermove', bumpActivity)
    el.player.addEventListener('pointerdown', bumpActivity)
    el.player.addEventListener('touchstart', bumpActivity, { passive: true })
    el.player.addEventListener('pointerleave', () => {
      if (!el.video.paused) el.player.classList.add('is-idle')
    })

    el.urlForm.addEventListener('submit', (event) => {
      event.preventDefault()
      const value = el.urlInput.value.trim()
      if (!value) return
      addEntry({ url: value })
      el.urlInput.value = ''
    })

    el.provNasa.addEventListener('click', () => selectProvider('nasa'))
    el.provPexels.addEventListener('click', () => selectProvider('pexels'))
    el.sourceForm.addEventListener('submit', (event) => {
      event.preventDefault()
      void runSearch(sourceQuery())
    })
    el.pexelsKeySave.addEventListener('click', () => {
      const key = (el.pexelsKey.value || '').trim()
      try {
        if (key) localStorage.setItem(PEXELS_KEY_STORE, key)
        else localStorage.removeItem(PEXELS_KEY_STORE)
      } catch {
        /* 隐私模式下写入失败 */
      }
      toast(key ? 'Pexels API Key 已保存到本机' : '已清除 Pexels API Key')
      if (key) void runSearch(sourceQuery())
      else el.sourceHint.textContent = 'Pexels 需要免费 API Key：到 pexels.com/api 申请后填到这里。'
    })

    el.fileInput.addEventListener('change', () => {
      if (el.fileInput.files) handleFiles([...el.fileInput.files])
      el.fileInput.value = ''
    })

    el.subFile.addEventListener('change', () => {
      const file = el.subFile.files && el.subFile.files[0]
      if (file) addSubtitleFile(file)
      el.subFile.value = ''
    })

    el.subForm.addEventListener('submit', (event) => {
      event.preventDefault()
      addSubtitleUrl(el.subUrl.value)
      el.subUrl.value = ''
    })

    el.clearList.addEventListener('click', clearPlaylist)
    el.themeToggle.addEventListener('click', () => {
      prefs.theme = effectiveTheme() === 'dark' ? 'light' : 'dark'
      applyTheme()
      savePrefs()
    })

    window.addEventListener('dragover', (event) => {
      event.preventDefault()
    })
    window.addEventListener('drop', (event) => {
      event.preventDefault()
      if (event.dataTransfer && event.dataTransfer.files.length > 0) handleFiles([...event.dataTransfer.files])
    })

    document.addEventListener('keydown', onKeydown)
    window.addEventListener('beforeunload', () => savePosition(true))
  }

  function onKeydown(event) {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const tag = (event.target && event.target.tagName ? event.target.tagName : '').toLowerCase()
    if (['input', 'select', 'textarea', 'button', 'a'].includes(tag)) return
    if (event.target && event.target.isContentEditable) return

    const key = event.key
    switch (key) {
      case ' ':
      case 'Spacebar':
      case 'k':
      case 'K':
        event.preventDefault()
        togglePlay()
        break
      case 'ArrowLeft':
        event.preventDefault()
        seekBy(-5)
        break
      case 'ArrowRight':
        event.preventDefault()
        seekBy(5)
        break
      case 'j':
      case 'J':
        seekBy(-10)
        break
      case 'l':
      case 'L':
        seekBy(10)
        break
      case 'ArrowUp':
        event.preventDefault()
        prefs.volume = clamp(prefs.volume + 0.05, 0, 1)
        prefs.muted = false
        applyVolume()
        savePrefs()
        break
      case 'ArrowDown':
        event.preventDefault()
        prefs.volume = clamp(prefs.volume - 0.05, 0, 1)
        applyVolume()
        savePrefs()
        break
      case 'm':
      case 'M':
        toggleMute()
        break
      case 'f':
      case 'F':
        void toggleFullscreen()
        break
      case 'c':
      case 'C': {
        const next = state.subtitleMode + 1 >= state.tracks.length ? -1 : state.subtitleMode + 1
        setSubtitleMode(next)
        break
      }
      case 'p':
      case 'P':
        void togglePictureInPicture()
        break
      case 'Home':
        seekToRatio(0)
        break
      case 'End':
        seekToRatio(1)
        break
      default:
        if (/^[0-9]$/.test(key)) seekToRatio(Number(key) / 10)
    }
  }

  /* ------------------------------------------------------------------ 启动 */

  function init() {
    RATES.forEach((rate) => {
      const option = document.createElement('option')
      option.value = String(rate)
      option.textContent = `${rate}×`
      el.rate.append(option)
    })
    el.rate.value = String(prefs.rate)

    if (!document.pictureInPictureEnabled) el.pipBtn.hidden = true

    applyTheme()
    applyVolume()
    bindEvents()
    renderSamples()
    renderSubtitleOptions()
    selectProvider('nasa')

    prefs.entries.forEach((entry) => addEntry(entry, { autoplay: false }))
    renderPlaylist()

    void runSearch('apollo')

    const params = new URLSearchParams(location.search)
    const shared = params.get('url') || params.get('src') || decodeURIComponent(location.hash.replace(/^#/, ''))
    if (shared) {
      addEntry({ url: shared })
    } else if (state.entries.length > 0) {
      playIndex(0)
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init)
  else init()
})()
