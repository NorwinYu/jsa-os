import type { DialogRequest, DialogResult } from '../../shared/protocol';
import type { Kernel } from '../../kernel/kernel';
import { FileDialog } from './FileDialog';
import type { Language } from '../../shared/i18n';
import { MessageBox } from './MessageBox';

export interface DialogProps {
  request: DialogRequest;
  kernel: Kernel;
  language: Language;
  onResult: (result: DialogResult) => void;
}

/** Dialogs attached to a window (spec-ui 7.1). File dialogs arrive with the disk. */
export function Dialog({ request, kernel, language, onResult }: DialogProps) {
  if (request.kind === 'message') {
    return <MessageBox options={request.options} onResult={onResult} />;
  }
  return <FileDialog request={request} kernel={kernel} language={language} onResult={onResult} />;
}
