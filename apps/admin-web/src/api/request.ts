import type { RequestClientConfig } from '@vben/request';
import { useAppConfig } from '@vben/hooks';
import { defaultResponseInterceptor, RequestClient } from '@vben/request';
import { useAccessStore } from '@vben/stores';
import { ElMessage } from 'element-plus';
import { refreshTokenApi } from './core/auth';
import { sessionRevision } from '#/store/session-state';
/** 可选的页面提示范围；不跳过认证失效或续期处理。 */
export function requestFeedback(
  shouldPresentError?: () => boolean,
): RequestClientConfig & { shouldPresentError?: () => boolean } {
  return { shouldPresentError };
}
function canPresentError(config: unknown) {
  if (
    !config ||
    typeof config !== 'object' ||
    !('shouldPresentError' in config)
  )
    return true;
  const predicate = config.shouldPresentError;
  return typeof predicate !== 'function' || Boolean(predicate());
}
const requestRevisions = new WeakMap<object, number>();
async function invalidateSession() {
  const revision = sessionRevision();
  const { useAuthStore } = await import('#/store/auth');
  if (revision === sessionRevision()) await useAuthStore().invalidateSession();
}

const { apiURL } = useAppConfig(import.meta.env, import.meta.env.PROD);
export const baseRequestClient = new RequestClient({
  baseURL: apiURL,
  withCredentials: true,
  responseReturn: 'data',
});
export const requestClient = new RequestClient({
  baseURL: apiURL,
  withCredentials: true,
  responseReturn: 'data',
});
for (const client of [requestClient, baseRequestClient]) {
  client.addRequestInterceptor({
    fulfilled(config) {
      requestRevisions.set(config, sessionRevision());
      const method = config.method?.toUpperCase() ?? 'GET';
      if (!['GET', 'POST'].includes(method))
        throw new Error('业务请求只允许 GET / POST');
      const token = useAccessStore().accessToken;
      config.headers.Authorization = token ? `Bearer ${token}` : undefined;
      return config;
    },
  });
}
for (const client of [requestClient, baseRequestClient])
  client.addResponseInterceptor(
    defaultResponseInterceptor({
      codeField: 'code',
      dataField: 'data',
      successCode: 0,
    }),
  );
requestClient.addResponseInterceptor({
  rejected: async (error) => {
    const code = error.response?.data?.businessCode;
    const config = error.config;
    // 上一身份的迟到错误不能清除重新登录后的新会话。
    if (config && requestRevisions.get(config) !== sessionRevision())
      throw error;
    if (
      code === 'AUTH_ACCESS_EXPIRED' &&
      !config?.headers?.['X-DevPlatform-Retried']
    ) {
      try {
        await refreshTokenApi();
        // 只自动重放只读请求，写请求由页面沿用原幂等键人工重试。
        if (config?.method?.toUpperCase() === 'GET')
          return requestClient.request(config.url, {
            ...config,
            headers: { ...config.headers, 'X-DevPlatform-Retried': '1' },
          });
        if (canPresentError(config))
          ElMessage.warning('登录凭证已续期，请重试原操作');
      } catch (refreshError: unknown) {
        // RequestClient 已将错误响应解包；网络错误没有 businessCode。
        const refreshCode =
          refreshError &&
          typeof refreshError === 'object' &&
          'businessCode' in refreshError
            ? refreshError.businessCode
            : undefined;
        if (
          [
            'AUTH_SESSION_REVOKED',
            'AUTH_INVALID_TOKEN',
            'AUTH_REQUIRED',
          ].includes(String(refreshCode))
        ) {
          if (requestRevisions.get(config) === sessionRevision())
            await invalidateSession();
        } else {
          if (canPresentError(config))
            ElMessage.error('登录续期暂不可用，请稍后重试');
        }
        throw refreshError;
      }
    } else if (
      ['AUTH_SESSION_REVOKED', 'AUTH_INVALID_TOKEN', 'AUTH_REQUIRED'].includes(
        code,
      )
    ) {
      await invalidateSession();
    }
    if (canPresentError(config))
      ElMessage.error(
        error.response?.data?.message || '请求失败，请检查连接后重试',
      );
    throw error;
  },
});
