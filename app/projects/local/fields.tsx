import Image from 'next/image';
import { useRef, useState } from 'react';
import { maxText, type SlotContent } from '../../../lib/project';
import type { Slot } from '../../../lib/templates';

export type Asset = {
  id: string; name: string; file?: File; url?: string; width: number; height: number;
  renewUrl?: () => Promise<string | undefined>;
};

export function AssetThumbnail({ asset }: { asset: Asset }) {
  const [replacement, setReplacement] = useState<string>();
  const renewed = useRef(false);
  const src = replacement ?? asset.url;
  if (!src) return null;
  return <Image src={src} alt="" width={64} height={48} unoptimized onError={() => {
    if (!asset.renewUrl || renewed.current) return;
    renewed.current = true;
    void asset.renewUrl().then(setReplacement).catch(() => {});
  }} />;
}

export const slotNames: Record<string, string> = {
  title: 'タイトル', subtitle: 'サブタイトル', issue: '号数', heading: '見出し', body: '本文', caption: 'キャプション',
  caption1: 'キャプション 1', caption2: 'キャプション 2', logo: 'ロゴ', colophon: '奥付',
};

export function slotName(id: string) {
  return slotNames[id] ?? id.replace(/^photo/u, '写真 ');
}

export function assignPhoto(slot: Extract<Slot, { kind: 'image' }>, content: SlotContent | undefined, assetId: string) {
  const crop = content?.kind === 'image' ? content.crop : { fit: slot.fit, focalX: .5, focalY: .5, zoom: 1 };
  return { kind: 'image' as const, assetId, crop };
}

type ImageSlotProps = {
  slot: Extract<Slot, { kind: 'image' }>;
  content?: SlotContent;
  assets: Asset[];
  onChange: (content?: SlotContent) => void;
};

export function ImageSlot({ slot, content, assets, onChange }: ImageSlotProps) {
  const stored = content?.kind === 'image' ? content : undefined;
  const crop = stored?.crop ?? { fit: slot.fit, focalX: .5, focalY: .5, zoom: 1 };
  const asset = assets.find(asset => asset.id === stored?.assetId);
  return <fieldset className="slot-editor">
    <legend>{slotName(slot.id)} {slot.required && <span className="muted">（必須）</span>}</legend>
    <label>使用する写真
      <select value={stored?.assetId ?? ''} onChange={event => onChange(event.target.value
        ? assignPhoto(slot, stored, event.target.value) : undefined)}>
        <option value="">選択してください</option>
        {assets.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
      </select>
    </label>
    {asset && <div className="asset-line">
      <AssetThumbnail key={asset.id} asset={asset} />
      <span>{asset.name}<small>{asset.width} × {asset.height} px</small></span>
    </div>}
    {stored && <div className="editor-stack">
      <label>配置<select value={crop.fit} onChange={event => onChange({
        ...stored, crop: { ...crop, fit: event.target.value as typeof crop.fit },
      })}>
        <option value="cover">枠いっぱいにクロップ</option><option value="contain">写真全体を表示</option>
      </select></label>
      {crop.fit === 'cover' && <>
        <label>水平位置<input type="range" min="0" max="1" step=".01" value={crop.focalX}
          onChange={event => onChange({ ...stored, crop: { ...crop, focalX: Number(event.target.value) } })} /></label>
        <label>垂直位置<input type="range" min="0" max="1" step=".01" value={crop.focalY}
          onChange={event => onChange({ ...stored, crop: { ...crop, focalY: Number(event.target.value) } })} /></label>
        <label>拡大（{crop.zoom}倍）<input type="range" min="1" max="3" step=".05" value={crop.zoom}
          onChange={event => onChange({ ...stored, crop: { ...crop, zoom: Number(event.target.value) } })} /></label>
      </>}
    </div>}
  </fieldset>;
}

export function TextSlot({ slot, value, size, baseSize, onText, onSize }: {
  slot: Extract<Slot, { kind: 'text' }>; value: string; size?: number; baseSize: number;
  onText: (value: string) => void; onSize: (value?: number) => void;
}) {
  const limit = slot.id === 'title' || slot.id === 'subtitle' ? 180 : slot.id === 'issue' ? 120 : maxText;
  return <fieldset className="slot-editor">
    <legend>{slotName(slot.id)} {slot.required && <span className="muted">（必須）</span>}</legend>
    <label>文章<textarea value={value} maxLength={limit} rows={slot.style === 'body' ? 6 : 2}
      onChange={event => onText(event.target.value)} /></label>
    <label>文字サイズ（pt）
      <select value={size ?? ''} onChange={event => onSize(event.target.value ? Number(event.target.value) : undefined)}>
        <option value="">テーマ既定（{baseSize}）</option>
        {Array.from({ length: 24 }, (_, i) => i + 7).map(value => <option key={value}>{value}</option>)}
      </select>
    </label>
  </fieldset>;
}
