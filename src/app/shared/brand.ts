import { drawIcon } from './icon';

// "Made with CRAWLR" footer for share images (winners poster, team line-up): every crawl someone shares
// carries the address and a QR code to pub-crawler.uk.
export const BRAND_URL = 'pub-crawler.uk';
export const BRAND_FOOTER_H = 150;

let qrPromise: Promise<HTMLImageElement | null> | null = null;

/** Load the QR once (public/brand-qr.png); resolves to null if it can't be loaded. */
export function loadBrandQr(): Promise<HTMLImageElement | null> {
  if (!qrPromise) {
    qrPromise = new Promise(resolve => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = '/brand-qr.png';
    });
  }
  return qrPromise;
}

/** Draw the footer in the bottom BRAND_FOOTER_H pixels of a canvas W wide and H tall. */
export function drawBrandFooter(g: CanvasRenderingContext2D, W: number, H: number, qr: HTMLImageElement | null) {
  const top = H - BRAND_FOOTER_H;
  g.save();
  g.fillStyle = '#111827';
  g.fillRect(0, top, W, BRAND_FOOTER_H);
  g.fillStyle = '#fbbf24';
  g.fillRect(0, top, W, 8);
  const pad = 56;
  const qrSize = 104;
  drawIcon(g, 'cheers', pad + 34, top + BRAND_FOOTER_H / 2 + 4, 64, '#fbbf24', 2.4);
  g.textAlign = 'left';
  g.fillStyle = '#f0f8ff';
  g.font = '900 44px Nunito, Arial Black, sans-serif';
  g.fillText('Made with CRAWLR', pad + 84, top + 70);
  g.fillStyle = '#fbbf24';
  g.font = '800 34px Nunito, Arial, sans-serif';
  g.fillText(`Run your own crawl: ${BRAND_URL}`, pad + 84, top + 116);
  if (qr) {
    const x = W - pad - qrSize, y = top + (BRAND_FOOTER_H - qrSize) / 2 + 4;
    g.fillStyle = '#ffffff';
    g.beginPath(); g.roundRect(x - 8, y - 8, qrSize + 16, qrSize + 16, 12); g.fill();
    g.imageSmoothingEnabled = false;
    g.drawImage(qr, x, y, qrSize, qrSize);
  }
  g.restore();
}
