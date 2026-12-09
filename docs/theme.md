# Theme preferences

`GOVCY.Theme` implements the JavaScript requirements in [issue 215](https://github.com/gov-cy/govcy-design-system/issues/215). It sets `data-bs-theme` on `<html>` and uses the existing semantic CSS variables. No theme selector is inserted automatically.

## Load before CSS to avoid an incorrect-theme flash

Load the small theme script synchronously in `<head>`, before stylesheets. Do not add `async` or `defer` to this script. The main bundle can remain at the end of `<body>` or use `defer`.

```html
<head>
  <script>
    window.govcyThemeConfig = {
      cookieDomain: 'auto',
      cookieMaxAgeDays: 365
    }
  </script>
  <script src="/js/govcy.theme.min.js"></script>
  <link rel="stylesheet" href="/css/govcy.uds.min.css" />
  <script src="/js/govcy.uds.min.js" defer></script>
</head>
```

Theme management is built only into the standalone `govcy.theme.js` / `govcy.theme.min.js` script. Its implementation is `dev/js/govcy.theme.js`; it is not imported by `dev/js/govcy.uds.js`. The API is immediately available as `window.govcyTheme`. When the main UDS bundle is also present, the standalone script attaches that same object as `GOVCY.Theme` immediately or at DOMContentLoaded/window load. Load the main bundle normally before DOMContentLoaded (at the end of body or with defer). Each script should be included once. The existing main-bundle component exports are retained.

The main bundle alone performs no theme management. Load the standalone theme script before CSS to resolve the appearance immediately without waiting for DOMContentLoaded. If the main bundle is dynamically loaded after window load, use the always-available `window.govcyTheme` API. Keep the early script, main bundle and CSS at the same release version. Under a Content Security Policy, authorize the configuration script with the service's nonce or put it in a permitted external script before the theme script.

## Resolution and defaults

Priority is a local service override, then the saved user preference, then Light. `system` follows `(prefers-color-scheme: dark)`. An absent, malformed, invalid or unreadable cookie initially resolves to Light even if the operating system is Dark. Missing/unavailable `matchMedia` resolves `system` to Light.

The module owns the root attribute. A manually authored `data-bs-theme="dark"` is not a saved preference or service override and will be replaced on initialization. Fixed-theme examples and services should configure a local override explicitly.

## API

| Method                             | Behaviour and return value                                                                                                                                             |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GOVCY.Theme.init(options = {})`   | Applies configuration and returns the applied `light` or `dark` theme. Repeated calls are safe; omitted settings retain their current values. Does not write a cookie. |
| `GOVCY.Theme.getPreference()`      | Reads the persisted `light`, `dark`, `system`, or `null`. Does not return a local override or claim an unpersisted choice was saved.                                   |
| `GOVCY.Theme.setPreference(theme)` | Accepts `light`, `dark` or `system`; writes the cookie and applies the theme subject to a local override. Returns whether the cookie could be read back successfully.  |
| `GOVCY.Theme.setLocalTheme(theme)` | Accepts `light`, `dark` or `null`. Applies an override without writing a cookie; `null` removes it. Returns the applied theme.                                         |
| `GOVCY.Theme.getResolvedTheme()`   | Returns the last theme applied by the module: `light` or `dark`.                                                                                                       |

Invalid API values throw `TypeError` before changing the preference or override. Local overrides accept resolved appearances, not `system`; OS changes cannot change an active local override.

If persistence is blocked or silently rejected, an explicit `setPreference` choice works in memory for the current page. `getPreference()` still reports only the readable cookie, and a fresh load falls back to the saved preference or Light. No localStorage or third-party service is used.

```js
const saved = GOVCY.Theme.setPreference('system')
// saved === false means the choice could not be persisted.

GOVCY.Theme.setLocalTheme('light') // Cookie stays unchanged.
GOVCY.Theme.setLocalTheme(null) // Restore the saved (or transient) preference.
```

To enforce Light before rendering on a service not yet ready for Dark:

```html
<script>
  window.govcyThemeConfig = { localTheme: 'light' }
</script>
<script src="/js/govcy.theme.min.js"></script>
```

Reapply this configuration on every page. `setPreference` still saves the user's preference while the override is active, but the service stays Light. System changes update the root only when the effective user choice is `system` and no local override exists; they never write a cookie. Older MediaQueryList `addListener` is supported.

## Cookie configuration

| Option             | Default       | Meaning                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------ | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cookieName`       | `govcy-theme` | Letters, digits, underscores and hyphens only.                                                                                                                                                                                                                                                                                                                                                            |
| `cookieDomain`     | `auto`        | Auto activates only on `localhost`, IPv4/IPv6 loopback, `service.gov.cy` and its subdomains. Cookies are host-only locally and shared on `service.gov.cy`. Theme management is inactive on all other hosts. `null` or an empty string explicitly selects host-only cookies. A matching explicit parent domain can be configured for other services. Unrelated or unusable domains fall back to host-only. |
| `cookieMaxAgeDays` | `365`         | Finite number from one second to ten years, converted to `Max-Age` seconds.                                                                                                                                                                                                                                                                                                                               |
| `localTheme`       | `null`        | Non-persistent `light`/`dark` override.                                                                                                                                                                                                                                                                                                                                                                   |

Cookies always use `Path=/` and `SameSite=Lax`; HTTPS adds `Secure`. The module does not automatically use `gov.cy` as a parent domain. Browsers enforce public-suffix and domain restrictions. Choose a consistent name/domain across pages; changing cookie scope after deployment may require a separate migration of old same-name cookies.

Sibling `*.service.gov.cy` services read the shared cookie on their next page load or explicit `init()` call. This is not live cross-tab, cross-origin or account synchronization. Storage, resolution and application are separate functions so future preference-service integration can preserve this public API.

## Verification

Run `npm run test:theme` after building both JavaScript outputs. The tests cover the preference matrix, cookie attributes and failures, local override priority and clearing, system changes, legacy media listeners, invalid inputs, reloads, standalone/main bundle load order, absence of theme logic in the main bundle, and existing component exports.

For browser verification:

1. Load a page with no preference cookie and a Dark OS preference: it must stay Light.
2. Select each preference through the API or the service's selector, reload, and inspect the root attribute and cookie.
3. Use DevTools Rendering to emulate Light/Dark appearance. Only `system` should follow it.
4. Configure `localTheme: 'light'` before the early script; a saved Dark preference must remain saved while the page stays Light.
5. Test with cookies blocked and verify the selection works for the current page without claiming persistence.
6. With network throttling and the early script before CSS, check the page starts in the resolved theme. Repeat visual, focus and contrast checks for the service's components in its supported browsers.

These JavaScript tests do not certify component colour contrast, every browser's cookie policy, or every service's loading/CSP setup.

## Automatic activation scope

With the default `cookieDomain: 'auto'`, other domains do not read/write the preference cookie, change the HTML theme attribute, or register a system-theme listener. `getPreference()` returns `null`; `setPreference()` returns `false`; local overrides have no effect. `getResolvedTheme()` reports the existing root Dark attribute, or Light otherwise, without changing it. Existing CSS/manual theme attributes are left untouched. Returning to auto mode after explicit opt-in detaches the system listener.

An explicit `cookieDomain` value (including `null` for host-only) is a deliberate opt-in on another host. This restriction is an automatic-activation policy, not a way to prevent someone from copying the public CSS/JavaScript.
