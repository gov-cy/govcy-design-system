const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')

const root = path.resolve(__dirname, '../..')
const source = fs
  .readFileSync(path.join(root, 'dev/js/govcy.theme.js'), 'utf8')
  .replace(/export default Theme\s*$/, '')

function environment(options = {}) {
  const cookies = new Map(Object.entries(options.cookies || {}))
  const writes = []
  let cookieReads = 0
  const attributes = {}
  const listeners = new Set()
  const domListeners = []
  const query = { matches: !!options.dark }
  const add = (callback) => {
    listeners.add(callback)
  }
  if (options.legacy) {
    query.addListener = add
    query.removeListener = (callback) => listeners.delete(callback)
  } else
    query.addEventListener = (name, callback) => {
      assert.equal(name, 'change')
      add(callback)
    }
  if (!options.legacy)
    query.removeEventListener = (name, callback) => listeners.delete(callback)
  const document = {
    readyState: 'loading',
    documentElement: {
      getAttribute: (name) => attributes[name] || null,
      setAttribute: (name, value) => {
        attributes[name] = value
      }
    },
    addEventListener: (name, callback) => {
      domListeners.push([name, callback])
    },
    querySelectorAll: () => []
  }
  Object.defineProperty(document, 'cookie', {
    get() {
      cookieReads++
      if (options.forbidCookieRead) assert.fail('Cookie read on inactive host')
      if (options.blockRead) throw new Error('Cookie access denied')
      return [...cookies].map(([key, value]) => `${key}=${value}`).join('; ')
    },
    set(value) {
      writes.push(value)
      if (options.blockWrite) throw new Error('Cookie write denied')
      if (options.rejectWrite) return
      const pair = value.split(';')[0]
      const split = pair.indexOf('=')
      cookies.set(pair.slice(0, split), pair.slice(split + 1))
    }
  })
  const window = {
    document,
    location: {
      hostname: options.host || 'localhost',
      protocol: options.protocol || 'http:'
    },
    govcyThemeConfig: options.config,
    matchMedia: options.noMedia
      ? undefined
      : () => {
          if (options.throwMedia) throw new Error('Media unavailable')
          return query
        },
    addEventListener() {}
  }
  const context = vm.createContext({ window, document, console, navigator: {} })
  if (options.preexisting) attributes['data-bs-theme'] = options.preexisting
  return {
    context,
    window,
    document,
    writes,
    cookies,
    cookieReads: () => cookieReads,
    attributes,
    listeners,
    ready() {
      for (const [name, callback] of domListeners) {
        if (name === 'DOMContentLoaded') callback()
      }
    },
    run(code = source) {
      vm.runInContext(code, context)
      return window.govcyTheme
    },
    system(dark) {
      query.matches = dark
      for (const listener of listeners) listener({ matches: dark })
    }
  }
}

test('default is Light even with a Dark OS or preexisting root attribute; init does not write a cookie', () => {
  const e = environment({ dark: true, preexisting: 'dark' })
  const api = e.run()
  assert.equal(api.getPreference(), null)
  assert.equal(api.getResolvedTheme(), 'light')
  assert.equal(e.attributes['data-bs-theme'], 'light')
  assert.equal(e.writes.length, 0)
})

for (const preference of ['light', 'dark', 'system']) {
  for (const dark of [false, true]) {
    test(`saved ${preference}, OS ${dark ? 'Dark' : 'Light'}`, () => {
      const e = environment({ cookies: { 'govcy-theme': preference }, dark })
      const api = e.run()
      assert.equal(api.getPreference(), preference)
      assert.equal(
        api.getResolvedTheme(),
        preference === 'system' ? (dark ? 'dark' : 'light') : preference
      )
      assert.equal(e.writes.length, 0)
    })
  }
}

