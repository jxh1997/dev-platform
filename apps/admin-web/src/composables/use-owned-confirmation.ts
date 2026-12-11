import {
  h,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  watch,
} from 'vue';
import { ElMessageBox, type ElMessageBoxOptions } from 'element-plus';
import { isSessionEnding } from '#/store/session-state';
export interface ConfirmationOptions {
  message: string;
  title: string;
  confirmButtonText?: string;
  cancelButtonText?: string;
  type?: ElMessageBoxOptions['type'];
}
/** 只管理当前组件的确认实例，不全局关闭其他组件的弹窗。 */
export function useOwnedConfirmation() {
  let disposed = false;
  let active = true;
  let pending:
    | {
        promise: Promise<boolean>;
        finish: (confirmed: boolean) => void;
        cancel: () => void;
      }
    | undefined;

  function confirm(options: ConfirmationOptions): Promise<boolean> {
    if (disposed || !active || isSessionEnding()) return Promise.resolve(false);
    if (pending) return pending.promise;
    let resolve!: (confirmed: boolean) => void;
    const promise = new Promise<boolean>((done) => {
      resolve = done;
    });
    let closeOwned: (() => void) | undefined;
    let cancelled = false,
      settled = false,
      closeRequested = false;
    const closeConfirmation = () => {
      if (!closeOwned || closeRequested) return;
      closeRequested = true;
      closeOwned();
    };
    const current = {
      promise,
      finish(confirmed: boolean) {
        if (settled) return;
        settled = true;
        if (pending === current) pending = undefined;
        resolve(confirmed);
      },
      cancel() {
        cancelled = true;
        current.finish(false);
        closeConfirmation();
      },
    };
    pending = current;
    const { message, title, ...buttons } = options;
    void ElMessageBox.confirm(
      ({ close }) => {
        // Element Plus 的消息函数提供该实例的操作句柄，避免全局 close() 误关其他确认。
        closeOwned = close;
        if (cancelled) void nextTick(closeConfirmation);
        return h('span', message);
      },
      title,
      buttons,
    ).then(
      () => current.finish(true),
      () => current.finish(false),
    );
    return promise;
  }
  watch(
    isSessionEnding,
    (ended) => {
      if (ended) pending?.cancel();
    },
    { flush: 'sync' },
  );
  const cancel = () => pending?.cancel();
  onActivated(() => {
    active = true;
  });
  onDeactivated(() => {
    active = false;
    cancel();
  });
  onBeforeUnmount(() => {
    disposed = true;
    cancel();
  });
  return { confirm, cancel };
}
