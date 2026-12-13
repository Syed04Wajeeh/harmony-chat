import { useRef, useState } from 'react';
import { CheckIcon, CopyIcon } from './Icons.js';

/** Text to paste somewhere else, with a copy button. */
export function CodeBox({
  label,
  value,
  rows = 4,
  action = 'Copy',
}: {
  label: string;
  value: string;
  rows?: number;
  action?: string;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const done = copied === value;
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
    } catch {
      // Not every browser may write to the clipboard; the text is ready to copy by hand.
      field.current?.select();
    }
  }
  return (
    <div className="code-box">
      <textarea
        ref={field}
        readOnly
        rows={rows}
        aria-label={label}
        value={value}
        spellCheck={false}
        onFocus={(event) => event.currentTarget.select()}
      />
      <button type="button" className="button button-primary" onClick={() => void copy()}>
        {done ? <CheckIcon width={18} height={18} /> : <CopyIcon width={18} height={18} />}
        {done ? 'Copied' : action}
      </button>
    </div>
  );
}
