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

export type SettingsSectionId =
  | 'general'
  | 'providers'
  | 'ai_llms'
  | 'budgets'
  | 'security'
  | 'tokens'
  | 'users'
  | 'notifications'
  | 'audit'
  | 'sdk';

export interface AuditEventRecord {
  id: number;
  eventType: string;
  category: string;
  severity: 'info' | 'warning' | 'error';
  actorUserId: string | null;
  actorUsername: string | null;
  method: string | null;
  path: string | null;
  statusCode: number | null;
  durationMs: number | null;
  requestPayload: unknown;
  responsePayload: unknown;
  ip: string | null;
  createdAt: string;
}

export interface AuditEventsResponse {
  events: AuditEventRecord[];
  stats: {
    total: number;
    errors24h: number;
    lastEventAt: string | null;
  };
}

export type NotificationChannel = 'webhook' | 'slack' | 'discord' | 'ntfy' | 'in_app';

export interface NotificationProfile {
  id: string;
  name: string;
  channel: NotificationChannel;
  enabled: boolean;
  endpointUrl: string;
  headers: Record<string, string>;
  events: string[];
  minSeverity: 'info' | 'warning' | 'error';
  cooldownSec: number;
  lastTriggeredAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationDelivery {
  id: number;
  profileId: string | null;
  profileName: string;
  channel: string;
  eventType: string;
  severity: string;
  title: string;
  message: string;
  payload: unknown;
  status: string;
  httpStatus: number | null;
  error: string | null;
  createdAt: string;
}

export interface NotificationEventMeta {
  id: string;
  label: string;
  category: string;
  defaultSeverity: 'info' | 'warning' | 'error';
}

export interface AdminNotificationsResponse {
  profiles: NotificationProfile[];
  deliveries: NotificationDelivery[];
  availableEvents: NotificationEventMeta[];
}

