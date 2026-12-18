export class SignedOut extends Error {}

/** 서버 API 호출. 실패하면 화면에 그대로 보여줄 수 있는 문장을 담아 예외를 던진다. */
export async function api(method, path, body) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body && JSON.stringify(body),
      keepalive: true, // 앱을 내리는 순간 보낸 요청도 끝까지 가도록
    });
  } catch {
    throw new Error('인터넷에 연결되어 있지 않아요. 연결을 확인하고 다시 해주세요.');
  }
  if (response.status === 401) throw new SignedOut();
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? '문제가 생겼어요. 잠시 뒤 다시 해주세요.');
  return data;
}
