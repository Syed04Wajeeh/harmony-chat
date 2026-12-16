import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { MAX_ZOOM, clampOffset, cropRect, scaleOf, type CropState } from '../../lib/crop.js';
import { Modal } from '../Overlay.js';

const SHAPES = {
  avatar: {
    title: 'Crop your picture',
    viewport: { width: 240, height: 240 },
    output: { width: 256, height: 256 },
    type: 'image/png',
  },
  /** As wide for its height as the strip at the top of a profile card. */
  banner: {
    title: 'Crop your banner',
    viewport: { width: 300, height: 105 },
    output: { width: 960, height: 336 },
    type: 'image/webp',
  },
} as const;

/** Arrow keys move the picture this many pixels. */
const STEP = 8;

interface Props {
  shape: keyof typeof SHAPES;
  file: File | null;
  onCancel: () => void;
  onCropped: (blob: Blob) => void;
}

/** Drag or use the arrow keys to position, and zoom to size. Animated pictures are never sent here: a canvas keeps one frame. */
export function CropDialog({ shape, file, onCancel, onCropped }: Props) {
  const { title, viewport, output, type } = SHAPES[shape];
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setImage(img);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    };
    img.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const state: CropState | null = image && {
    viewport,
    imageWidth: image.naturalWidth,
    imageHeight: image.naturalHeight,
    zoom,
    offsetX: offset.x,
    offsetY: offset.y,
  };
  const clamped = state ? clampOffset(state) : { offsetX: 0, offsetY: 0 };

  function moveTo(offsetX: number, offsetY: number) {
    if (!state) return;
    const next = clampOffset({ ...state, offsetX, offsetY });
    setOffset({ x: next.offsetX, y: next.offsetY });
  }

  function move(event: PointerEvent) {
    if (!drag.current) return;
    moveTo(
      drag.current.ox + event.clientX - drag.current.x,
      drag.current.oy + event.clientY - drag.current.y,
    );
  }

  function nudge(event: KeyboardEvent) {
    const steps: Record<string, [number, number]> = {
      ArrowLeft: [-STEP, 0],
      ArrowRight: [STEP, 0],
      ArrowUp: [0, -STEP],
      ArrowDown: [0, STEP],
    };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    moveTo(clamped.offsetX + step[0], clamped.offsetY + step[1]);
  }

  function confirm() {
    if (!image || !state) return;
    const rect = cropRect(state);
    const canvas = document.createElement('canvas');
    canvas.width = output.width;
    canvas.height = output.height;
    canvas
      .getContext('2d')
      ?.drawImage(
        image,
        rect.x,
        rect.y,
        rect.width,
        rect.height,
        0,
        0,
        output.width,
        output.height,
      );
    canvas.toBlob((blob) => blob && onCropped(blob), type, 0.9);
  }

  return (
    <Modal open={file !== null} onOpenChange={(open) => !open && onCancel()} title={title}>
      <div className="crop">
        <div
          className="crop-viewport"
          style={viewport}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = {
              x: event.clientX,
              y: event.clientY,
              ox: clamped.offsetX,
              oy: clamped.offsetY,
            };
          }}
          onPointerMove={move}
          onPointerUp={() => (drag.current = null)}
          onKeyDown={nudge}
          tabIndex={0}
          role="application"
          aria-label="Drag the picture, or use the arrow keys, to position it"
        >
          {image && state && (
            <img
              src={image.src}
              alt=""
              draggable={false}
              style={{
                width: image.naturalWidth * scaleOf(state),
                height: image.naturalHeight * scaleOf(state),
                transform: `translate(calc(-50% + ${String(clamped.offsetX)}px), calc(-50% + ${String(clamped.offsetY)}px))`,
              }}
            />
          )}
          {shape === 'avatar' && <span className="crop-mask" aria-hidden="true" />}
        </div>
        <label className="field">
          <span>Zoom</span>
          <input
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={zoom}
            onChange={(event) => setZoom(Number(event.target.value))}
          />
        </label>
      </div>
      <div className="modal-actions">
        <button className="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="button button-primary" onClick={confirm} disabled={!image}>
          Use this crop
        </button>
      </div>
    </Modal>
  );
}
