import type { CSSProperties } from 'react';

const WIDTHS = [62, 84, 48, 73, 56, 90];

interface Props {
  /** `messages` has an avatar and two lines, `rows` is for lists, `blocks` for dashboards. */
  kind?: 'messages' | 'rows' | 'blocks';
  count?: number;
  label?: string;
}

/** Grey shapes in place of content that is loading. They stay hidden at first: most loads are quick. */
export function Skeleton({ kind = 'rows', count = 4, label = 'Loading…' }: Props) {
  return (
    <div className={`skeleton skeleton-${kind}`} role="status">
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className="skeleton-item"
          aria-hidden="true"
          style={
            { '--skeleton-width': `${String(WIDTHS[index % WIDTHS.length])}%` } as CSSProperties
          }
        >
          {kind !== 'blocks' && <i />}
          {kind !== 'blocks' && <b />}
        </div>
      ))}
    </div>
  );
}