for (const value of ['invalid', '%E0%A4%A', 'DARK', '']) {
  test(`invalid cookie ${JSON.stringify(value)} falls back to Light`, () => {
    const api = environment({
      cookies: { 'govcy-theme': value },
      dark: true
    }).run()
    assert.equal(api.getPreference(), null)
    assert.equal(api.getResolvedTheme(), 'light')
  })
}

test('saves a one-year host-only local cookie and applies the choice', () => {
  const e = environment()
  const api = e.run()
  assert.equal(api.setPreference('dark'), true)
  assert.equal(api.getPreference(), 'dark')
  assert.equal(api.getResolvedTheme(), 'dark')
  assert.equal(
    e.writes[0],
    'govcy-theme=dark; Path=/; SameSite=Lax; Max-Age=31536000'
  )
})

test('HTTPS service subdomains share the parent-domain cookie with Secure', () => {
  const e = environment({ host: 'apply.service.gov.cy', protocol: 'https:' })
  e.run().setPreference('system')
  assert.match(e.writes[0], /Domain=service\.gov\.cy; Secure$/)
})

for (const host of [
  'service.gov.cy',
  'notservice.gov.cy',
  'www.gov.cy',
  '127.0.0.1'
]) {
  test(`automatic domain boundary: ${host}`, () => {
    const e = environment({ host })
    e.run().setPreference('light')
    if (host === 'service.gov.cy' || host === '127.0.0.1') {
      assert.equal(e.writes[0].includes('Domain='), host === 'service.gov.cy')
    } else {
      assert.equal(e.writes.length, 0)
    }
  })
}

test('supports explicit host-only, custom domain, name and lifetime', () => {
  const e = environment({
    host: 'apply.example.com',
    config: {
      cookieName: 'service-theme',
      cookieDomain: '.example.com',
      cookieMaxAgeDays: 30
    }
  })
  const api = e.run()
  api.setPreference('dark')
  assert.match(e.writes[0], /^service-theme=dark;/)
  assert.match(e.writes[0], /Max-Age=2592000; Domain=example\.com$/)
  api.init({ cookieDomain: null })
  api.setPreference('light')
  assert(!e.writes[1].includes('Domain='))
})

for (const domain of [
  'gov.cy',
  'cy',
  'evil.example',
  'example.com; Secure',
  'localhost'
]) {
  test(`unusable cookie domain falls back to host-only: ${domain}`, () => {
    const e = environment({
      host: 'apply.service.gov.cy',
      config: { cookieDomain: domain }
    })
    e.run().setPreference('dark')
    assert(!e.writes[0].includes('Domain='))
  })
}

test('local override wins, never writes, and null restores the saved choice', () => {
  const e = environment({
    cookies: { 'govcy-theme': 'dark' },
    config: { localTheme: 'light' }
  })
  const api = e.run()
  assert.equal(api.getResolvedTheme(), 'light')
  assert.equal(api.getPreference(), 'dark')
  assert.equal(e.writes.length, 0)
  api.setPreference('system')
  e.system(true)
  assert.equal(api.getResolvedTheme(), 'light')
  assert.equal(api.getPreference(), 'system')
  assert.equal(e.writes.length, 1)
  assert.equal(api.setLocalTheme(null), 'dark')
  assert.equal(e.writes.length, 1)
})

for (const legacy of [false, true]) {
  test(`system changes only affect system preference; one listener (${legacy ? 'legacy' : 'modern'})`, () => {
    const e = environment({ legacy })
    const api = e.run()
    api.init()
    api.init()
    assert.equal(e.listeners.size, 1)
    api.setPreference('system')
    e.system(true)
    assert.equal(api.getResolvedTheme(), 'dark')
    e.system(false)
    assert.equal(api.getResolvedTheme(), 'light')
    assert.equal(e.writes.length, 1)
    api.setPreference('dark')
    e.system(false)
    assert.equal(api.getResolvedTheme(), 'dark')
    api.setPreference('light')
    e.system(true)
    assert.equal(api.getResolvedTheme(), 'light')
  })
}

