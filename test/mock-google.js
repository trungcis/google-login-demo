import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';

export const CLIENT_ID = 'test-client.apps.googleusercontent.com';
export const CLIENT_SECRET = 'test-client-secret';

// Google giả cho test. Tự kiểm tra client, redirect_uri, code một lần và PKCE.
export async function startMockGoogle({ redirectUri }) {
  const trusted = await generateKeyPair('RS256');
  const untrusted = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(trusted.publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
  const codes = new Map();
  let issuer;

  const mock = {
    tokenErrors: [],
    reset() {
      mock.claims = {}; // ghi đè claim; undefined để bỏ claim
      mock.wrongKey = false;
      mock.breakPkce = false;
      mock.deny = false;
      mock.offline = false;
      mock.requests = 0;
      mock.tokenErrors.length = 0;
    },
  };
  mock.reset();

  const server = createServer(async (req, res) => {
    mock.requests += 1;
    const url = new URL(req.url, issuer);
    const json = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    };
    const tokenError = (error, reason) => {
      mock.tokenErrors.push(reason);
      json(400, { error });
    };

    if (mock.offline) return json(503, {});

    if (url.pathname === '/.well-known/openid-configuration') {
      return json(200, {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        code_challenge_methods_supported: ['plain', 'S256'],
      });
    }

    if (url.pathname === '/jwks') return json(200, { keys: [jwk] });

    if (url.pathname === '/authorize') {
      const query = Object.fromEntries(url.searchParams);
      if (query.client_id !== CLIENT_ID || query.redirect_uri !== redirectUri || query.response_type !== 'code') {
        return json(400, { error: 'invalid_request' });
      }
      const back = new URL(redirectUri);
      back.searchParams.set('state', query.state);
      if (mock.deny) {
        back.searchParams.set('error', 'access_denied');
      } else {
        const code = randomUUID();
        codes.set(code, { nonce: query.nonce, challenge: mock.breakPkce ? 'khong-khop' : query.code_challenge });
        back.searchParams.set('code', code);
      }
      return res.writeHead(302, { location: back.href }).end();
    }

    if (url.pathname === '/token' && req.method === 'POST') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const form = Object.fromEntries(new URLSearchParams(raw));
      const grant = codes.get(form.code);
      codes.delete(form.code);

      if (form.client_id !== CLIENT_ID || form.client_secret !== CLIENT_SECRET) return tokenError('invalid_client', 'client');
      if (!grant || form.grant_type !== 'authorization_code') return tokenError('invalid_grant', 'code');
      if (form.redirect_uri !== redirectUri) return tokenError('invalid_grant', 'redirect_uri');
      const challenge = createHash('sha256').update(form.code_verifier ?? '').digest('base64url');
      if (challenge !== grant.challenge) return tokenError('invalid_grant', 'pkce');

      const now = Math.floor(Date.now() / 1000);
      const idToken = await new SignJWT({
        iss: issuer,
        aud: CLIENT_ID,
        sub: '1234567890',
        name: 'Nguyễn Văn An',
        email: 'an@example.com',
        email_verified: true,
        nonce: grant.nonce,
        iat: now,
        exp: now + 3600,
        ...mock.claims,
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
        .sign((mock.wrongKey ? untrusted : trusted).privateKey);
      return json(200, { access_token: randomUUID(), token_type: 'Bearer', expires_in: 3600, id_token: idToken });
    }

    json(404, {});
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  issuer = `http://127.0.0.1:${server.address().port}`;
  mock.issuer = issuer;
  mock.close = () => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  };
  return mock;
}
