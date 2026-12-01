/** JSON-safe value snapshots used by production prepare/resume seams. No callbacks or promises. */
export function packPrepared(value: Object | null): Object | null {
  if (typeof value === 'number' && !Number.isFinite(value as number)) { return { '$preparedNumber': String(value) } }
  if (value === null || typeof value !== 'object') { return value }
  if (value instanceof Map) {
    let rows: Object[] = []
    value.forEach((v: Object, k: string): void => { rows.push([k, packPrepared(v)]) })
    return { '$preparedMap': rows }
  }
  if (Array.isArray(value)) { return value.map((v: Object): Object | null => packPrepared(v)) }
  let out: Record<string, Object> = {}
  for (let k of Object.keys(value)) {
    let v = (value as Record<string, Object>)[k]
    if (typeof v === 'function' || v === undefined || v instanceof Promise) { throw new Error('Non-data prepared field: ' + k) }
    out[k] = packPrepared(v) as Object
  }
  return out
}
export function unpackPrepared(value: Object | null): Object | null {
  if (value === null || typeof value !== 'object') { return value }
  if (Array.isArray(value)) { return value.map((v: Object): Object | null => unpackPrepared(v)) }
  let object = value as Record<string, Object>
  if (Object.keys(object).length === 1 && typeof object['$preparedNumber'] === 'string') { return Number(object['$preparedNumber']) as Object }
  if (Object.keys(object).length === 1 && Array.isArray(object['$preparedMap'])) {
    let out: Map<string, Object> = new Map<string, Object>()
    for (let row of object['$preparedMap'] as Object[][]) { out.set(row[0] as string, unpackPrepared(row[1]) as Object) }
    return out
  }
  let out: Record<string, Object> = {}
  for (let k of Object.keys(object)) { out[k] = unpackPrepared(object[k]) as Object }
  return out
}
export function copyPrepared<T>(value: T): T {
  return unpackPrepared(JSON.parse(JSON.stringify(packPrepared(value as Object)))) as T
}
