/** Error codes shared by the kernel, the SDK and the apps. */
export type ErrorCode =
  | 'ENOENT' | 'EEXIST' | 'ENOTDIR' | 'EISDIR' | 'ENOTEMPTY'
  | 'EACCES' | 'EINVAL' | 'EBADF' | 'EMFILE' | 'ENOSPC' | 'ENOMEM'
  | 'ENAMETOOLONG' | 'EBUSY' | 'ENOAPP' | 'ENOSYS' | 'EIO';

/** An error a syscall can fail with. `code` is the only thing apps should look at. */
export class SysError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'SysError';
    this.code = code;
  }
}

/** Throw a SysError. Used by kernel internals instead of `throw new SysError(...)`. */
export function fail(code: ErrorCode, message?: string): never {
  throw new SysError(code, message);
}

/** Convert anything thrown into a SysError, defaulting to EIO for programming errors. */
export function asSysError(err: unknown): SysError {
  return err instanceof SysError ? err : new SysError('EIO', String(err));
}
