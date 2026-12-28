import register from '../extensions/flatkey.js'

/** What the extension registers with Pi: the provider's ID and its settings. */
export function registeredProviders() {
  const providers = []
  register({ registerProvider: (id, settings) => providers.push({ id, ...settings }) })
  return providers
}
