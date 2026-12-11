export interface BootProps {
  phase: 'booting' | 'ready' | 'error';
  stepLabel: string;
  error: string;
  onRetry: () => void;
  onReinstall: () => void;
}

export function Boot({ phase, stepLabel, error, onRetry, onReinstall }: BootProps) {
  const done = phase === 'ready';
  return (
    <div id="boot" className={`boot${done ? ' is-done' : ''}`}>
      <div className="boot-logo">
        <svg viewBox="0 0 48 48" width="72" height="72" aria-hidden="true">
          <rect x="2" y="2" width="44" height="44" rx="12" fill="#0a84ff" />
          <path d="M15 33V15m0 8h18m0 10V15" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
        </svg>
        <div className="boot-name">JS Anything</div>
      </div>

      {phase === 'error' ? (
        <div className="boot-error">
          <div className="boot-error-title">启动失败</div>
          <pre className="boot-error-text">{error}</pre>
          <div className="boot-actions">
            <button type="button" className="msgbox-button" onClick={onRetry}>
              重试
            </button>
            <button type="button" className="msgbox-button primary" onClick={onReinstall}>
              重装系统
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="boot-bar">
            <div className={`boot-bar-fill${stepLabel ? ' is-active' : ''}`} />
          </div>
          <div className="boot-step">{stepLabel}</div>
        </>
      )}
    </div>
  );
}
