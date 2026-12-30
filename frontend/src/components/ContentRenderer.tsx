import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  CONTENT_CANVAS_HEIGHT,
  CONTENT_CANVAS_WIDTH,
  CONTENT_SAFE_MARGIN_X_PERCENT,
  CONTENT_SAFE_MARGIN_Y_PERCENT,
  contentFontStack,
  type ContentTextLayer,
} from '../lib/contentPanels';

export interface ContentFontResource {
  family: string;
  slug: string;
}

export interface ActiveContentGuide {
  axis: 'x' | 'y';
  percent: number;
}

const FIXED_GUIDE_POSITIONS = [100 / 3, 50, 200 / 3];

const loadedFontSlugs = new Set<string>();

export function useContentFontLinks(fonts: ContentFontResource[]): void {
  useEffect(() => {
    for (const font of fonts) {
      if (loadedFontSlugs.has(font.slug)) continue;
      const id = `content-font-${font.slug}`;
      if (!document.getElementById(id)) {
        const link = document.createElement('link');
        link.id = id;
        link.rel = 'stylesheet';
        link.href = `/api/content-fonts/${encodeURIComponent(font.slug)}/font.css`;
        document.head.appendChild(link);
      }
      loadedFontSlugs.add(font.slug);
    }
  }, [fonts]);
}

interface LayerTextProps {
  layer: ContentTextLayer;
}

function shadowCss(layer: ContentTextLayer): string {
  if (!layer.shadow) return 'none';
  const hex = /^#[0-9a-fA-F]{6}$/.test(layer.shadow_color) ? layer.shadow_color : '#000000';
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const opacity = Math.min(100, Math.max(0, layer.shadow_opacity)) / 100;
  return `${layer.shadow_offset_x}px ${layer.shadow_offset_y}px ${layer.shadow_blur}px rgba(${r}, ${g}, ${b}, ${opacity})`;
}

