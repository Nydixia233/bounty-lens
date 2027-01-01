import { readFile, writeFile, mkdir, rename, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { evaluate, diff, manual } from './_build/js/release/build/bounty_lens.js'

function checked(text) {
  const value = JSON.parse(text)
  if (typeof value.error === 'string') throw new Error(value.error)
  return value
}

export async function curated(date) {
  const notes = await readFile(new URL('./sources/manual.json', import.meta.url), 'utf8')
  return checked(manual(notes, date))
}

export async function save(file, text) {
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(tmp, text, 'utf8')
    await rename(tmp, file)
  } finally {
    await rm(tmp, {force:true})
  }
}

// A failed feed never replaces the previous baseline or reuses old listings as current.
export async function scan(feeds, dir, date, timestamp) {
  await mkdir(dir, { recursive: true })
  const sources = Object.keys(feeds)
  const results = await Promise.allSettled(sources.map(async name => {
    const path = join(dir, name + '.json')
    const items = await feeds[name](date)
    const raw = JSON.stringify(items)
    checked(evaluate(raw, date))
    const previous = await readFile(path, 'utf8').catch(err => {
      if (err.code !== 'ENOENT') throw err
      return null
    })
    const partial = Boolean(items.partial)
    const changes = previous === null || partial ? {} : checked(diff(previous, raw))
    return { path, raw, items, changes, partial }
  }))

  const status = [], fresh = [], changes = Object.create(null)
  for (const [index, result] of results.entries()) {
    const name = sources[index]
    if (result.status === 'rejected') {
      status.push({ name, error: result.reason.message })
      continue
    }
    const list = result.value
    status.push({ name, count: list.items.length, partial: list.partial })
    fresh.push(...list.items)
    Object.assign(changes, list.changes)
  }
  if (results.every(r => r.status === 'rejected')) {
    throw new Error(status.map(s => s.name + ' ' + s.error).join('\n'))
  }

  const rows = checked(evaluate(JSON.stringify(fresh), date))
  const report = { date, timestamp, status, changes, rows }
  return {
    report,
    async commit() {
      for (const result of results) {
        if (result.status === 'fulfilled' && !result.value.partial) {
          await save(result.value.path, result.value.raw)
        }
      }
    }
  }
}
