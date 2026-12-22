import * as p from '@clack/prompts';
import pc from 'picocolors';
import {
  getCredentialsPath,
  readCredentials,
  resolveProviderToken,
  saveProviderToken,
} from '../../core/auth/store.js';
import type { CIProviderType } from '../../core/config/schema.js';

export async function runAuthLoginCommand(options: {
  provider?: CIProviderType;
  token?: string;
  host?: string;
} = {}): Promise<void> {
  let provider = options.provider;
  if (!provider) {
    const res = await p.select<CIProviderType>({
      message: 'Select CI provider to authenticate:',
      options: [
        { value: 'github', label: 'GitHub (Personal Access Token with repo + workflow scopes)' },
        { value: 'gitlab', label: 'GitLab / GitLab Enterprise (Personal Access Token with api scope)' },
      ],
    });
    if (p.isCancel(res)) {
      p.cancel('Cancelled.');
      process.exit(0);
    }
    provider = res;
  }

  let host = options.host;
  if (!host && provider === 'gitlab' && !options.token) {
    const hostRes = await p.text({
      message: 'GitLab host URL (leave blank for https://gitlab.com, or enter e.g. https://git.company.com):',
      placeholder: 'https://gitlab.com',
    });
    if (p.isCancel(hostRes)) {
      p.cancel('Cancelled.');
      process.exit(0);
    }
    const trimmedHost = (hostRes ?? '').trim();
    if (trimmedHost && trimmedHost !== 'https://gitlab.com') {
      host = trimmedHost;
    }
  }

  let token = options.token;
  if (!token) {
    const res = await p.password({
      message: `Enter your ${provider === 'github' ? 'GitHub' : host ? `GitLab (${host})` : 'GitLab'} Personal Access Token:`,
      validate: (v) => (v.trim().length > 5 ? undefined : 'Token looks too short'),
    });
    if (p.isCancel(res)) {
      p.cancel('Cancelled.');
      process.exit(0);
    }
    token = res.trim();
  }

  const savedPath = saveProviderToken(provider, token, host);
  const hostSuffix = host ? ` (${host})` : '';
  console.log(pc.green(`✔ Saved ${provider}${hostSuffix} token securely to ${savedPath}`));
}

export function runAuthStatusCommand(): void {
  const gh = resolveProviderToken('github');
  const gl = resolveProviderToken('gitlab');
  const creds = readCredentials();

  console.log(pc.bold('\nAuthentication Status:\n'));
  console.log(
    `  GitHub: ${gh.token ? pc.green(`authenticated (${gh.source})`) : pc.yellow('not configured')}`,
  );
  console.log(
    `  GitLab: ${gl.token ? pc.green(`authenticated (${gl.source})`) : pc.yellow('not configured')}`,
  );

  const glHosts = Object.keys(creds.gitlab?.hosts ?? {});
  if (glHosts.length > 0) {
    console.log(`  GitLab Enterprise hosts: ${pc.cyan(glHosts.join(', '))}`);
  }
  const ghHosts = Object.keys(creds.github?.hosts ?? {});
  if (ghHosts.length > 0) {
    console.log(`  GitHub Enterprise hosts: ${pc.cyan(ghHosts.join(', '))}`);
  }

  console.log(`\n  Credentials file: ${pc.dim(getCredentialsPath())}\n`);
}
