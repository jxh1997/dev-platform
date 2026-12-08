import type { Router } from 'vue-router';
import { isNavigationFailure, NavigationFailureType } from 'vue-router';
import { shallowRef } from 'vue';
import { LOGIN_PATH } from '@vben/constants';
import { resetAllStores } from '@vben/stores';
import { coreRouteNames } from '#/router/routes';
import { coreRoutes } from '#/router/routes/core';

let revision = 0;
const ending = shallowRef(false);
export const isSessionEnding = () => ending.value;
export const sessionRevision = () => revision;

/** 清除身份、授权、标签缓存及动态路由；不发送退出请求，避免错误拦截递归。 */
export function clearSessionState(router: Router, ended = false) {
  revision++;
  ending.value = ended;
  for (const route of router.getRoutes()) {
    if (
      route.name &&
      !coreRouteNames.includes(route.name) &&
      route.name !== 'FallbackNotFound'
    )
      router.removeRoute(route.name);
  }
  const root = coreRoutes.find((route) => route.name === 'Root');
  if (root) {
    router.removeRoute('Root');
    // 生成器会修改 Root.children，重新注册空容器，不能复用上个账号的子树。
    router.addRoute({ ...root, children: [] });
  }
  resetAllStores();
}

/** 会话已确认结束，草稿守卫不得继续保留旧身份页面；只在实际到达登录页后报告完成。 */
export async function endSession(router: Router, returnPath?: string) {
  clearSessionState(router, true);
  const revision = sessionRevision();
  const failure = await router.replace({
    path: LOGIN_PATH,
    query: returnPath ? { redirect: encodeURIComponent(returnPath) } : {},
  });
  return (
    revision === sessionRevision() &&
    (!failure ||
      isNavigationFailure(failure, NavigationFailureType.duplicated)) &&
    router.currentRoute.value.path === LOGIN_PATH
  );
}
