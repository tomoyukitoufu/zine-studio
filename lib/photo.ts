import sharp from 'sharp';
import { photoPlacement, type Crop } from './geometry';

const linear = (value: number) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
export function luminance(r: number, g: number, b: number) {
  const y = .2126 * linear(r) + .7152 * linear(g) + .0722 * linear(b);
  return y <= .0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - .055;
}
const grayLut = Array.from({ length: 256 }, (_, i) => linear(i / 255));
export function grayscale(data: Buffer, brightness: number, contrast: number) {
  for (let i = 0; i < data.length; i += 3) {
    const y = .2126 * grayLut[data[i]] + .7152 * grayLut[data[i + 1]] + .0722 * grayLut[data[i + 2]];
    const encoded = y <= .0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - .055;
    const gray = Math.round(255 * Math.max(0, Math.min(1, (encoded - .5) * contrast + .5 + brightness)));
    data[i] = data[i + 1] = data[i + 2] = gray;
  }
}

export async function normalizePhoto(source: Buffer) {
  const image = sharp(source, { limitInputPixels: 40_000_000 });
  const metadata = await image.metadata();
  if (!['jpeg', 'png', 'webp'].includes(metadata.format ?? '')) {
    throw new Error('写真はJPEG、PNG、WebPを選択してください。HEICは事前に変換してください。');
  }
  return image.autoOrient().toColourspace('srgb').flatten({ background: '#fff' })
    .removeAlpha().raw().toBuffer({ resolveWithObject: true });
}
export type Photo = Awaited<ReturnType<typeof normalizePhoto>>;

export async function preparePhoto(photo: Photo, w: number, h: number, crop: Crop,
  mono: boolean, brightness: number, contrast: number, printScale = 1) {
  const { width, height } = photo.info;
  const p = photoPlacement(width, height, w, h, crop);
  const left = Math.min(width - 1, Math.round(p.left));
  const top = Math.min(height - 1, Math.round(p.top));
  const clippedW = Math.max(1, Math.min(width - left, Math.round(p.width)));
  const clippedH = Math.max(1, Math.min(height - top, Math.round(p.height)));
  const outW = Math.max(1, Math.round(p.w * printScale * 300 / 25.4));
  const outH = Math.max(1, Math.round(p.h * printScale * 300 / 25.4));
  let image = sharp(photo.data, { raw: { width, height, channels: 3 } })
    .extract({ left, top, width: clippedW, height: clippedH });
  if (clippedW > outW || clippedH > outH) {
    image = image.resize(Math.min(clippedW, outW), Math.min(clippedH, outH), { fit: 'fill' });
  }
  if (mono) {
    const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
    grayscale(data, brightness, contrast);
    image = sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).toColourspace('b-w');
  }
  return { ...p, ppi: p.ppi / printScale, bytes: await image.jpeg({ quality: 85, chromaSubsampling: '4:4:4' }).toBuffer() };
}
