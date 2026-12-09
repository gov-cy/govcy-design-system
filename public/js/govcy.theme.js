/*!
 * gov.cy UDS v3.3.0
 */
// eslint-disable-next-line no-unused-vars
let govcyTheme = (function () {
  /* global GOVCY */
  const PREFERENCES = ['light', 'dark', 'system']
  const SERVICE_DOMAIN = 'service.gov.cy'
  const DEFAULTS = {
    cookieName: 'govcy-theme',
    cookieDomain: 'auto',
    cookieMaxAgeDays: 365
  }

  /** Standalone theme manager; not included in the main UDS bundle. */
  function createTheme(browser, document) {
    let config = { ...DEFAULTS }
    let localTheme = null
    let transientPreference = null
    let resolvedTheme = 'light'
    let media = null
    let listening = false
    const isPreference = (value) => PREFERENCES.includes(value)
    const isLocalTheme = (value) =>
      value === null || value === 'light' || value === 'dark'

    // Auto activation is restricted independently of cookie scoping.
    function isEnabled() {
      if (config.cookieDomain !== 'auto') return true
      const host = browser.location.hostname.toLowerCase()
      return (
        ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host) ||
        host === SERVICE_DOMAIN ||
        host.endsWith(`.${SERVICE_DOMAIN}`)
      )
    }

    function getResolvedTheme() {
      if (isEnabled()) return resolvedTheme
      // On unsupported hosts the module does not own or change the root attribute.
      return document.documentElement.getAttribute('data-bs-theme') === 'dark'
        ? 'dark'
        : 'light'
    }

    // Storage is independent of theme resolution and application.
    function getPreference() {
      if (!isEnabled()) return null
      try {
        const prefix = `${config.cookieName}=`
        const cookie = document.cookie
          .split(';')
          .map((part) => part.trim())
          .find((part) => part.startsWith(prefix))
        const value = cookie && decodeURIComponent(cookie.slice(prefix.length))
        return isPreference(value) ? value : null
      } catch {
        return null
      }
    }

    function cookieDomain() {
      const host = browser.location.hostname.toLowerCase()
      const requested = config.cookieDomain
      if (requested === null || requested === '') return null
      if (requested === 'auto') {
        return host === SERVICE_DOMAIN || host.endsWith(`.${SERVICE_DOMAIN}`)
          ? SERVICE_DOMAIN
          : null
      }
      const candidate = requested.replace(/^\./, '').toLowerCase()
      // Unrelated domains and broad government domains must not be used.
      if (
        !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(candidate) ||
        candidate === 'gov.cy' ||
        candidate === 'localhost' ||
        !(host === candidate || host.endsWith(`.${candidate}`))
      )
        return null
      return candidate
    }

    function savePreference(value) {
      if (!isEnabled()) return false
      const parts = [
        `${config.cookieName}=${encodeURIComponent(value)}`,
        'Path=/',
        'SameSite=Lax',
        `Max-Age=${Math.round(config.cookieMaxAgeDays * 86400)}`
      ]
      const domain = cookieDomain()
      if (domain) parts.push(`Domain=${domain}`)
      if (browser.location.protocol === 'https:') parts.push('Secure')
      try {
        document.cookie = parts.join('; ')
        return getPreference() === value
      } catch {
        return false
      }
    }

    function getMedia() {
      if (!media && typeof browser.matchMedia === 'function') {
        try {
          media = browser.matchMedia('(prefers-color-scheme: dark)')
        } catch {
          // An unavailable system preference resolves to Light.
        }
      }
      return media
    }

    function applyTheme() {
      if (!isEnabled()) return getResolvedTheme()
      const preference =
        localTheme || transientPreference || getPreference() || 'light'
      resolvedTheme =
        preference === 'system'
          ? getMedia()?.matches
            ? 'dark'
            : 'light'
          : preference
      document.documentElement.setAttribute('data-bs-theme', resolvedTheme)
      return resolvedTheme
    }

    function onSystemChange() {
      if (
        isEnabled() &&
        !localTheme &&
        (transientPreference || getPreference()) === 'system'
      ) {
        applyTheme()
      }
    }

    function registerSystemListener() {
      if (!isEnabled()) {
        if (media && listening) {
          try {
            if (typeof media.removeEventListener === 'function') {
              media.removeEventListener('change', onSystemChange)
            } else if (typeof media.removeListener === 'function') {
              media.removeListener(onSystemChange)
            }
          } catch {
            // The callback also checks activation if removal is unavailable.
          }
        }
        media = null
        listening = false
        return
      }
      const query = getMedia()
      if (!query || listening) return
      try {
        if (typeof query.addEventListener === 'function') {
          query.addEventListener('change', onSystemChange)
          listening = true
        } else if (typeof query.addListener === 'function') {
          query.addListener(onSystemChange)
          listening = true
        }
      } catch {
        // Theme application must still work without media-query events.
      }
    }

    function init(options = {}) {
      if (!options || typeof options !== 'object' || Array.isArray(options)) {
        throw new TypeError('Theme options must be an object.')
      }
      const next = { ...config }
      for (const key of Object.keys(DEFAULTS)) {
        if (Object.prototype.hasOwnProperty.call(options, key))
          next[key] = options[key]
      }
      if (
        typeof next.cookieName !== 'string' ||
        !/^[a-zA-Z0-9_-]+$/.test(next.cookieName)
      ) {
        throw new TypeError(
          'cookieName must contain only letters, numbers, underscores or hyphens.'
        )
      }
      if (next.cookieDomain !== null && typeof next.cookieDomain !== 'string') {
        throw new TypeError(
          'cookieDomain must be auto, a domain string, or null.'
        )
      }
      if (
        !Number.isFinite(next.cookieMaxAgeDays) ||
        next.cookieMaxAgeDays < 1 / 86400 ||
        next.cookieMaxAgeDays > 3650
      ) {
        throw new TypeError(
          'cookieMaxAgeDays must be between one second and ten years.'
        )
      }
      const hasLocal = Object.prototype.hasOwnProperty.call(
        options,
        'localTheme'
      )
      if (hasLocal && !isLocalTheme(options.localTheme)) {
        throw new TypeError('localTheme must be light, dark, or null.')
      }
      if (
        next.cookieName !== config.cookieName ||
        next.cookieDomain !== config.cookieDomain
      ) {
        transientPreference = null
      }
      config = next
      if (hasLocal) localTheme = options.localTheme
      registerSystemListener()
      return applyTheme()
    }

    return {
      init,
      getPreference,
      getResolvedTheme,
      setPreference(preference) {
        if (!isPreference(preference)) {
          throw new TypeError(
            'Theme preference must be light, dark, or system.'
          )
        }
        if (!isEnabled()) return false
        const saved = savePreference(preference)
        transientPreference = saved ? null : preference
        registerSystemListener()
        applyTheme()
        return saved
      },
      setLocalTheme(theme) {
        if (!isLocalTheme(theme)) {
          throw new TypeError('Local theme must be light, dark, or null.')
        }
        if (!isEnabled()) return getResolvedTheme()
        localTheme = theme
        registerSystemListener()
        return applyTheme()
      }
    }
  }

  // Reuse an existing standalone runtime without resetting its local overrides.
  const Theme = window.govcyTheme || createTheme(window, document)
  if (!window.govcyTheme) {
    window.govcyTheme = Theme
    Theme.init(window.govcyThemeConfig || {})
  }

  // The main bundle stays independent. Attach this standalone API when it exists.
  function attachToUDS() {
    try {
      if (typeof GOVCY !== 'undefined' && GOVCY) {
        GOVCY.Theme = Theme
      }
    } catch {
      // GOVCY may still be in its global lexical initialization phase.
    }
  }

  attachToUDS()
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', attachToUDS, { once: true })
  }
  window.addEventListener('load', attachToUDS, { once: true })
  return Theme
})()