for (const mode of ['blockRead', 'blockWrite', 'rejectWrite']) {
  test(`unavailable cookies (${mode}) allow a transient choice without claiming persistence`, () => {
    const e = environment({ [mode]: true, dark: true })
    const api = e.run()
    assert.equal(api.getResolvedTheme(), 'light')
    assert.equal(api.setPreference('system'), false)
    assert.equal(api.getPreference(), null)
    assert.equal(api.getResolvedTheme(), 'dark')
    e.system(false)
    assert.equal(api.getResolvedTheme(), 'light')
  })
}

for (const options of [{ noMedia: true }, { throwMedia: true }]) {
  test(`unavailable matchMedia: ${JSON.stringify(options)}`, () => {
    const api = environment({
      ...options,
      cookies: { 'govcy-theme': 'system' }
    }).run()
    assert.equal(api.getResolvedTheme(), 'light')
    api.setPreference('dark')
    assert.equal(api.getResolvedTheme(), 'dark')
  })
}

test('invalid API inputs fail before changing configuration, appearance or cookies', () => {
  const e = environment()
  const api = e.run()
  for (const value of ['auto', '', undefined, null, 2])
    assert.throws(() => api.setPreference(value))
  for (const value of ['system', 'invalid', undefined])
    assert.throws(() => api.setLocalTheme(value))
  for (const value of [
    { cookieName: 'bad; name' },
    { cookieDomain: 3 },
    { cookieMaxAgeDays: 0 },
    { cookieMaxAgeDays: Infinity },
    { localTheme: 'invalid' },
    null
  ])
    assert.throws(() => api.init(value))
  assert.equal(api.getResolvedTheme(), 'light')
  assert.equal(e.writes.length, 0)
})

test('a fresh page reload reads the preference, not the previous local override', () => {
  const e = environment()
  const api = e.run()
  api.setPreference('dark')
  api.setLocalTheme('light')
  const next = environment({ cookies: Object.fromEntries(e.cookies) })
  assert.equal(next.run().getResolvedTheme(), 'dark')
})

for (const minified of [false, true]) {
  test(`built ${minified ? 'distribution' : 'development'} scripts share one runtime and retain existing component exports`, () => {
    const folder = minified ? 'dist/js' : 'public/js'
    const suffix = minified ? '.min.js' : '.js'
    const early = fs.readFileSync(
      path.join(root, folder, 'govcy.theme' + suffix),
      'utf8'
    )
    const main = fs.readFileSync(
      path.join(root, folder, 'govcy.uds' + suffix),
      'utf8'
    )
    for (const earlyFirst of [true, false]) {
      const e = environment({ cookies: { 'govcy-theme': 'dark' } })
      let first
      if (earlyFirst) {
        first = e.run(early)
        first.setLocalTheme('light')
        e.run(main)
      } else {
        e.run(main)
        assert.equal(e.window.govcyTheme, undefined)
        assert.equal(e.attributes['data-bs-theme'], undefined)
        first = e.run(early)
        first.setLocalTheme('light')
      }
      e.ready()
      const bundle = vm.runInContext('GOVCY', e.context)
      assert.equal(bundle.Theme, first)
      assert.equal(bundle.Theme.getResolvedTheme(), 'light')
      assert.equal(e.listeners.size, 1)
      for (const name of [
        'Accordion',
        'CharacterCount',
        'Collapsable',
        'DatePicker',
        'HeaderMenu',
        'MobileOTP',
        'Tab',
        'ConditionalContactToggler',
        'Share'
      ])
        assert.equal(typeof bundle[name], 'function')
    }
  })
}

for (const host of [
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
  'service.gov.cy',
  'apply.service.gov.cy',
  'nested.apply.service.gov.cy'
]) {
  test(`auto activates on ${host}`, () => {
    const e = environment({ host, cookies: { 'govcy-theme': 'dark' } })
    const api = e.run()
    assert.equal(api.getPreference(), 'dark')
    assert.equal(e.attributes['data-bs-theme'], 'dark')
    assert.equal(e.listeners.size, 1)
    assert.equal(api.setPreference('light'), true)
  })
}

