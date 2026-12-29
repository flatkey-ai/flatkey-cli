// Compares the models of the plugin with Flatkey's public price list. Needs no key.
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'

const PRICES = 'https://flatkey.ai/api/models/price-index'

const patch = parse(readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8'))
const { models } = patch[0].insert[0].config

const response = await fetch(PRICES, { signal: AbortSignal.timeout(30_000) })
if (!response.ok) throw new Error(`${PRICES} answered ${response.status}`)
const { data } = await response.json()
const listed = new Map(data.items.map(item => [item.model, item]))

for (const { id, contextWindow } of models) {
  const problem = problemWith(listed.get(id), contextWindow)
  console.log(`${problem ? 'WRONG' : 'ok   '} ${id}${problem ? `: ${problem}` : ''}`)
  if (problem) process.exitCode = 1
}

function problemWith(item, contextWindow) {
  if (!item) return 'not in the price list'
  if (item.type !== 'text') return `listed as "${item.type}"`
  if (item.context_tokens && item.context_tokens !== contextWindow) {
    return `the price list says ${item.context_tokens} tokens of context, the plugin ${contextWindow}`
  }
}
