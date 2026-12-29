import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import test from 'node:test'
import { parse } from 'yaml'

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8')
const manifest = JSON.parse(read('package.json'))
const source = read('cordis.patch.yml')
const patch = parse(source)
const [row] = patch[0].insert
const { models, ...provider } = row.config

test('the package is a bundle without code, dependencies or install scripts', () => {
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(manifest.dependencies, undefined)
  assert.equal(manifest.peerDependencies, undefined)
  assert.deepEqual(manifest.files, ['cordis.patch.yml', 'icon.png', 'locale'])
  for (const name of manifest.files) assert.ok(statSync(new URL(`../${name}`, import.meta.url)))
  for (const name of ['preinstall', 'install', 'postinstall', 'prepare']) assert.equal(manifest.scripts[name], undefined)
})

test('the patch adds one provider and changes no other row', () => {
  assert.equal(patch.length, 1)
  assert.deepEqual(Object.keys(patch[0]), ['insert'])
  assert.equal(patch[0].insert.length, 1)
  assert.equal(row.id, 'llm-pi-ai-flatkey')
  assert.equal(row.name, '@deepseek-ai/dsh-llm-pi-ai/provider')
})

test('the provider points at Flatkey and holds no key', () => {
  assert.deepEqual(provider, {
    provider: 'flatkey',
    displayName: 'Flatkey',
    apiKeyEnv: 'FLATKEY_API_KEY',
    api: 'openai-completions',
    baseURL: 'https://router.flatkey.ai/v1',
    compat: { maxTokensField: 'max_tokens', supportsDeveloperRole: false, supportsStore: false },
  })
  assert.doesNotMatch(source, /sk-/)
})

test('every model has a name, a context length and its input types', () => {
  assert.equal(new Set(models.map(model => model.id)).size, models.length)
  for (const model of models) {
    assert.ok(model.name, model.id)
    assert.ok(Number.isInteger(model.contextWindow) && model.contextWindow > 0, model.id)
    assert.match(model.input.join(), /^text(,image)?$/, model.id)
  }
})

test('no model gets an output limit, which dsh would send with every request', () => {
  for (const model of models) assert.equal(model.maxTokens, undefined, model.id)
})

test('no model offers "off", which dsh would then start with', () => {
  for (const model of models) assert.ok(!('off' in (model.reasoningEfforts ?? {})), model.id)
})

test('DeepSeek models get reasoning_content on every earlier reply', () => {
  const deepseek = models.filter(model => model.id.startsWith('deepseek-'))
  assert.equal(deepseek.length, 3)
  for (const model of deepseek) {
    assert.ok(model.reasoningEfforts, `${model.id}: dsh reads the setting only for models with levels`)
    assert.equal(model.compat.requiresReasoningContentOnAssistantMessages, true, model.id)
  }
})

test('the table in the README matches the configuration', () => {
  const title = (level) => level[0].toUpperCase() + level.slice(1)
  const expected = models.map(model => [
    `\`${model.id}\``,
    model.contextWindow.toLocaleString('en-US'),
    model.input.includes('image') ? 'yes' : 'no',
    Object.keys(model.reasoningEfforts ?? {}).map(title).join(', '),
  ])
  const rows = read('README.md').split('\n').filter(line => line.startsWith('| `'))
  assert.deepEqual(rows.map(line => line.split('|').slice(1, -1).map(cell => cell.trim())), expected)
})

test('the plugin page has a title and a description in every language', () => {
  for (const language of ['en', 'es', 'pt']) {
    const { meta } = JSON.parse(read(`locale/${language}.json`))
    assert.equal(meta.title, 'Flatkey')
    assert.ok(meta.description, language)
  }
  assert.ok(statSync(new URL(`../${manifest.icon}`, import.meta.url)).size <= 256 * 1024)
})
