import { useEffect, useRef } from 'react';
import type { MessageOptions } from '../../shared/protocol';

export interface MessageBoxProps {
  options: MessageOptions;
  onResult: (index: number) => void;
}

/** The shared alert panel: used inside windows and as a system prompt (spec-ui 7.2). */
export function MessageBox({ options, onResult }: MessageBoxProps) {
  const buttons = options.buttons && options.buttons.length > 0 ? options.buttons : ['好'];
  const last = buttons.length - 1;
  const defaultRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    defaultRef.current?.focus();
  }, []);

  const icon = options.kind === 'warning' ? '!' : options.kind === 'error' ? '×' : null;

  return (
    <div
      className="msgbox"
      role="dialog"
      aria-modal="true"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onResult(0);
        } else if (event.key === 'Enter') {
          event.preventDefault();
          onResult(last);
        }
      }}
    >
      <div className="msgbox-title">
        {icon ? <span className={`msgbox-icon msgbox-icon-${options.kind ?? 'info'}`}>{icon}</span> : null}
        {options.title}
      </div>
      {options.message ? <div className="msgbox-text">{options.message}</div> : null}
      <div className="msgbox-buttons">
        {buttons.map((label, index) => (
          <button
            key={`${label}-${index}`}
            ref={index === last ? defaultRef : undefined}
            type="button"
            className={index === last ? 'msgbox-button primary' : 'msgbox-button'}
            onClick={() => onResult(index)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
