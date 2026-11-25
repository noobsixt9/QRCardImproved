const QRCode = require('qrcode')

const MARGIN = 2
const MIN_WIDTH = 300
const LEVEL = 'M'

/**
 * A QR code as a PNG data URL, at least 300 pixels wide.
 *
 * Every module is drawn a whole number of pixels wide. Asking the library for a fixed
 * width instead stretches a dense code (the vCard is about 73 modules across) by a
 * fraction of a pixel per module, and the uneven result cannot be read by strict decoders.
 * The same text always gives the same image.
 */
function qrDataUrl(text) {
  const modules = QRCode.create(text, { errorCorrectionLevel: LEVEL }).modules.size + MARGIN * 2
  const scale = Math.max(1, Math.ceil(MIN_WIDTH / modules))
  return QRCode.toDataURL(text, { margin: MARGIN, errorCorrectionLevel: LEVEL, scale })
}

module.exports = { qrDataUrl }
