import { onActivated, onBeforeUnmount, onDeactivated, ref, watch } from 'vue';
import { onBeforeRouteLeave, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { isSessionEnding, sessionRevision } from '#/store/session-state';
import { useOwnedConfirmation } from './use-owned-confirmation';
interface DeleteTarget {
  id: string;
  version: number;
  title: string;
  message: string;
}
interface DeleteJob {
  id: string;
  version: number;
  current: () => boolean;
  session: number;
  phase: 'confirm' | 'request';
}
/** 页面层删除交互；发送后不承诺撤销服务端写入。 */
export function useListDeletion(options: {
  request: (
    id: string,
    version: number,
    feedback?: () => boolean,
  ) => Promise<unknown>;
  reload: () => Promise<void>;
  invalidate: () => void;
  success: string;
}) {
  const owned = useOwnedConfirmation(),
    router = useRouter(),
    pending = ref('');
  let active = true,
    disposed = false,
    epoch = 0,
    refreshNeeded = false,
    leaving = false;
  let job: DeleteJob | undefined;
  function captureCurrent() {
    const generation = epoch,
      session = sessionRevision();
    return () =>
      !disposed &&
      active &&
      !isSessionEnding() &&
      epoch === generation &&
      sessionRevision() === session;
  }
  function invalidateScope(endSession = false) {
    epoch++;
    refreshNeeded = true;
    options.invalidate();
    owned.cancel();
    // 确认尚未写入，可立即释放。已发请求保留锁，直到完成；会话更换则隔离旧任务。
    if (endSession || job?.phase === 'confirm') {
      job = undefined;
      pending.value = '';
    }
  }
  async function run(target: DeleteTarget) {
    if (pending.value || !captureCurrent()()) return;
    const current: DeleteJob = {
      id: target.id,
      version: target.version,
      current: captureCurrent(),
      session: sessionRevision(),
      phase: 'confirm',
    };
    job = current;
    pending.value = current.id;
    try {
      const confirmed = await owned.confirm({
        message: target.message,
        title: target.title,
        type: 'warning',
        confirmButtonText: '确认删除',
        cancelButtonText: '取消',
      });
      if (!confirmed || job !== current || !current.current()) return;
      current.phase = 'request';
      await options.request(current.id, current.version, current.current);
      if (job !== current || !current.current()) {
        if (job === current) refreshNeeded = true;
        return;
      }
      ElMessage.success(options.success);
      await options.reload();
    } catch {
      // 请求层仍处理认证与当前范围的错误提示；失败不改 version、不返回假成功。
      if (job === current && !current.current()) refreshNeeded = true;
    } finally {
      if (job === current) {
        job = undefined;
        pending.value = '';
        // 返回缓存页早于请求结束时，完成后重新读当前筛选；不复用旧响应数据。
        if (
          refreshNeeded &&
          active &&
          !disposed &&
          !isSessionEnding() &&
          current.session === sessionRevision()
        ) {
          refreshNeeded = false;
          void options.reload();
        }
      }
    }
  }
  onBeforeRouteLeave(() => {
    leaving = true;
    invalidateScope();
  });
  const removeAfterEach = router.afterEach((_to, _from, failure) => {
    if (!leaving) return;
    leaving = false;
    if (failure && active && !disposed && !isSessionEnding()) {
      refreshNeeded = false;
      void options.reload();
    }
  });
  onDeactivated(() => {
    active = false;
    invalidateScope();
  });
  onActivated(() => {
    active = true;
    if (refreshNeeded && !isSessionEnding()) {
      refreshNeeded = false;
      void options.reload();
    }
  });
  watch(
    isSessionEnding,
    (ended) => {
      if (ended) invalidateScope(true);
    },
    { flush: 'sync' },
  );
  onBeforeUnmount(() => {
    disposed = true;
    active = false;
    invalidateScope();
    removeAfterEach();
  });
  return { pending, run, captureCurrent };
}
