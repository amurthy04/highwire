// Native gzip keeps both data size and the JavaScript bundle small.
// Check the signature because some web servers automatically decode a file.
export async function fetchBinary(path: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const url = (import.meta.env?.BASE_URL ?? '/') + 'geo/' + path
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`Geodata request failed (${response.status}): ${path}`)
  const data = await response.arrayBuffer()
  const bytes = new Uint8Array(data, 0, Math.min(2, data.byteLength))
  if (bytes[0] !== 31 || bytes[1] !== 139) return data
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).arrayBuffer()
}
