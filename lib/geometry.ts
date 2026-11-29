import { catalog } from './templates';

export const pageCounts = [8, 12, 16, 20, 24] as const;
export type PageCount = typeof pageCounts[number];
export const pt = (mm: number) => mm * 72 / 25.4;
export const pageSize = catalog.page;
export const bottom = (y: number, h: number) => pt(pageSize.height - y - h);

export function impose(count: PageCount): [number, number][] {
  return Array.from({ length: count / 4 }, (_, sheet): [number, number][] => [
    [count - 2 * sheet, 1 + 2 * sheet],
    [2 + 2 * sheet, count - 1 - 2 * sheet],
  ]).flat();
}

export type Crop = { fit: 'cover' | 'contain'; focalX: number; focalY: number; zoom: number };
export function photoPlacement(width: number, height: number, w: number, h: number, crop: Crop) {
  const scale = (crop.fit === 'cover' ? Math.max(w / width, h / height) * crop.zoom
    : Math.min(w / width, h / height));
  const fittedW = width * scale;
  const fittedH = height * scale;
  const left = crop.fit === 'cover' ? Math.max(0, fittedW - w) * crop.focalX / scale : 0;
  const top = crop.fit === 'cover' ? Math.max(0, fittedH - h) * crop.focalY / scale : 0;
  return {
    left, top, width: Math.min(width, w / scale), height: Math.min(height, h / scale),
    x: Math.max(0, (w - fittedW) / 2), y: Math.max(0, (h - fittedH) / 2),
    w: Math.min(w, fittedW), h: Math.min(h, fittedH), ppi: 25.4 / scale,
  };
}
