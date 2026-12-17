import { inflateSync } from 'node:zlib'
import { z } from 'zod'

const numeric = z.union([z.number(), z.string()])
// Limit the UI and copied JSON to documented generation fields. Never forward whole sidecars.
export const parameters = z.object({
  prompt: z.string(), negative: z.string(), seed: numeric, cfg: numeric, steps: numeric,
  unet: z.string(), clip: z.string(), vae: z.string(), sampler: z.string(), scheduler: z.string(),
  loras: z.array(z.object({ name: z.string(), strength: numeric })),
  width: numeric, height: numeric, aspect: z.string(), mp: numeric, mode: z.string(),
  slg: z.boolean(), slgLayers: z.union([z.string(), z.array(z.number())]), slgEnd: numeric,
  denoise: numeric, ctlStrength: numeric, ctlEnd: numeric, editStrength: numeric, shift: numeric,
  enhance: z.boolean(), v: numeric, plugin: z.string(),
}).partial()
export type Parameters = z.infer<typeof parameters>

const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const maxSize = 1024 * 1024

function text(kind: string, data: Buffer): string {
  let bytes = data
  if (kind === 'iTXt') {
    const language = data.indexOf(0, 2)
    const translation = data.indexOf(0, language + 1)
    if (language < 0 || translation < 0 || data[0] > 1 || data[1] !== 0) throw new Error('iTXt 结构无效')
    bytes = data.subarray(translation + 1)
    if (data[0]) bytes = inflateSync(bytes, { maxOutputLength: maxSize })
    return bytes.toString('utf8')
  }
  if (kind === 'zTXt') bytes = inflateSync(bytes.subarray(1), { maxOutputLength: maxSize })
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return bytes.toString('latin1')
  }
}

export function readPerch(png: Buffer): Parameters {
  if (!png.subarray(0, 8).equals(signature)) return {}
  for (let offset = 8; offset + 12 <= png.length;) {
    const length = png.readUInt32BE(offset)
    const kind = png.toString('ascii', offset + 4, offset + 8)
    const start = offset + 8
    offset += length + 12
    if (offset > png.length) throw new Error('PNG 数据不完整')
    if (kind === 'IEND') break
    if (!['tEXt', 'iTXt', 'zTXt'].includes(kind)) continue
    const chunk = png.subarray(start, start + length)
    const sep = chunk.indexOf(0)
    if (sep < 0 || chunk.toString('latin1', 0, sep) !== 'colab_grabber') continue
    if (length > maxSize) throw new Error('PNG 参数超过 1 MiB')
    return parameters.parse(JSON.parse(text(kind, chunk.subarray(sep + 1))))
  }
  return {}
}

export function sidecar(value: unknown) {
  return z.object({ params: parameters.nullish() }).parse(value).params ?? {}
}
