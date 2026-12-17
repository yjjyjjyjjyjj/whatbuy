const base64 = (buffer: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buffer)));

/** 테스트 때마다 새로 만드는 가짜 서비스 계정 */
export async function makeServiceAccount() {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  const { privateKey, publicKey } = pair as CryptoKeyPair;
  const der = (await crypto.subtle.exportKey('pkcs8', privateKey)) as ArrayBuffer;
  const pem = `-----BEGIN PRIVATE KEY-----\n${base64(der).replace(/.{64}/g, '$&\n')}\n-----END PRIVATE KEY-----\n`;
  const json = JSON.stringify({
    client_email: 'app@test.iam.gserviceaccount.com',
    private_key: pem,
  });
  return { json, publicKey };
}