for (const host of [
  'example.com',
  'www.gov.cy',
  'notservice.gov.cy',
  'service.gov.cy.evil.com',
  'localhost.example.com',
  '192.168.1.20'
]) {
  test(`auto is inactive on ${host}, even with cookie and local override`, () => {
    const e = environment({
      host,
      cookies: { 'govcy-theme': 'system' },
      dark: true,
      config: { localTheme: 'dark' },
      forbidCookieRead: true
    })
    const api = e.run()
    assert.equal(api.getPreference(), null)
    assert.equal(e.attributes['data-bs-theme'], undefined)
    assert.equal(api.setPreference('dark'), false)
    api.setLocalTheme('dark')
    e.system(true)
    assert.equal(e.attributes['data-bs-theme'], undefined)
    assert.equal(e.listeners.size, 0)
    assert.equal(e.writes.length, 0)
    assert.equal(e.cookieReads(), 0)
  })
}

test('unsupported auto host preserves a manually authored Dark attribute', () => {
  const e = environment({
    host: 'example.com',
    preexisting: 'dark',
    forbidCookieRead: true
  })
  const api = e.run()
  assert.equal(api.getResolvedTheme(), 'dark')
  api.setLocalTheme('light')
  assert.equal(e.attributes['data-bs-theme'], 'dark')
})

for (const legacy of [false, true]) {
  test(`explicit opt-in can be disabled again with auto (${legacy ? 'legacy' : 'modern'})`, () => {
    const e = environment({
      host: 'example.com',
      legacy,
      cookies: { 'govcy-theme': 'system' }
    })
    const api = e.run()
    assert.equal(e.listeners.size, 0)
    api.init({ cookieDomain: null })
    assert.equal(e.listeners.size, 1)
    e.system(true)
    assert.equal(api.getResolvedTheme(), 'dark')
    api.init({ cookieDomain: 'auto' })
    assert.equal(e.listeners.size, 0)
    assert.equal(api.setPreference('light'), false)
    e.system(false)
    assert.equal(e.attributes['data-bs-theme'], 'dark')
    api.init({ cookieDomain: null })
    assert.equal(e.listeners.size, 1)
    assert.equal(api.getResolvedTheme(), 'light')
  })
}

for (const script of [
  'public/js/govcy.theme.js',
  'dist/js/govcy.theme.min.js'
]) {
  test(`built script respects blocked auto host: ${script}`, () => {
    const e = environment({
      host: 'example.com',
      cookies: { 'govcy-theme': 'system' },
      dark: true
    })
    const api = e.run(fs.readFileSync(path.join(root, script), 'utf8'))
    assert.equal(e.attributes['data-bs-theme'], undefined)
    assert.equal(api.getPreference(), null)
    assert.equal(api.setPreference('dark'), false)
    assert.equal(e.cookieReads(), 0)
    assert.equal(e.writes.length, 0)
    assert.equal(e.listeners.size, 0)
  })
}

for (const script of ['public/js/govcy.uds.js', 'dist/js/govcy.uds.min.js']) {
  test(`main bundle contains no theme implementation: ${script}`, () => {
    const code = fs.readFileSync(path.join(root, script), 'utf8')
    assert(!code.includes('govcy-theme'))
    assert(!code.includes('prefers-color-scheme'))
    const e = environment({ cookies: { 'govcy-theme': 'dark' } })
    e.run(code)
    e.ready()
    assert.equal(vm.runInContext('GOVCY.Theme', e.context), undefined)
    assert.equal(e.window.govcyTheme, undefined)
    assert.equal(e.attributes['data-bs-theme'], undefined)
    assert.equal(e.cookieReads(), 0)
    assert.equal(e.listeners.size, 0)
  })
}
