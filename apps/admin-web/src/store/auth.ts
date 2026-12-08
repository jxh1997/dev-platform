import { ref } from 'vue';
import { useRouter } from 'vue-router';

import { LOGIN_PATH } from '@vben/constants';
import { preferences } from '@vben/preferences';
import { useAccessStore, useUserStore } from '@vben/stores';

import { ElNotification } from 'element-plus';
import { defineStore } from 'pinia';

import type { AuthApi } from '#/api/core/auth';

import { getAccessCodesApi, getUserInfoApi, loginApi, logoutApi } from '#/api';
import { $t } from '#/locales';
import { generateAccess } from '#/router/access';
import { accessRoutes } from '#/router/routes';
import {
  clearSessionState,
  endSession,
  sessionRevision,
} from './session-state';
type LoginUserInfo = Awaited<ReturnType<typeof getUserInfoApi>>;

export const useAuthStore = defineStore('auth', () => {
  const accessStore = useAccessStore();
  const userStore = useUserStore();
  const router = useRouter();

  const loginLoading = ref(false);
  const logoutLoading = ref(false);
  const logoutError = ref('');

  async function invalidateSession() {
    if (!(await endSession(router)))
      throw new Error('会话已结束，但登录页跳转未完成');
  }

  async function authLogin(
    params: AuthApi.LoginParams,
    onSuccess?: () => Promise<void> | void,
  ) {
    if (loginLoading.value || logoutLoading.value || logoutError.value)
      return { userInfo: null };
    clearSessionState(router);
    const revision = sessionRevision();
    let issued = false;
    let userInfo: null | LoginUserInfo = null;
    loginLoading.value = true;
    try {
      const { accessToken } = await loginApi(params);
      if (revision !== sessionRevision())
        throw new Error('认证状态已变化，请重新登录');
      if (!accessToken) throw new Error('登录未返回有效凭证');
      issued = true;
      accessStore.setAccessToken(accessToken);
      // 等待并行读取全部结束，失败时不留下仍会回写旧身份的请求。
      const [profile, permissions] = await Promise.allSettled([
        getUserInfoApi(),
        getAccessCodesApi(),
      ]);
      if (profile.status === 'rejected') throw profile.reason;
      if (permissions.status === 'rejected') throw permissions.reason;
      if (revision !== sessionRevision())
        throw new Error('认证状态已变化，请重新登录');
      userInfo = profile.value;
      userStore.setUserInfo(userInfo);
      accessStore.setAccessCodes(permissions.value);
      if (!userInfo.mustChangePassword) {
        const { accessibleMenus, accessibleRoutes } = await generateAccess({
          roles: userInfo.roles ?? [],
          router,
          routes: accessRoutes,
        });
        if (revision !== sessionRevision())
          throw new Error('认证状态已变化，请重新登录');
        accessStore.setAccessMenus(accessibleMenus);
        accessStore.setAccessRoutes(accessibleRoutes);
        accessStore.setIsAccessChecked(true);
      }
      if (onSuccess) await onSuccess();
      else
        await router.push(
          userInfo.mustChangePassword
            ? '/auth/change-password'
            : userInfo.homePath || preferences.app.defaultHomePath,
        );
      if (userInfo.realName)
        ElNotification({
          message: `${$t('authentication.loginSuccessDesc')}:${userInfo.realName}`,
          title: $t('authentication.loginSuccess'),
          type: 'success',
        });
      return { userInfo };
    } catch (error) {
      if (revision === sessionRevision()) {
        let pending = false;
        if (issued) {
          try {
            await logoutApi();
          } catch {
            pending = true;
          }
        }
        clearSessionState(router);
        if (pending)
          logoutError.value =
            '登录初始化失败，服务器会话尚未确认撤销，请重试退出。';
        await router.replace(LOGIN_PATH);
      }
      throw error;
    } finally {
      loginLoading.value = false;
    }
  }

  async function logout(redirect: boolean = true) {
    if (logoutLoading.value || loginLoading.value) return false;
    const revision = sessionRevision();
    const returnPath = router.currentRoute.value.fullPath;
    logoutLoading.value = true;
    let confirmed = false;
    try {
      // 使用基础客户端：退出不续期，不重放，也不触发失效清理递归。
      await logoutApi();
      if (revision !== sessionRevision()) return false;
      confirmed = true;
      const completed = await endSession(
        router,
        redirect ? returnPath : undefined,
      );
      if (!completed)
        logoutError.value =
          '服务器会话已退出，但登录页跳转未完成，请重试退出。';
      return completed;
    } catch {
      if (confirmed)
        logoutError.value =
          '服务器会话已退出，但登录页跳转未完成，请重试退出。';
      else if (revision === sessionRevision())
        logoutError.value = '退出未完成，服务器会话尚未确认撤销，请重试退出。';
      return false;
    } finally {
      logoutLoading.value = false;
    }
  }

  async function fetchUserInfo() {
    const revision = sessionRevision();
    const userInfo = await getUserInfoApi();
    if (revision !== sessionRevision()) throw new Error('认证状态已变化');
    userStore.setUserInfo(userInfo);
    return userInfo;
  }

  function $reset() {
    loginLoading.value = false;
    logoutLoading.value = false;
    logoutError.value = '';
  }

  return {
    $reset,
    authLogin,
    fetchUserInfo,
    loginLoading,
    logoutLoading,
    logoutError,
    invalidateSession,
    logout,
  };
});
