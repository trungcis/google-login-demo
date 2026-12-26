import * as client from 'openid-client';

const GOOGLE_ISSUER = 'https://accounts.google.com';
export const CALLBACK_PATH = '/auth/google/callback';

export class ProviderUnavailableError extends Error {
  constructor(cause) {
    super('Không tải được cấu hình đăng nhập của Google', { cause });
    this.name = 'ProviderUnavailableError';
  }
}

export class EmailNotVerifiedError extends Error {
  constructor() {
    super('Email chưa được Google xác minh');
    this.name = 'EmailNotVerifiedError';
  }
}

// `testIssuer` chỉ dành cho test tự động; src/server.js không bao giờ truyền vào.
export function createOidc({ clientId, clientSecret, baseUrl }, { testIssuer } = {}) {
  let discovered;

  function getProvider() {
    discovered ??= client
      .discovery(new URL(testIssuer ?? GOOGLE_ISSUER), clientId, clientSecret, undefined, {
        timeout: 10,
        execute: [
          // Mặc định thư viện không kiểm tra chữ ký ID token ở luồng code.
          client.enableNonRepudiationChecks,
          ...(testIssuer ? [client.allowInsecureRequests] : []),
        ],
      })
      .catch((error) => {
        discovered = undefined; // lần đăng nhập sau sẽ thử lại
        throw new ProviderUnavailableError(error);
      });
    return discovered;
  }

  return {
    async startLogin() {
      const provider = await getProvider();
      const checks = {
        state: client.randomState(),
        nonce: client.randomNonce(),
        codeVerifier: client.randomPKCECodeVerifier(),
      };
      const url = client.buildAuthorizationUrl(provider, {
        redirect_uri: baseUrl + CALLBACK_PATH,
        scope: 'openid email profile',
        state: checks.state,
        nonce: checks.nonce,
        code_challenge: await client.calculatePKCECodeChallenge(checks.codeVerifier),
        code_challenge_method: 'S256',
        prompt: 'select_account',
      });
      return { url: url.href, checks };
    },

    async finishLogin(search, checks) {
      const provider = await getProvider();
      const callbackUrl = new URL(baseUrl + CALLBACK_PATH);
      callbackUrl.search = search;

      const tokens = await client.authorizationCodeGrant(provider, callbackUrl, {
        expectedState: checks.state,
        expectedNonce: checks.nonce,
        pkceCodeVerifier: checks.codeVerifier,
        idTokenExpected: true,
      });

      const { sub, name, email, email_verified: emailVerified } = tokens.claims();
      if (!email || emailVerified !== true) throw new EmailNotVerifiedError();
      return { sub, name: name || email, email };
    },
  };
}
