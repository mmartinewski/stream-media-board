import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  clampCrop,
  getImageLayout,
  resizeCropAroundCenter,
  type CropRect,
} from '../../lib/imageCrop';

interface Props {
  src: string;
  crop: CropRect | null;
  onCropChange: (crop: CropRect) => void;
  onNaturalReady: (width: number, height: number) => void;
  imageAlt: string;
  zoomLabel: string;
  helpText: string;
  className?: string;
}

export default function SquareImageCropper({
  src,
  crop,
  onCropChange,
  onNaturalReady,
  imageAlt,
  zoomLabel,
  helpText,
  className = '',
}: Props) {
  const imgRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    startCrop: CropRect;
  } | null>(null);
  const [, bump] = useState(0);
  const zoomId = useId();
  const relayout = useCallback(() => bump((n) => n + 1), []);

  useEffect(() => {
    const onResize = () => relayout();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [relayout]);

  useEffect(() => {
    relayout();
  }, [crop, relayout]);

  const onPointerDown = (event: React.PointerEvent) => {
    const img = imgRef.current;
    if (!img || img.naturalWidth === 0 || !crop) return;
    event.preventDefault();
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      startCrop: { ...crop },
    };
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    const img = imgRef.current;
    if (!drag || !img) return;
    const layout = getImageLayout(img);
    const dx = (event.clientX - drag.startX) / layout.ratio;
    const dy = (event.clientY - drag.startY) / layout.ratio;
    onCropChange(
      clampCrop(
        {
          x: drag.startCrop.x + dx,
          y: drag.startCrop.y + dy,
          width: drag.startCrop.width,
          height: drag.startCrop.height,
        },
        layout.nw,
        layout.nh,
      ),
    );
  };

  const onPointerUp = (event: React.PointerEvent) => {
    if ((event.target as HTMLElement).hasPointerCapture?.(event.pointerId)) {
      (event.target as HTMLElement).releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
  };

  const box = useMemo(() => {
    if (!crop) return null;
    const img = imgRef.current;
    if (!img || img.naturalWidth === 0) return null;
    const layout = getImageLayout(img);
    return {
      left: layout.ox + crop.x * layout.ratio,
      top: layout.oy + crop.y * layout.ratio,
      width: crop.width * layout.ratio,
      height: crop.height * layout.ratio,
    };
  }, [crop, src, relayout]);

  const zoom = useMemo(() => {
    const img = imgRef.current;
    if (!img || !crop || img.naturalWidth === 0) return 100;
    const maxSide = Math.min(img.naturalWidth, img.naturalHeight);
    return Math.round((maxSide / crop.width) * 100);
  }, [crop, src, relayout]);

  const onZoomChange = (nextZoom: number) => {
    const img = imgRef.current;
    if (!img || !crop || img.naturalWidth === 0) return;
    const maxSide = Math.min(img.naturalWidth, img.naturalHeight);
    const clampedZoom = Math.max(100, Math.min(500, nextZoom));
    const nextSide = maxSide / (clampedZoom / 100);
    onCropChange(
      resizeCropAroundCenter(crop, nextSide, img.naturalWidth, img.naturalHeight),
    );
  };

  return (
    <div className={'max-w-full rounded-md border border-surface bg-bg-soft p-2 ' + className}>
      <div className="relative inline-block max-w-full">
        <img
          ref={imgRef}
          src={src}
          alt={imageAlt}
          className="block max-h-72 w-auto max-w-full select-none"
          onLoad={() => {
            const img = imgRef.current;
            if (img) {
              onNaturalReady(img.naturalWidth, img.naturalHeight);
            }
            relayout();
          }}
          draggable={false}
        />
        {crop && box ? (
          <div
            className="pointer-events-auto absolute cursor-grab border-2 border-accent shadow-md active:cursor-grabbing"
            style={{
              left: box.left,
              top: box.top,
              width: box.width,
              height: box.height,
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          />
        ) : null}
      </div>
      {crop ? (
        <div className="mt-3 max-w-md">
          <label htmlFor={zoomId} className="block text-xs font-medium text-text-muted">
            {zoomLabel}: {zoom}%
          </label>
          <input
            id={zoomId}
            type="range"
            min={100}
            max={500}
            value={zoom}
            onChange={(event) => onZoomChange(Number(event.target.value))}
            className="mt-1 w-full accent-accent"
          />
        </div>
      ) : null}
      <p className="mt-2 text-xs text-text-muted">{helpText}</p>
    </div>
  );
}