function LayerText({ layer }: LayerTextProps) {
  const chars = Array.from(layer.text);
  const effect = layer.effect;
  const [visibleUpTo, setVisibleUpTo] = useState(effect === 'typewriter' ? -1 : chars.length);

  useEffect(() => {
    if (effect !== 'typewriter') {
      setVisibleUpTo(chars.length);
      return;
    }
    const loopMs = Math.max(500, layer.loop_seconds * 1000);
    const stepMs = Math.max(0, layer.stagger_seconds * 1000);
    const hideAtMs = Math.max(0, Math.min(loopMs - 30, loopMs - stepMs));
    const timers: Array<ReturnType<typeof setTimeout>> = [];

    const runCycle = () => {
      for (const timer of timers.splice(0)) clearTimeout(timer);
      setVisibleUpTo(-1);
      chars.forEach((_, index) => {
        const delay = index * stepMs;
        if (delay < hideAtMs) {
          timers.push(setTimeout(() => setVisibleUpTo(index), delay));
        }
      });
      timers.push(setTimeout(() => setVisibleUpTo(-1), hideAtMs));
      timers.push(setTimeout(runCycle, loopMs));
    };
    runCycle();
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [chars.length, effect, layer.loop_seconds, layer.stagger_seconds, layer.text]);

  const style: CSSProperties = {
    fontFamily: contentFontStack(layer.font_family),
    fontSize: `${layer.font_size}px`,
    fontWeight: layer.bold ? 700 : 400,
    fontStyle: layer.italic ? 'italic' : 'normal',
    textDecoration: [
      layer.underline ? 'underline' : '',
      layer.strikethrough ? 'line-through' : '',
    ]
      .filter(Boolean)
      .join(' ') || 'none',
    color: layer.color,
    textShadow: shadowCss(layer),
    textAlign: layer.text_align,
    ['--content-loop-duration' as string]: `${layer.loop_seconds}s`,
    ['--content-stagger-step' as string]: `${layer.stagger_seconds}s`,
  };

  const effectClass =
    effect === 'none'
      ? 'content-effect-none'
      : effect === 'drop'
        ? 'content-effect-drop'
        : effect === 'typewriter'
          ? 'content-effect-typewriter'
          : 'content-effect-slam';

  const inner = (
    <span className={`content-layer-text ${effectClass}`} style={style}>
      {effect === 'typewriter'
        ? chars.map((char, index) => (
            <span
              key={`${char}-${index}`}
              className={
                `content-char${char === ' ' ? ' content-char-space' : ''}` +
                (index <= visibleUpTo ? ' is-visible' : '')
              }
              style={{ ['--content-char-index' as string]: index } as CSSProperties}
            >
              {char === ' ' ? '\u00A0' : char}
            </span>
          ))
        : effect === 'slam'
          ? layer.text
          : chars.map((char, index) => (
              <span
                key={`${char}-${index}`}
                className={`content-char${char === ' ' ? ' content-char-space' : ''}`}
                style={{ ['--content-char-index' as string]: index } as CSSProperties}
              >
                {char === ' ' ? '\u00A0' : char}
              </span>
            ))}
    </span>
  );
  return inner;
}

function anchorTransform(layer: ContentTextLayer): string {
  const x = layer.anchor_horizontal === 'center' ? -50 : layer.anchor_horizontal === 'right' ? -100 : 0;
  const y = layer.anchor_vertical === 'middle' ? -50 : layer.anchor_vertical === 'bottom' ? -100 : 0;
  return `translate(${x}%, ${y}%)`;
}

function slamOrigin(layer: ContentTextLayer): string {
  const x = layer.anchor_horizontal === 'center' ? '50%' : layer.anchor_horizontal === 'right' ? '100%' : '0%';
  const y = layer.anchor_vertical === 'middle' ? '50%' : layer.anchor_vertical === 'bottom' ? '100%' : '0%';
  return `${x} ${y}`;
}

interface ContentStageProps {
  layers: ContentTextLayer[];
  backgroundUrl: string | null;
  fonts?: ContentFontResource[];
  className?: string;
  showTransparencyGrid?: boolean;
  selectedLayerId?: string | null;
  editing?: boolean;
  showGuides?: boolean;
  activeGuides?: ActiveContentGuide[];
  onLayerPointerDown?: (layerId: string, event: ReactPointerEvent<HTMLDivElement>) => void;
}

/**
 * Shared renderer used by the editor preview and the OBS overlay. The design
 * canvas is always 1920×1080 and is scaled uniformly to fit its 16:9 wrapper.
 */
export default function ContentStage({
  layers,
  backgroundUrl,
  fonts = [],
  className = '',
  showTransparencyGrid = false,
  selectedLayerId = null,
  editing = false,
  showGuides = false,
  activeGuides = [],
  onLayerPointerDown,
}: ContentStageProps) {
  useContentFontLinks(fonts);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.25);

  useLayoutEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const update = () => setScale(el.clientWidth / CONTENT_CANVAS_WIDTH);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={wrapperRef}
      className={`relative aspect-video w-full overflow-hidden ${showTransparencyGrid ? 'content-transparency-grid' : ''} ${className}`}
      data-content-stage=""
    >
      <div
        className="absolute left-0 top-0 origin-top-left overflow-hidden"
        style={{
          width: CONTENT_CANVAS_WIDTH,
          height: CONTENT_CANVAS_HEIGHT,
          transform: `scale(${scale})`,
        }}
      >
        {backgroundUrl ? (
          <img
            src={backgroundUrl}
            alt=""
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover"
          />
        ) : null}
        {layers.map((layer) => {
          const selected = editing && selectedLayerId === layer.id;
          return (
            <div
              key={layer.id}
              data-content-layer-id={layer.id}
              onPointerDown={
                editing && onLayerPointerDown
                  ? (event) => onLayerPointerDown(layer.id, event)
                  : undefined
              }
              className={
                'content-layer absolute select-none' +
                (editing ? ' cursor-move touch-none' : '') +
                (selected ? ' is-selected' : '')
              }
              style={{
                left: `${layer.x_percent}%`,
                top: `${layer.y_percent}%`,
                transform: anchorTransform(layer),
                ['--content-slam-origin' as string]: slamOrigin(layer),
              } as CSSProperties}
            >
              <LayerText layer={layer} />
            </div>
          );
        })}
        {editing && showGuides ? (
          <div className="pointer-events-none absolute inset-0 z-20" data-content-guides="">
            {FIXED_GUIDE_POSITIONS.map((position) => (
              <div
                key={`fixed-v-${position}`}
                className={
                  'content-guide-v ' +
                  (Math.abs(position - 50) < 0.001
                    ? 'content-guide-center'
                    : 'content-guide-third')
                }
                style={{ left: `${position}%` }}
              />
            ))}
            {FIXED_GUIDE_POSITIONS.map((position) => (
              <div
                key={`fixed-h-${position}`}
                className={
                  'content-guide-h ' +
                  (Math.abs(position - 50) < 0.001
                    ? 'content-guide-center'
                    : 'content-guide-third')
                }
                style={{ top: `${position}%` }}
              />
            ))}
            <div
              className="content-safe-area"
              data-content-safe-area=""
              style={{
                top: `${CONTENT_SAFE_MARGIN_Y_PERCENT}%`,
                bottom: `${CONTENT_SAFE_MARGIN_Y_PERCENT}%`,
                left: `${CONTENT_SAFE_MARGIN_X_PERCENT}%`,
                right: `${CONTENT_SAFE_MARGIN_X_PERCENT}%`,
              }}
            />
          </div>
        ) : null}
        {editing
          ? activeGuides.map((guide) => (
              <div
                key={`active-${guide.axis}`}
                className={
                  guide.axis === 'x'
                    ? 'content-active-guide content-active-guide-v'
                    : 'content-active-guide content-active-guide-h'
                }
                style={guide.axis === 'x' ? { left: `${guide.percent}%` } : { top: `${guide.percent}%` }}
                data-active-guide={guide.axis}
              />
            ))
          : null}
      </div>
    </div>
  );
}
