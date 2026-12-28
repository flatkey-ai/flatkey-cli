// Compares the models and prices of the package with Flatkey's public price list. Needs no key.
import { registeredProviders } from './provider.js'

const PRICES = 'https://flatkey.ai/api/models/price-index'
// Where the price list uses a longer ID than the API needs.
const LISTED_AS = { 'jev-1.13': 'typesafe/jev-1.13' }

const response = await fetch(PRICES, { signal: AbortSignal.timeout(30_000) })
if (!response.ok) throw new Error(`${PRICES} answered ${response.status}`)
const { data } = await response.json()
const listed = new Map(data.items.map(item => [item.model, item]))

for (const model of registeredProviders()[0].models) {
  const problems = problemsWith(model, listed.get(LISTED_AS[model.id] ?? model.id))
  console.log(`${problems.length ? 'WRONG' : 'ok   '} ${[model.id, ...problems].join('\n      ')}`)
  if (problems.length) process.exitCode = 1
}

function problemsWith({ contextWindow, cost }, item) {
  if (!item) return ['not in the price list']
  const pairs = [
    ['tokens of context', contextWindow, item.context_tokens ?? contextWindow],
    ['input', cost.input, item.per_million_tokens.input],
    ['output', cost.output, item.per_million_tokens.output ?? 0],
    ['cached input', cost.cacheRead, item.per_million_tokens.cache_read ?? 0],
    ['cache writing', cost.cacheWrite, item.per_million_tokens.cache_write ?? 0],
  ]
  return pairs
    .filter(([, ours, theirs]) => ours !== theirs)
    .map(([what, ours, theirs]) => `${what}: ${ours} in the package, ${theirs} in the price list`)
}
