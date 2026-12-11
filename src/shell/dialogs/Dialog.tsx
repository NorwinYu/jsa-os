import type { DialogRequest, DialogResult } from '../../shared/protocol';
import { MessageBox } from './MessageBox';

export interface DialogProps {
  request: DialogRequest;
  onResult: (result: DialogResult) => void;
}

/** Dialogs attached to a window (spec-ui 7.1). File dialogs arrive with the disk. */
export function Dialog({ request, onResult }: DialogProps) {
  if (request.kind === 'message') {
    return <MessageBox options={request.options} onResult={onResult} />;
  }

  const title = request.kind === 'openFile' ? '打开' : '存储';
  return (
    <div className="msgbox" role="dialog" aria-modal="true">
      <div className="msgbox-title">{title}</div>
      <div className="msgbox-text">文件对话框将在存储阶段加入。</div>
      <div className="msgbox-buttons">
        <button type="button" className="msgbox-button primary" onClick={() => onResult(null)}>
          取消
        </button>
      </div>
    </div>
  );
}
