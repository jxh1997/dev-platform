import { onMounted, onUnmounted } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import { useOwnedConfirmation } from '#/composables/use-owned-confirmation';
import { isSessionEnding } from '#/store/session-state';
/** 保护编辑草稿；本地关闭和路由离开共用所属确认生命周期。 */
export function useUnsavedChanges(dirty: () => boolean, saving: () => boolean) {
  const owned = useOwnedConfirmation();
  const confirmDiscard = (message: string) =>
    owned.confirm({
      message,
      title: '放弃修改？',
      confirmButtonText: '放弃修改',
      cancelButtonText: '继续编辑',
    });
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
    const confirmed = await confirmDiscard('离开后将丢失未保存的修改。');
    return isSessionEnding() || confirmed;
  });
  return { confirmDiscard };
}
