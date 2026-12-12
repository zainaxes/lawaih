export declare const CANONICAL_HOST: 'tafarrus.com';
export declare const TYPO_REDIRECT_HOSTS: readonly ['taffarus.com', 'www.taffarus.com'];

export declare const DEFAULT_SITE_ORIGIN: 'https://tafarrus.com';
export declare const DEFAULT_CREATOR_ORIGIN: 'https://creator.tafarrus.com';
export declare const DEFAULT_MEDIA_ORIGIN: 'https://media.tafarrus.com';
export declare const DEFAULT_STORAGE_ORIGIN: 'https://storage.tafarrus.com';
export declare const DEFAULT_ASSETS_ORIGIN: string;
export declare const DEFAULT_WORKER_ORIGIN: string;

export declare const STATIC_ALLOWED_ORIGINS: readonly string[];
export declare const STATIC_TURNSTILE_HOSTS: readonly string[];

export interface DomainEnvLike {
  SITE_ORIGIN?: string;
  EXPO_PUBLIC_SITE_ORIGIN?: string;
  VITE_SITE_ORIGIN?: string;
  CREATOR_ORIGIN?: string;
  EXPO_PUBLIC_CREATOR_ORIGIN?: string;
  MEDIA_ORIGIN?: string;
  EXPO_PUBLIC_MEDIA_ORIGIN?: string;
  VITE_MEDIA_ORIGIN?: string;
  R2_PUBLIC_BASE_URL?: string;
  R2_PUBLIC_URL?: string;
  VITE_R2_PUBLIC_BASE_URL?: string;
  ASSETS_ORIGIN?: string;
  WORKER_ORIGIN?: string;
  API_WORKER_ORIGIN?: string;
  TADABBUR_ALLOWED_ORIGINS?: string;
  EXTRA_ALLOWED_ORIGINS?: string;
  TURNSTILE_ALLOWED_HOSTS?: string;
  ENABLE_TYPO_DOMAIN_REDIRECT?: string;
}

export interface ResolvedDomainConfig {
  canonicalHost: string;
  typoRedirectHosts: readonly string[];
  siteOrigin: string;
  creatorOrigin: string;
  mediaOrigin: string;
  storageOrigin: string;
  assetsOrigin: string;
  workerOrigin: string;
  allowedOrigins: Set<string>;
  turnstileHosts: Set<string>;
}

export declare function getDomainConfig(env?: DomainEnvLike): ResolvedDomainConfig;
export declare function isAllowedDomainOrigin(origin: string, env?: DomainEnvLike): boolean;
export declare function isAllowedTurnstileHost(hostname: string, env?: DomainEnvLike): boolean;
export declare function buildTypoRedirectResponse(
  request: Request,
  env?: DomainEnvLike
): Response | null;
