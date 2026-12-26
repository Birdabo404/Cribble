import QRCode from 'qrcode'

export interface QrMatrix {
  /** Modules per side, quiet zone included — the SVG viewBox. */
  size: number
  /** One path covering every dark module. */
  path: string
}

/** The spec's quiet zone; scanners struggle with less on a dark page. */
const QUIET_ZONE = 4

/** A QR code as a single SVG path, so a server component can put it in the
 *  first HTML without shipping the encoder to the browser. */
export function qrMatrix(text: string): QrMatrix {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' })
  let path = ''
  for (let y = 0; y < modules.size; y++) {
    for (let x = 0; x < modules.size; x++) {
      if (modules.get(y, x)) path += `M${x + QUIET_ZONE} ${y + QUIET_ZONE}h1v1h-1z`
    }
  }
  return { size: modules.size + QUIET_ZONE * 2, path }
}
