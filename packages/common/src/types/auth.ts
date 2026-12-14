export type OAuth2GrantType =
  | 'authorization_code'
  | 'authorization_code_with_pkce'
  | 'implicit'
  | 'client_credentials'
  | 'password_credentials'
  | 'refresh_token'
  | 'device_code'
  | 'jwt_bearer';

export type OAuth2ClientAuthMethod = 'header' | 'body';
export type OAuth2PkceChallengeMethod = 'S256' | 'plain';
export type OAuth2TokenSource = 'access_token' | 'id_token';
export type OAuth2ExtraParamTarget = 'auth' | 'token' | 'refresh';
export type OAuth2JwtAssertionMode = 'sign' | 'raw';

export interface OAuth2ExtraParam {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
  sendIn?: OAuth2ExtraParamTarget;
}

export interface OAuth2Config {
  grantType?: OAuth2GrantType;
  /** References a locally stored token in oauth2Storage (never synced upstream or exported). */
  selectedTokenId?: string;
  tokenName?: string;
  /** Optional manual token or {{variable}} placeholder. */
  accessToken?: string;
  /** Prefix for Authorization header (defaults to 'Bearer'; empty string omits prefix). */
  headerPrefix?: string;
  addTokenTo?: 'header' | 'query';
  queryParamKey?: string;
  tokenSource?: OAuth2TokenSource;
  authUrl?: string;
  accessTokenUrl?: string;
  /** RFC 8628 Device Authorization Endpoint URL (used by device_code grant). */
  deviceAuthUrl?: string;
  callbackUrl?: string;
  clientId?: string;
  clientSecret?: string;
  scope?: string;
  state?: string;
  username?: string;
  password?: string;
  refreshToken?: string;
  pkceMethod?: OAuth2PkceChallengeMethod;
  codeVerifier?: string;
  clientAuthentication?: OAuth2ClientAuthMethod;
  autoRefresh?: boolean;
  extraParams?: OAuth2ExtraParam[];
  /** RFC 7523 JWT Bearer assertion configuration. */
  jwtAssertionMode?: OAuth2JwtAssertionMode;
  jwtAssertion?: string;
  jwtAssertionAlgorithm?: JwtAlgorithm;
  jwtAssertionSecret?: string;
  jwtAssertionSecretBase64?: boolean;
  jwtAssertionPrivateKey?: string;
  jwtAssertionPrivateKeyPassphrase?: string;
  jwtAssertionPayload?: string;
  jwtAssertionHeaders?: string;
  jwtAssertionExpiresInSeconds?: number;
}

