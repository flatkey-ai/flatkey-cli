import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { registeredProviders } from '../scripts/provider.js'

const file = (name) => new URL(`../${name}`, import.meta.url)
const read = (name) => readFileSync(file(name), 'utf8')
const manifest = JSON.parse(read('package.json'))
const readme = read('README.md')
const [provider, ...others] = registeredProviders()
const chatModels = provider.models.filter(model => model.type !== 'classifier')
const levels = ({ thinkingLevelMap: map = {} }) => ['off', 'low', 'high', 'max'].filter(level => map[level] !== null)

test('the package is one Pi extension without dependencies or install scripts', () => {
  assert.deepEqual(manifest.pi.extensions, ['./extensions/flatkey.js'])
  assert.ok(manifest.keywords.includes('pi-package'))
  for (const name of [...manifest.pi.extensions, ...manifest.files]) assert.ok(existsSync(file(name)), name)
  for (const kind of ['dependencies', 'peerDependencies', 'optionalDependencies']) assert.equal(manifest[kind], undefined)
  for (const name of ['preinstall', 'install', 'postinstall', 'prepare']) assert.equal(manifest.scripts[name], undefined)
})

test('the changelog starts with the version of the package', () => {
  assert.match(read('CHANGELOG.md'), new RegExp(`^# Changelog\\n\\n## ${manifest.version.replaceAll('.', '\\.')} - \\d{4}-\\d{2}-\\d{2}\\n`))
})

test('the extension registers one provider that points at Flatkey and holds no key', () => {
  const { models, getDefaultModelId, ...settings } = provider
  assert.equal(others.length, 0)
  assert.deepEqual(settings, {
    id: 'flatkey',
    name: 'Flatkey',
    baseUrl: 'https://router.flatkey.ai/v1',
    apiKey: '$FLATKEY_API_KEY',
    api: 'openai-completions',
  })
  assert.ok(chatModels.some(model => model.id === getDefaultModelId()))
  assert.doesNotMatch(read('extensions/flatkey.js'), /sk-/)
})

test('every model is complete', () => {
  assert.equal(new Set(provider.models.map(model => model.id)).size, provider.models.length)
  for (const model of provider.models) {
    assert.ok(model.name, model.id)
    assert.match(model.input.join(), /^text(,image)?$/, model.id)
    assert.ok(Number.isInteger(model.contextWindow) && model.contextWindow > 0, model.id)
    assert.deepEqual(Object.keys(model.cost), ['input', 'output', 'cacheRead', 'cacheWrite'], model.id)
    for (const price of Object.values(model.cost)) assert.ok(price >= 0, model.id)
  }
})

test('every chat model names the fields that Flatkey takes', () => {
  for (const { id, compat } of chatModels) {
    assert.equal(compat.maxTokensField, 'max_tokens', id)
    assert.equal(compat.supportsStore, false, id)
    assert.equal(compat.supportsDeveloperRole, false, id)
    assert.equal(compat.supportsStrictMode, false, id)
  }
})

test('DeepSeek models can switch thinking off and get their earlier thinking back', () => {
  const deepseek = chatModels.filter(model => model.id.startsWith('deepseek-'))
  assert.equal(deepseek.length, 3)
  for (const model of deepseek) {
    assert.equal(model.reasoning, true, model.id)
    assert.equal(model.compat.thinkingFormat, 'deepseek', model.id)
    assert.equal(model.compat.requiresReasoningContentOnAssistantMessages, true, model.id)
    assert.deepEqual(levels(model), ['off', 'low', 'high', 'max'], model.id)
  }
})

test('models that always think offer no "off"', () => {
  for (const id of ['glm-5.4', 'kimi-k3.1-pro']) {
    const model = chatModels.find(model => model.id === id)
    assert.equal(model.reasoning, true, id)
    assert.deepEqual(levels(model), ['low', 'high', 'max'], id)
  }
})

test('levels that no model knows stay hidden', () => {
  for (const { id, reasoning, thinkingLevelMap } of chatModels) {
    if (!reasoning) {
      assert.equal(thinkingLevelMap, undefined, id)
      continue
    }
    assert.equal(thinkingLevelMap.minimal, null, id)
    assert.equal(thinkingLevelMap.medium, null, id)
    assert.equal(thinkingLevelMap.xhigh, undefined, id)
  }
})

test('the decision model uses the format Pi has for it', () => {
  const [jev, ...rest] = provider.models.filter(model => model.type === 'classifier')
  assert.equal(rest.length, 0)
  assert.equal(jev.id, 'jev-1.13')
  assert.equal(jev.api, 'typesafe-system-one')
  assert.ok(readme.includes(`getModelOfType("classifier", "${provider.id}", "${jev.id}")`))
})

test('the README lists the same models as the extension', () => {
  const rows = readme.split('\n').filter(line => /^\| `[\w.-]+` \| [\d,]+ \|/.test(line))
  assert.deepEqual(rows, chatModels.map((model) => {
    const cells = [
      `\`${model.id}\``,
      model.contextWindow.toLocaleString('en-US'),
      model.input.includes('image') ? 'yes' : 'no',
      model.reasoning ? levels(model).join(', ') : '',
    ]
    return `| ${cells.join(' | ')} |`.replace('|  |', '| |')
  }))
})

test('the README names the output limits of the extension', () => {
  const short = chatModels.filter(model => model.maxTokens === 32_000).map(model => `\`${model.id}\``)
  assert.ok(chatModels.every(model => [32_000, 64_000].includes(model.maxTokens)))
  assert.ok(readme.includes(`allows 64,000 tokens, and 32,000 for ${short.slice(0, -1).join(', ')} and ${short.at(-1)}.`))
})
