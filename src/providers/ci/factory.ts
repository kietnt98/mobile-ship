import type { MobshipConfig } from '../../core/config/schema.js';
import { GitHubProvider } from './github.js';
import { GitLabProvider } from './gitlab.js';
import type { CIProvider } from './types.js';

export function createCIProvider(config: MobshipConfig, token: string): CIProvider {
  switch (config.ci.provider) {
    case 'github':
      return new GitHubProvider({
        repository: config.ci.repository,
        token,
        host: config.ci.host,
      });
    case 'gitlab':
      return new GitLabProvider({
        repository: config.ci.repository,
        token,
        host: config.ci.host,
      });
  }
}
