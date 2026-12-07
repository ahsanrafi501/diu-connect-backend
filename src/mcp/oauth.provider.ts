import { randomBytes, randomUUID } from 'node:crypto';
import type { Response } from 'express';
import type {
  OAuthServerProvider,
  AuthorizationParams,
} from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js';
import type {
  OAuthClientInformationFull,
  OAuthTokens,
  OAuthTokenRevocationRequest,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import {
  InvalidClientMetadataError,
  InvalidGrantError,
  InvalidScopeError,
  InvalidTargetError,
  InvalidTokenError,
} from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { AppContext } from '../shared/types.js';
import { digest } from '../services/auth.service.js';
import { requireActive } from '../services/policy.service.js';

export const MCP_SCOPES = ['profiles:read', 'network:search', 'profiles:write'];
export const opaqueToken = () => randomBytes(32).toString('base64url');
export interface ConsentRequest {
  clientId: string;
  clientName: string;
  redirectUri: string;
  challenge: string;
  state?: string;
  scopes: string[];
  resource: string;
}
interface Grant {
  accountId: string;
  clientId: string;
  scopes: string[];
  resource: string;
  linkId: string;
}
interface TokenRecord {
  grantId: string;
  clientId: string;
  expiresAt: number;
}
interface CodeRecord {
  grantId: string;
  clientId: string;
  challenge: string;
  redirectUri: string;
  resource: string;
}
const key = (kind: string, token: string) => `mcp:${kind}:${digest(token)}`;

/** OAuth state is ephemeral in Redis; the durable link stores only an opaque grant reference. */
export class DiuOAuthProvider implements OAuthServerProvider {
  readonly clientsStore: OAuthRegisteredClientsStore;
  readonly resource: URL;
  constructor(
    readonly ctx: AppContext,
    readonly origin: URL,
  ) {
    this.resource = new URL('/mcp', origin);
    this.clientsStore = {
      getClient: async (id) => this.read<OAuthClientInformationFull>('client', id),
      registerClient: async (input) => {
        if (input.token_endpoint_auth_method && input.token_endpoint_auth_method !== 'none')
          throw new InvalidClientMetadataError('Only public clients with PKCE are supported');
        if (input.redirect_uris.length > 5)
          throw new InvalidClientMetadataError('Too many redirect URIs');
        for (const uri of input.redirect_uris) {
          const url = new URL(uri);
          const local =
            ctx.config.NODE_ENV !== 'production' &&
            ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
          if (
            (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
            url.hash ||
            url.username ||
            url.password
          )
            throw new InvalidClientMetadataError('A secure redirect URI is required');
        }
        const client: OAuthClientInformationFull = {
          ...input,
          client_id: randomUUID(),
          client_id_issued_at: Math.floor(Date.now() / 1000),
          token_endpoint_auth_method: 'none',
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'],
        };
        await this.write('client', client.client_id, client, 90 * 86400);
        return client;
      },
    };
  }
  async read<T>(kind: string, token: string): Promise<T | undefined> {
    const raw = await this.ctx.redis.get(key(kind, token));
    return raw ? (JSON.parse(raw) as T) : undefined;
  }
  async write(kind: string, token: string, data: unknown, seconds: number) {
    await this.ctx.redis.set(key(kind, token), JSON.stringify(data), { EX: seconds });
  }
  private target(resource?: URL) {
    if (!resource || resource.href !== this.resource.href)
      throw new InvalidTargetError('Use the DIU Connect MCP resource identifier');
  }
  private scopes(scopes: string[]) {
    if (scopes.length === 0 || scopes.some((s) => !MCP_SCOPES.includes(s)))
      throw new InvalidScopeError('Unsupported scope');
  }
  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response) {
    this.target(params.resource);
    const scopes = params.scopes?.length ? params.scopes : ['profiles:read', 'network:search'];
    if (scopes.some((scope) => !MCP_SCOPES.includes(scope)))
      throw new InvalidScopeError('Unsupported scope');
    const request = opaqueToken();
    const record: ConsentRequest = {
      clientId: client.client_id,
      clientName: client.client_name ?? 'Connected application',
      redirectUri: params.redirectUri,
      challenge: params.codeChallenge,
      state: params.state,
      scopes,
      resource: this.resource.href,
    };
    await this.ctx.redis.set(key('consent', request), JSON.stringify(record), { EX: 600 });
    res.redirect(new URL(`/oauth/consent?request=${request}`, this.origin).href);
  }
  async approveConsent(record: ConsentRequest, accountId: string) {
    await requireActive(this.ctx.prisma, accountId);
    const grantId = opaqueToken();
    const link = await this.ctx.prisma.mcpAccountLink.create({
      data: { accountId, externalGrantRef: digest(grantId) },
    });
    const grant: Grant = {
      accountId,
      clientId: record.clientId,
      scopes: record.scopes,
      resource: record.resource,
      linkId: link.id,
    };
    await this.ctx.redis.set(key('grant', grantId), JSON.stringify(grant), { EX: 604800 });
    const code = opaqueToken();
    await this.ctx.redis.set(
      key('code', code),
      JSON.stringify({
        grantId,
        clientId: record.clientId,
        challenge: record.challenge,
        redirectUri: record.redirectUri,
        resource: record.resource,
      } satisfies CodeRecord),
      { EX: 120 },
    );
    const redirect = new URL(record.redirectUri);
    redirect.searchParams.set('code', code);
    if (record.state) redirect.searchParams.set('state', record.state);
    return redirect.href;
  }
  async challengeForAuthorizationCode(client: OAuthClientInformationFull, code: string) {
    const record = await this.read<CodeRecord>('code', code);
    if (!record || record.clientId !== client.client_id)
      throw new InvalidGrantError('Invalid authorization code');
    return record.challenge;
  }
  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    code: string,
    _verifier?: string,
    redirectUri?: string,
    resource?: URL,
  ): Promise<OAuthTokens> {
    this.target(resource);
    const record = await this.read<CodeRecord>('code', code);
    if (
      !record ||
      record.clientId !== client.client_id ||
      record.redirectUri !== redirectUri ||
      record.resource !== resource!.href
    )
      throw new InvalidGrantError('Code binding mismatch');
    if (!(await this.ctx.redis.getDel(key('code', code))))
      throw new InvalidGrantError('Code already used');
    return this.issue(record.grantId, await this.validGrant(record.grantId));
  }
  private async validGrant(id: string) {
    const grant = await this.read<Grant>('grant', id);
    if (!grant) throw new InvalidTokenError('Grant expired or revoked');
    const link = await this.ctx.prisma.mcpAccountLink.findFirst({
      where: { id: grant.linkId, accountId: grant.accountId, revokedAt: null },
    });
    if (!link) throw new InvalidTokenError('Account link revoked');
    try {
      await requireActive(this.ctx.prisma, grant.accountId);
    } catch {
      throw new InvalidTokenError('Account access unavailable');
    }
    return grant;
  }
  private async issue(grantId: string, grant: Grant): Promise<OAuthTokens> {
    const access = opaqueToken(),
      refresh = opaqueToken(),
      now = Math.floor(Date.now() / 1000);
    await this.write(
      'access',
      access,
      { grantId, clientId: grant.clientId, expiresAt: now + 900 } satisfies TokenRecord,
      900,
    );
    await this.write(
      'refresh',
      refresh,
      { grantId, clientId: grant.clientId, expiresAt: now + 86400 } satisfies TokenRecord,
      86400,
    );
    return {
      access_token: access,
      refresh_token: refresh,
      token_type: 'Bearer',
      expires_in: 900,
      scope: grant.scopes.join(' '),
    };
  }
  async exchangeRefreshToken(
    client: OAuthClientInformationFull,
    token: string,
    scopes?: string[],
    resource?: URL,
  ): Promise<OAuthTokens> {
    this.target(resource);
    const record = await this.read<TokenRecord>('refresh', token);
    if (!record || record.clientId !== client.client_id)
      throw new InvalidGrantError('Invalid refresh token');
    const grant = await this.validGrant(record.grantId);
    if (
      scopes &&
      (scopes.length !== grant.scopes.length || scopes.some((s) => !grant.scopes.includes(s)))
    )
      throw new InvalidScopeError('Scope changes require new consent');
    if (!(await this.ctx.redis.getDel(key('refresh', token))))
      throw new InvalidGrantError('Refresh token already used');
    return this.issue(record.grantId, grant);
  }
  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const record = await this.read<TokenRecord>('access', token);
    if (!record || record.expiresAt <= Date.now() / 1000)
      throw new InvalidTokenError('Invalid or expired token');
    const grant = await this.validGrant(record.grantId);
    return {
      token,
      clientId: grant.clientId,
      scopes: grant.scopes,
      resource: new URL(grant.resource),
      expiresAt: record.expiresAt,
      extra: { accountId: grant.accountId, grantId: record.grantId },
    };
  }
  async revokeToken(client: OAuthClientInformationFull, request: OAuthTokenRevocationRequest) {
    const record =
      (await this.read<TokenRecord>('access', request.token)) ??
      (await this.read<TokenRecord>('refresh', request.token));
    if (!record || record.clientId !== client.client_id) return;
    const grant = await this.read<Grant>('grant', record.grantId);
    if (grant)
      await this.ctx.prisma.mcpAccountLink.updateMany({
        where: { id: grant.linkId },
        data: { revokedAt: new Date() },
      });
    await this.ctx.redis.del(key('grant', record.grantId));
  }
}
