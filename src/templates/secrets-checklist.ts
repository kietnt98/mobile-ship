import type { MobshipConfig } from '../core/config/schema.js';
import { getEnvSecretVarName } from '../core/config/loader.js';

export interface RequiredSecretSpec {
  name: string;
  category: 'firebase' | 'notification' | 'android_signing' | 'ios_signing';
  description: string;
  required: boolean;
  isFile?: boolean;
  base64Encode?: boolean;
}

export function getRequiredSecrets(config: MobshipConfig): RequiredSecretSpec[] {
  const secrets: RequiredSecretSpec[] = [];
  const hasAndroid = config.project.platforms.includes('android');
  const hasIos = config.project.platforms.includes('ios');

  // Firebase Auth
  secrets.push({
    name: 'FIREBASE_SERVICE_ACCOUNT_JSON',
    category: 'firebase',
    description: 'Firebase Service Account JSON content (recommended) — or use FIREBASE_TOKEN',
    required: true,
    isFile: true,
  });

  // Per-environment Firebase App IDs (only if not hardcoded in .mobship.yml)
  for (const [envName, envCfg] of Object.entries(config.environments)) {
    if (hasAndroid && !envCfg.firebase_android_app_id) {
      secrets.push({
        name: envCfg.firebase_android_app_id_env ?? getEnvSecretVarName('FIREBASE_ANDROID_APP_ID', envName),
        category: 'firebase',
        description: `Firebase Android App ID for environment "${envName}"`,
        required: true,
      });
    }
    if (hasIos && !envCfg.firebase_ios_app_id) {
      secrets.push({
        name: envCfg.firebase_ios_app_id_env ?? getEnvSecretVarName('FIREBASE_IOS_APP_ID', envName),
        category: 'firebase',
        description: `Firebase iOS App ID for environment "${envName}"`,
        required: true,
      });
    }
  }

  // Notifications
  if (config.notifications.telegram.enabled) {
    secrets.push(
      {
        name: 'TELEGRAM_BOT_TOKEN',
        category: 'notification',
        description: 'Telegram Bot token from @BotFather',
        required: true,
      },
      {
        name: 'TELEGRAM_CHAT_ID',
        category: 'notification',
        description: 'Telegram group/channel/user chat ID',
        required: true,
      },
    );
  }

  if (config.notifications.discord.enabled) {
    secrets.push({
      name: 'DISCORD_WEBHOOK_URL',
      category: 'notification',
      description: 'Discord channel Webhook URL',
      required: true,
    });
  }

  // Android Signing
  if (hasAndroid) {
    secrets.push(
      {
        name: 'ANDROID_KEYSTORE_BASE64',
        category: 'android_signing',
        description: 'Android release keystore (.jks/.keystore) encoded as base64',
        required: false,
        isFile: true,
        base64Encode: true,
      },
      {
        name: 'ANDROID_KEYSTORE_PASSWORD',
        category: 'android_signing',
        description: 'Android keystore password',
        required: false,
      },
      {
        name: 'ANDROID_KEY_ALIAS',
        category: 'android_signing',
        description: 'Android signing key alias',
        required: false,
      },
      {
        name: 'ANDROID_KEY_PASSWORD',
        category: 'android_signing',
        description: 'Android signing key password',
        required: false,
      },
      {
        name: 'GOOGLE_PLAY_SERVICE_ACCOUNT_JSON',
        category: 'android_signing',
        description: 'Google Play Console Service Account JSON (for Store release & review tracking)',
        required: false,
        isFile: true,
      },
    );
  }

  // iOS Signing
  if (hasIos) {
    secrets.push(
      {
        name: 'APP_STORE_CONNECT_API_KEY_ID',
        category: 'ios_signing',
        description: 'App Store Connect API Key ID',
        required: false,
      },
      {
        name: 'APP_STORE_CONNECT_ISSUER_ID',
        category: 'ios_signing',
        description: 'App Store Connect Issuer ID',
        required: false,
      },
      {
        name: 'APP_STORE_CONNECT_API_KEY_P8',
        category: 'ios_signing',
        description: 'App Store Connect .p8 key file encoded as base64',
        required: false,
        isFile: true,
        base64Encode: true,
      },
      {
        name: 'MATCH_GIT_URL',
        category: 'ios_signing',
        description: 'Fastlane Match certificates git repo URL (optional)',
        required: false,
      },
      {
        name: 'MATCH_PASSWORD',
        category: 'ios_signing',
        description: 'Fastlane Match encryption password (optional)',
        required: false,
      },
    );
  }

  return secrets;
}

export function renderSecretsChecklist(config: MobshipConfig): string {
  const providerLabel =
    config.ci.provider === 'github'
      ? 'GitHub Actions Secrets (Settings -> Secrets and variables -> Actions)'
      : 'GitLab CI/CD Variables (Settings -> CI/CD -> Variables)';

  const secrets = getRequiredSecrets(config);
  const rows = secrets
    .map((s) => `| \`${s.name}\` | ${s.required ? 'Required' : 'Optional'} | ${s.description} |`)
    .join('\n');

  return `# Mobship CI/CD Secrets Checklist

Configure the following secrets in **${providerLabel}** for repository \`${config.ci.repository}\`.

> **Quick Setup (Recommended):** Instead of adding them manually on the web UI, run:
> \`\`\`bash
> npx mobship secrets setup
> \`\`\`
> This command will prompt for each value/file and upload them directly to ${config.ci.provider === 'github' ? 'GitHub' : 'GitLab'} via API.

| Secret / Variable Name | Status | Description |
| :--- | :--- | :--- |
${rows}
`;
}
