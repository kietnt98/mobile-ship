import * as p from '@clack/prompts';
import pc from 'picocolors';
import {
  getCredentialsPath,
  readCredentials,
  resolveProviderToken,
  saveCredentials,
} from '../../core/auth/store.js';
import type { CIProviderType } from '../../core/config/schema.js';

export async function runAuthLoginCommand(options: {
  provider?: CIProviderType;
  token?: string;
} = {}): Promise<void> {
  let provider = options.provider;
  if (!provider) {
    const res = await p.select<CIProviderType>({
      message: 'Select CI provider to authenticate:',
      options: [
        { value: 'github', label: 'GitHub (Personal Access Token with repo + workflow scopes)' },
        { value: 'gitlab', label: 'GitLab (Personal Access Token with api scope)' },
      ],
    });
    if (p.isCancel(res)) {
      p.cancel('Cancelled.');
      process.exit(0);
    }
    provider = res;
  }

  let token = options.token;
  if (!token) {
    const res = await p.password({
      message: `Enter your ${provider === 'github' ? 'GitHub' : 'GitLab'} Personal Access Token:`,
      validate: (v) => (v.trim().length > 5 ? undefined : 'Token looks too short'),
    });
    if (p.isCancel(res)) {
      p.cancel('Cancelled.');
      process.exit(0);
    }
    token = res.trim();
  }

  const creds = readCredentials();
  creds[provider] = { token };
  const savedPath = saveCredentials(creds);

  console.log(pc.green(`✔ Saved ${provider} token securely to ${savedPath}`));
}

export function runAuthStatusCommand(): void {
  const gh = resolveProviderToken('github');
  const gl = resolveProviderToken('gitlab');

  console.log(pc.bold('\nAuthentication Status:\n'));
  console.log(
    `  GitHub: ${gh.token ? pc.green(`authenticated (${gh.source})`) : pc.yellow('not configured')}`,
  );
  console.log(
    `  GitLab: ${gl.token ? pc.green(`authenticated (${gl.source})`) : pc.yellow('not configured')}`,
  );
  console.log(`\n  Credentials file: ${pc.dim(getCredentialsPath())}\n`);
}
