import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {curated, scan} from '../scan.mjs'

test('a failed source cannot overwrite its baseline or leak stale leads into a new run', async t => {
  const dir = await mkdtemp(join(tmpdir(),'lens-'))
  t.after(() => rm(dir, {force:true,recursive:true}))
  const date = '2027-01-01'
  const [a,b] = await curated(date)
  const run = feed => scan({one: () => [a], two: feed}, dir, date, '12:00')
  const first = await run(() => [b])
  await first.commit()
  assert.equal(first.report.rows.length,2)
  assert.deepEqual(Object.keys(first.report.changes),[])
  const partial = await run(() => [{}])
  assert.equal(partial.report.rows.length,1)
  assert.ok(partial.report.status[1].error)
  await partial.commit()
  const incomplete = await run(() => Object.assign([{...b, state:'taken',reward:'¥120'}], {partial:true}))
  assert.equal(incomplete.report.status[1].partial,true)
  assert.deepEqual(Object.keys(incomplete.report.changes),[])
  await incomplete.commit()
  const recovered = await run(() => [{...b,reward:'¥120'}])
  assert.deepEqual(recovered.report.changes[b.id],['金额变更'])
  await assert.rejects(run(() => [a]),/重复任务/)
})
