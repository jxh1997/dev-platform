import { onMounted, onUnmounted, watch } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import { ElMessageBox } from 'element-plus';
import { isSessionEnding } from '#/store/session-state';
/** 编辑弹窗在路由切换／关闭浏览器时保护草稿；不持久化密码或业务输入。 */
export function useUnsavedChanges(dirty: () => boolean, saving: () => boolean) {
  let confirming = false;
  let finishOnSessionEnd: (() => void) | undefined;
  watch(
    isSessionEnding,
    (ended) => {
      // 已打开的草稿确认框也须随会话结束关闭，避免遮住登录页。
      if (ended && confirming) {
        // close() 仅关闭组件，不保证确认框 Promise 结束；同时释放旧导航。
        finishOnSessionEnd?.();
        ElMessageBox.close();
      }
    },
    { flush: 'sync' },
  );
  const beforeUnload = (event: BeforeUnloadEvent) => {
    if (!isSessionEnding() && (dirty() || saving())) {
      event.preventDefault();
      event.returnValue = '';
    }
  };
  onMounted(() => window.addEventListener('beforeunload', beforeUnload));
  onUnmounted(() => window.removeEventListener('beforeunload', beforeUnload));
  onBeforeRouteLeave(async () => {
    if (isSessionEnding()) return true;
    if (saving()) return false;
    if (!dirty()) return true;
    confirming = true;
    const ended = new Promise<boolean>((resolve) => {
      finishOnSessionEnd = () => resolve(true);
    });
    try {
      const confirmed = ElMessageBox.confirm(
        '离开后将丢失未保存的修改。',
        '放弃修改？',
        {
          confirmButtonText: '放弃修改',
          cancelButtonText: '继续编辑',
        },
      ).then(
        () => true,
        () => isSessionEnding(),
      );
      return await Promise.race([confirmed, ended]);
    } finally {
      confirming = false;
      finishOnSessionEnd = undefined;
    }
  });
}
