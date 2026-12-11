import { createApp, defineComponent, h } from 'vue';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';
import { ElMessageBox } from 'element-plus';
import { useUnsavedChanges } from '../../src/views/system/use-unsaved-changes';

let open: (() => Promise<boolean>) | undefined;
let unmount: (() => void) | undefined;
let result: boolean | null = null;
/** Browser-only fixture: exercise the real composable's unmount ownership with an independent confirmation. */
export async function mountProbe() {
  result = null;
  const component = defineComponent({
    setup() {
      const guard = useUnsavedChanges(
        () => true,
        () => false,
      );
      open = () => guard.confirmDiscard('卸载前的独立草稿');
      return () => h('span', '草稿生命周期夹具');
    },
  });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component }],
  });
  const host = document.createElement('div');
  document.body.append(host);
  const app = createApp({ render: () => h(RouterView) });
  app.use(router);
  app.mount(host);
  await router.isReady();
  unmount = () => {
    app.unmount();
    host.remove();
    open = undefined;
  };
}
export function openConfirmations() {
  if (!open) throw new Error('Probe not mounted');
  void open().then((value) => {
    result = value;
  });
  void ElMessageBox.confirm('其他组件的确认不能被误关', '保留的独立确认').catch(
    () => undefined,
  );
}
export function unmountProbe() {
  unmount?.();
  unmount = undefined;
}
export function confirmationResult() {
  return result;
}
