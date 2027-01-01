import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { collect as taskcity } from './sources/taskcity.mjs'
import { collect as github } from './sources/github.mjs'
import { curated, save, scan } from './scan.mjs'

const args = process.argv.slice(2)
const offline = args.includes('--offline')
const dir = resolve(args.find(arg => !arg.startsWith('--')) || 'dist')
const instant = new Date()
const timestamp = new Date(instant.getTime() + 8 * 3600000).toISOString().slice(0,16).replace('T',' ')
const feeds = { '人工核验': curated }
if (!offline) {
  feeds['智城'] = () => taskcity()
  feeds['Expensify'] = () => github()
}
const {report, commit} = await scan(feeds, join(dir,'history'), timestamp.slice(0,10), timestamp)
const template = await readFile(new URL('./board.html',import.meta.url), 'utf8')
const payload = JSON.stringify(report).replaceAll('<','\\u003c')
const base = offline ? 'offline' : 'board'
const path = join(dir,base+'.html')
await save(join(dir,base+'.json'),JSON.stringify(report,null,2))
await save(path,template.replace('__REPORT__',()=>payload))
await commit()
for (const source of report.status) {
  console.log(source.name,source.error ?? (source.count+' 条'))
  if (source.partial) console.warn(source.name, '详情未全部核实，保留上次完整基线。')
  if (source.error || source.partial) process.exitCode = 2
}
for (const row of report.rows.filter(row => ['first','check'].includes(row.bucket))) {
  console.log(row.bucket==='first'?'优先查看':'待核实',row.item.title,row.item.reward,row.item.url)
}
console.log(path)
