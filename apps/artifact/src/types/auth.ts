import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON
} from '@simplewebauthn/browser';

export type AuthRole = 'admin' | 'creator' | 'reviewer' | 'viewer';

export type AuthUserStatus = 'active' | 'disabled';

export type ApiTokenScope = 'studio:read' | 'studio:write' | 'mcp:call' | 'admin:users';

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  displayName: string;
  role: AuthRole;
  status: AuthUserStatus;
  totpEnabled: boolean;
  passkeyCount: number;
  recoveryCodesRemaining: number;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AuthMeResponse {
  authenticated: boolean;
  setupRequired: boolean;
  requireLogin: boolean;
  allowSelfRegistration: boolean;
  studioTitle: string;
  user: AuthUser | null;
}

export interface AuthUserResponse {
  ok: true;
  user: AuthUser;
}

export interface AuthOkResponse {
  ok: true;
}

export type AuthLoginResponse =
  | {
      ok: true;
      mfaRequired: false;
      user: AuthUser;
    }
  | {
      ok: true;
      mfaRequired: true;
      mfaToken: string;
      userHint: {
        username: string;
        displayName: string;
      };
    };

export interface AuthMfaVerifyResponse {
  ok: true;
  user: AuthUser;
  usedRecoveryCode?: boolean;
  recoveryCodesRemaining?: number;
}

export interface TotpSetupResponse {
  secret: string;
  otpauthUrl: string;
  qrSvg: string;
}

export interface TotpVerifyResponse {
  ok: true;
  recoveryCodes: string[];
}

export interface PasskeyRecord {
  id: string;
  deviceName: string;
  deviceType: string;
  backedUp: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface PasskeyListResponse {
  passkeys: PasskeyRecord[];
}

export interface PasskeyVerifyResponse {
  ok: true;
  passkey: PasskeyRecord;
}

export type PasskeyRegisterOptionsResponse = PublicKeyCredentialCreationOptionsJSON;

export interface PasskeyLoginOptionsResponse {
  challengeId: string;
  options: PublicKeyCredentialRequestOptionsJSON;
}

export interface ApiTokenRecord {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: string[];
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface ApiTokenListResponse {
  tokens: ApiTokenRecord[];
}

export interface CreateApiTokenResponse {
  ok: true;
  token: ApiTokenRecord;
  rawToken: string;
}

export interface AuthSettings {
  requireLogin: boolean;
  allowSelfRegistration: boolean;
  defaultRole: AuthRole;
  sessionTtlHours: number;
  studioTitle: string;
}

export interface AuthSettingsResponse {
  ok?: true;
  settings: AuthSettings;
}

export interface AdminUsersListResponse {
  users: AuthUser[];
}

export interface AuditEntry {
  id: number;
  actorUsername: string | null;
  action: string;
  target: string | null;
  detail: string | null;
  ip: string | null;
  createdAt: string;
}

export interface AuditListResponse {
  entries: AuditEntry[];
}
