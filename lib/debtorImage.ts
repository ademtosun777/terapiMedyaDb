// Draws a debtor list as a clean, light JPG that reads well on a phone (WhatsApp).
export type DebtorLine = { company: string; due: string; amount: string; overdue: boolean }

export function downloadDebtorJpg(opts: { title: string; subtitle: string; headers: [string, string, string]; lines: DebtorLine[]; totals: string[]; file: string }) {
  const W = 900, pad = 40, rowH = 44, headH = 150, colH = 44, footH = 90
  const H = headH + colH + opts.lines.length * rowH + footH
  const scale = 2
  const canvas = document.createElement('canvas')
  canvas.width = W * scale; canvas.height = H * scale
  const g = canvas.getContext('2d')!
  g.scale(scale, scale)
  const font = (weight: number, size: number) => `${weight} ${size}px Inter, "Segoe UI", Arial, sans-serif`
  const fit = (text: string, max: number) => { let t = text; while (t.length > 1 && g.measureText(t).width > max) t = t.slice(0, -1); return t === text ? t : t.slice(0, -1) + '…' }

  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H)
  g.fillStyle = '#e8590c'; g.fillRect(0, 0, W, 8)
  g.fillStyle = '#1f1a17'; g.font = font(700, 30); g.fillText(opts.title, pad, 62)
  g.fillStyle = '#6b6259'; g.font = font(500, 17); g.fillText(opts.subtitle, pad, 94)
  // Totals, one pill per currency, top right.
  g.font = font(700, 20)
  let x = W - pad
  for (const total of [...opts.totals].reverse()) {
    const w = g.measureText(total).width + 28
    x -= w
    g.fillStyle = '#fdecec'; g.strokeStyle = '#f3b4b4'; g.lineWidth = 1
    g.beginPath(); g.roundRect(x, 40, w, 40, 10); g.fill(); g.stroke()
    g.fillStyle = '#b42318'; g.fillText(total, x + 14, 67)
    x -= 10
  }

  const c1 = pad + 12, c2 = W - pad - 290, c3 = W - pad - 12
  let y = headH
  g.fillStyle = '#f4efea'; g.fillRect(pad, y, W - pad * 2, colH)
  g.fillStyle = '#4a423b'; g.font = font(700, 16)
  g.fillText(opts.headers[0], c1, y + 28); g.fillText(opts.headers[1], c2, y + 28)
  g.textAlign = 'right'; g.fillText(opts.headers[2], c3, y + 28); g.textAlign = 'left'
  y += colH
  opts.lines.forEach((line, i) => {
    if (i % 2) { g.fillStyle = '#faf8f6'; g.fillRect(pad, y, W - pad * 2, rowH) }
    g.fillStyle = '#1f1a17'; g.font = font(500, 18); g.fillText(fit(line.company, c2 - c1 - 20), c1, y + 29)
    g.fillStyle = line.overdue ? '#b42318' : '#4a423b'; g.font = font(500, 17); g.fillText(line.due, c2, y + 29)
    g.fillStyle = '#b42318'; g.font = font(700, 18); g.textAlign = 'right'; g.fillText(line.amount, c3, y + 29); g.textAlign = 'left'
    g.strokeStyle = '#eee7e1'; g.beginPath(); g.moveTo(pad, y + rowH); g.lineTo(W - pad, y + rowH); g.stroke()
    y += rowH
  })
  g.fillStyle = '#8a8178'; g.font = font(500, 14); g.fillText('Terapi Medya', pad, H - 36)

  canvas.toBlob(blob => {
    if (!blob) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = opts.file
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }, 'image/jpeg', 0.92)
}
