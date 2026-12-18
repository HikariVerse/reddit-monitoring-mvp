import { createHash } from 'node:crypto'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { fail } from '../../shared/errors'

// Same canonical manifest order and ASCII escaping as the archive service.
function canonical(value: unknown): string {
  if (value instanceof Number) return value.toString()+'.0'
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object') return '{' + Object.entries(value)
    .sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([k,v]) => canonical(k)+':'+canonical(v)).join(',') + '}'
  return JSON.stringify(value).replace(/[\x7f-\uffff]/g, c => '\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))
}
export async function catalog(root = process.env.ATLAS_DATA) {
  if (!root) fail(503, 'atlas_archive_unconfigured')
  try {
    const months = (await readdir(root,{withFileTypes:true})).filter(e => e.isDirectory() &&
      /^\d{4}-(0[1-9]|1[0-2])$/.test(e.name)).map(e => e.name).sort()
    if (!months.length || months.length>120) throw Error('empty archive')
    const manifests = await Promise.all(months.map(async month => {
      const manifest = JSON.parse(await readFile(join(root,month,'manifest.json'),'utf8'),
        (_k:string,v:unknown,ctx?:{source?:string}) =>
          typeof v==='number' && Number.isInteger(v) && ctx?.source?.includes('.') ? new Number(v) : v)
      if(manifest.month!==month || manifest.policy_version!=='open-corpus-v1') throw Error('invalid package')
      const files = Object.keys(manifest.files)
      const shards = files.filter(f=>/^index\/[\w.-]+\.sqlite$/.test(f))
      if(!shards.length) throw Error('missing index')
      await Promise.all(['corpus/posts.parquet','corpus/comments.parquet',...shards].map(async file=>{
        if((await stat(join(root,month,file))).size!==manifest.files[file]?.bytes)throw Error('package changed')
      }))
      return manifest
    }))
    return {months,version:createHash('sha256').update(canonical(manifests)).digest('hex')}
  } catch {
    fail(503,'atlas_archive_unavailable')
  }
}