export interface StoredOAuth2Token {
  id: string;
  name: string;
  accessToken: string;
  tokenType?: string;
  refreshToken?: string;
  idToken?: string;
  scope?: string;
  expiresIn?: number;
  expiresAt?: number;
  grantType: OAuth2GrantType;
  accessTokenUrl?: string;
  /** Optional fingerprint of the config that generated this token for matching/debugging. */
  clientId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface AwsV4Config {
  accessKey?: string;
  secretKey?: string;
  region?: string;
  service?: string;
  sessionToken?: string;
  /** When true, appends SigV4 parameters to URL query string instead of HTTP headers. */
  addAuthDataToQuery?: boolean;
  /** Optional X-Amz-Expires duration in seconds for Query mode (1..604800, defaults to 300). */
  expires?: number;
}

export type JwtAlgorithm =
  | 'HS256'
  | 'HS384'
  | 'HS512'
  | 'RS256'
  | 'RS384'
  | 'RS512'
  | 'ES256'
  | 'ES384'
  | 'ES512'
  | 'PS256'
  | 'PS384'
  | 'PS512'
  | 'EdDSA';

export interface JwtConfig {
  algorithm?: JwtAlgorithm;
  secret?: string;
  isSecretBase64Encoded?: boolean;
  privateKey?: string;
  privateKeyPassphrase?: string;
  /** JSON string for JWT claims payload (supports {{variables}}). */
  payload?: string;
  /** Optional JSON string for extra JWT JOSE header fields (e.g. kid, typ). */
  headers?: string;
  addTokenTo?: 'header' | 'query';
  /** HTTP header name when addTokenTo === 'header' (defaults to 'Authorization'). */
  headerName?: string;
  /** Prefix before token in header value (defaults to 'Bearer'; '' omits prefix). */
  headerPrefix?: string;
  /** Query parameter name when addTokenTo === 'query' (defaults to 'token'). */
  queryParamKey?: string;
  /** Optional auto-claims applied at sign time only when absent from payload JSON. */
  autoIat?: boolean;
  autoJti?: boolean;
  expiresInSeconds?: number;
}

export type DigestAlgorithm =
  | 'MD5'
  | 'MD5-sess'
  | 'SHA-256'
  | 'SHA-256-sess'
  | 'SHA-512-256'
  | 'SHA-512-256-sess';

export type DigestQop = 'auth' | 'auth-int';

export interface DigestAuthConfig {
  username?: string;
  password?: string;
  realm?: string;
  nonce?: string;
  algorithm?: DigestAlgorithm;
  qop?: DigestQop;
  nonceCount?: string;
  clientNonce?: string;
  opaque?: string;
  disableRetryRequest?: boolean;
}

export type OAuth1SignatureMethod =
  | 'HMAC-SHA1'
  | 'HMAC-SHA256'
  | 'HMAC-SHA512'
  | 'RSA-SHA1'
  | 'RSA-SHA256'
  | 'RSA-SHA512'
  | 'PLAINTEXT';

export interface OAuth1Config {
  signatureMethod?: OAuth1SignatureMethod;
  consumerKey?: string;
  consumerSecret?: string;
  token?: string;
  tokenSecret?: string;
  /** Unencrypted PKCS#8 or PKCS#1 PEM private key used for RSA-SHA* signature methods. */
  privateKey?: string;
  callback?: string;
  verifier?: string;
  timestamp?: string;
  nonce?: string;
  version?: string;
  realm?: string;
  /** When true (default), emits Authorization: OAuth header; when false, appends params to query or form body. */
  addParamsToHeader?: boolean;
  addEmptyParamsToSign?: boolean;
  includeBodyHash?: boolean;
  encodeSignature?: boolean;
}

export type HawkAlgorithm = 'sha256' | 'sha1';

export interface HawkConfig {
  authId?: string;
  authKey?: string;
  algorithm?: HawkAlgorithm;
  user?: string;
  nonce?: string;
  timestamp?: string;
  ext?: string;
  app?: string;
  dlg?: string;
  includePayloadHash?: boolean;
}

export interface EdgeGridConfig {
  accessToken?: string;
  clientToken?: string;
  clientSecret?: string;
  nonce?: string;
  timestamp?: string;
  baseURL?: string;
  headersToSign?: string;
  maxBody?: number;
}

export type AsapAlgorithm =
  | 'RS256'
  | 'RS384'
  | 'RS512'
  | 'ES256'
  | 'ES384'
  | 'ES512'
  | 'PS256'
  | 'PS384'
  | 'PS512'
  | 'EdDSA';

export interface AsapConfig {
  algorithm?: AsapAlgorithm;
  issuer?: string;
  audience?: string;
  subject?: string;
  kid?: string;
  privateKey?: string;
  privateKeyPassphrase?: string;
  /** Optional JSON object string of extra custom ASAP claims (supports {{variables}}). */
  claims?: string;
  /** Expiration lifetime in seconds (default 300, max 3600). */
  expiresInSeconds?: number;
}

export interface NtlmConfig {
  username?: string;
  password?: string;
  domain?: string;
  workstation?: string;
}

export type CollectionAuthType =
  | 'none'
  | 'bearer'
  | 'basic'
  | 'apikey'
  | 'oauth2'
  | 'oauth1'
  | 'awsv4'
  | 'jwt'
  | 'digest'
  | 'hawk'
  | 'edgegrid'
  | 'asap'
  | 'ntlm';
export type ItemAuthType = 'inherit' | CollectionAuthType;

export interface AuthConfig {
  type: ItemAuthType;
  bearerToken?: string;
  basicUsername?: string;
  basicPassword?: string;
  apiKeyKey?: string;
  apiKeyValue?: string;
  apiKeyIn?: 'header' | 'query';
  oauth2?: OAuth2Config;
  oauth1?: OAuth1Config;
  awsv4?: AwsV4Config;
  jwt?: JwtConfig;
  digest?: DigestAuthConfig;
  hawk?: HawkConfig;
  edgegrid?: EdgeGridConfig;
  asap?: AsapConfig;
  ntlm?: NtlmConfig;
}
