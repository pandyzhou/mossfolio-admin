import { baseRequestClient, requestClient } from '#/api/request';

// Vben stores only a login indicator. The server authenticates the HttpOnly cookie.
const headers = { 'X-Mossfolio': '1' };

export namespace AuthApi {
  export interface LoginParams { username?: string; password?: string }
  export interface LoginResult { accessToken: string }
  export interface RefreshTokenResult { data: string; status: number }
}

export function loginApi(data: AuthApi.LoginParams) {
  return requestClient.post<AuthApi.LoginResult>('/auth/login', data, { headers });
}

export function logoutApi() {
  return baseRequestClient.post('/auth/logout', undefined, { headers, withCredentials: true });
}

export function getAccessCodesApi() {
  return requestClient.get<string[]>('/auth/codes');
}

// The official request client references this hook even with refresh disabled.
export async function refreshTokenApi(): Promise<AuthApi.RefreshTokenResult> {
  throw new Error('请重新登录');
}
