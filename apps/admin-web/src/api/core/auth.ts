import type { components } from '@dev-platform/contracts/openapi';
import { useAccessStore } from '@vben/stores';
import { baseRequestClient, requestClient } from '#/api/request';
import { sessionRevision } from '#/store/session-state';
export namespace AuthApi {
  export type LoginParams = components['schemas']['LoginDto'];
  export type LoginResult = components['schemas']['TokenResponse'];
}
export async function loginApi(data: AuthApi.LoginParams) {
  return requestClient.post<AuthApi.LoginResult>('/auth/login', {
    username: data.username,
    password: data.password,
    captchaToken: data.captchaToken,
  });
}
export function createLoginCaptchaApi() {
  return requestClient.post<
    components['schemas']['LoginCaptchaChallengeResponse']
  >('/auth/captcha/challenge', {});
}
export function verifyLoginCaptchaApi(
  data: components['schemas']['VerifyLoginCaptchaDto'],
) {
  return requestClient.post<
    components['schemas']['LoginCaptchaVerifyResponse']
  >('/auth/captcha/verify', data);
}
let refreshing: Promise<string> | undefined;
export function refreshTokenApi(): Promise<string> {
  if (refreshing) return refreshing;
  const revision = sessionRevision();
  const refresh = async () => {
    if (revision !== sessionRevision()) throw new Error('认证状态已变化');
    const response = await baseRequestClient.post<AuthApi.LoginResult>(
      '/auth/refresh',
      {},
    );
    if (revision !== sessionRevision()) throw new Error('认证状态已变化');
    const token = response.accessToken;
    useAccessStore().setAccessToken(token);
    return token;
  };
  refreshing = (
    navigator.locks
      ? navigator.locks.request('dev-platform-refresh', refresh)
      : refresh()
  ).finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}
export function logoutApi() {
  return baseRequestClient.post('/auth/logout', {});
}
export function getAccessCodesApi() {
  return requestClient.get<string[]>('/auth/permissions');
}
export function changePasswordApi(
  data: components['schemas']['ChangePasswordDto'],
) {
  return requestClient.post('/auth/password', data);
}
