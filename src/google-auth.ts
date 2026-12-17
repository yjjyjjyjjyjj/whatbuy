const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const REFRESH_EARLY = 60_000;

const encoder = new TextEncoder();

function base64url(data: string | ArrayBuffer): string {
  const bytes = typeof data === 'string' ? encoder.encode(data) : new Uint8Array(data);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function signJwt(email: string, pem: string, now: number): Promise<string> {
  const iat = Math.floor(now / 1000);
  const claims = { iss: email, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 };
  const unsigned = `${base64url('{"alg":"RS256","typ":"JWT"}')}.${base64url(JSON.stringify(claims))}`;
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('pkcs8', der, algorithm, false, ['sign']);
  const signature = await crypto.subtle.sign(algorithm, key, encoder.encode(unsigned));
  return `${unsigned}.${base64url(signature)}`;
}

/** 서비스 계정 JSON으로 구글 접근 토큰을 받는다. 만료 1분 전까지는 받은 토큰을 재사용한다. */
export function createTokenSource(
  serviceAccountJson: string,
  fetcher: typeof fetch = (...args) => fetch(...args),
  clock: () => number = Date.now,
): () => Promise<string> {
  let cached: { token: string; expires: number } | undefined;

  return async () => {
    const now = clock();
    if (cached && now < cached.expires) return cached.token;

    const account = JSON.parse(serviceAccountJson) as { client_email: string; private_key: string };
    const response = await fetcher(TOKEN_URL, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: await signJwt(account.client_email, account.private_key, now),
      }),
    });
    if (!response.ok) {
      throw new Error(`구글 인증 실패 (${response.status}): ${await response.text()}`);
    }
    const body = (await response.json()) as { access_token: string; expires_in: number };
    cached = {
      token: body.access_token,
      expires: now + body.expires_in * 1000 - REFRESH_EARLY,
    };
    return cached.token;
  };
}
