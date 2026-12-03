import { signedUrl } from '@/api/media'
import type { ScrapbookItem } from '@/api/scrapbook'
import { paintOrder, sizeOf, themeOf, wrapLines } from './logic'

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not load an image for export'))
    img.src = url
  })
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number, contain: boolean) {
  const scale = (contain ? Math.min : Math.max)(w / img.width, h / img.height)
  const dw = img.width * scale
  const dh = img.height * scale
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
  ctx.restore()
}

function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, maxHeight: number, lineHeight: number, align: CanvasTextAlign = 'left') {
  const lines = wrapLines(text, maxWidth, (s) => ctx.measureText(s).width)
  const fit = Math.max(1, Math.floor(maxHeight / lineHeight))
  const shown = lines.slice(0, fit)
  const startY = y + (maxHeight - shown.length * lineHeight) / 2
  ctx.textAlign = align
  ctx.textBaseline = 'top'
  shown.forEach((line, i) => ctx.fillText(line, align === 'center' ? x + maxWidth / 2 : x, startY + i * lineHeight))
}

/** Draws a page onto a canvas and returns it as a PNG. Rejects if an image can't be read (e.g. blocked by CORS). */
export async function renderScrapbookPng(opts: { theme: string; items: ScrapbookItem[]; size?: number }): Promise<Blob> {
  const size = opts.size ?? 1600
  const t = themeOf(opts.theme)
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Your browser cannot export images')
  ctx.fillStyle = t.paper
  ctx.fillRect(0, 0, size, size)

  const unit = size / 100
  const ordered = paintOrder(opts.items)
  const pictures = new Map<string, HTMLImageElement>()
  await Promise.all(
    ordered.map(async (item) => {
      if (!item.media) return
      pictures.set(item.id, await loadImage(await signedUrl('couple-media', item.media.path)))
    }),
  )

  for (const item of ordered) {
    const { w, h } = sizeOf(item.kind)
    const x = item.x * unit
    const y = item.y * unit
    const bw = w * unit
    const bh = h * unit
    ctx.save()
    ctx.translate(x + bw / 2, y + bh / 2)
    ctx.rotate((item.rotation * Math.PI) / 180)
    ctx.translate(-bw / 2, -bh / 2)
    ctx.fillStyle = t.ink

    if (item.kind === 'sticker') {
      ctx.font = `${9 * unit}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(item.content ?? '', bw / 2, bh / 2)
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.25)'
      ctx.shadowBlur = unit * 1.5
      ctx.shadowOffsetY = unit * 0.5
      ctx.fillStyle = t.card
      roundRect(ctx, 0, 0, bw, bh, unit)
      ctx.fill()
      ctx.shadowColor = 'transparent'
      ctx.fillStyle = t.ink

      if (item.kind === 'quote' || item.kind === 'message') {
        const pad = 2 * unit
        const fontSize = 2.8 * unit
        ctx.font = `${item.kind === 'quote' ? 'italic ' : '500 '}${fontSize}px Georgia, serif`
        const text = item.kind === 'quote' ? `“${item.content ?? ''}”` : (item.content ?? '')
        drawText(ctx, text, pad, pad, bw - pad * 2, bh - pad * 2, fontSize * 1.25, 'left')
      } else {
        const pad = unit
        const captionH = item.label && item.media ? 3.4 * unit : 0
        const img = pictures.get(item.id)
        if (img) {
          drawCover(ctx, img, pad, pad, bw - pad * 2, bh - pad * 2 - captionH, item.kind === 'drawing')
        } else {
          ctx.font = `${2.4 * unit}px system-ui, sans-serif`
          drawText(ctx, item.label ?? '', pad, pad, bw - pad * 2, bh - pad * 2, 3 * unit, 'center')
        }
        if (captionH > 0 && item.label) {
          ctx.font = `500 ${2.2 * unit}px system-ui, sans-serif`
          drawText(ctx, item.label, pad, bh - pad - captionH, bw - pad * 2, captionH, 2.6 * unit, 'center')
        }
      }
    }
    ctx.restore()
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create the image'))), 'image/png')
  })
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
