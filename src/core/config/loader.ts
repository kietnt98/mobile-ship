import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { MobshipConfigSchema, type MobshipConfig, type EnvironmentConfig } from './schema.js';

export const CONFIG_FILENAME = '.mobship.yml';

export function getConfigPath(cwd = process.cwd()): string {
  return path.join(cwd, CONFIG_FILENAME);
}

export function configExists(cwd = process.cwd()): boolean {
  return fs.existsSync(getConfigPath(cwd));
}

export function loadConfig(cwd = process.cwd()): MobshipConfig {
  const configPath = getConfigPath(cwd);
  if (!fs.existsSync(configPath)) {
    throw new Error(
      `Config file not found at ${configPath}. Run "mobship init" first to set up this repository.`,
    );
  }

  const raw = fs.readFileSync(configPath, 'utf-8');
  const parsed = YAML.parse(raw);
  const result = MobshipConfigSchema.safeParse(parsed);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid ${CONFIG_FILENAME}:\n${details}`);
  }

  return result.data;
}

export function saveConfig(config: MobshipConfig, cwd = process.cwd()): string {
  const validated = MobshipConfigSchema.parse(config);
  const configPath = getConfigPath(cwd);
  const header = '# Mobship Mobile CI/CD Configuration\n# Docs: https://github.com/mobship/mobship\n\n';
  const yamlContent = YAML.stringify(validated, { indent: 2 });
  fs.writeFileSync(configPath, header + yamlContent, 'utf-8');
  return configPath;
}

export function getEnvironmentConfig(
  config: MobshipConfig,
  envName: string,
): { name: string; env: EnvironmentConfig } {
  const env = config.environments[envName];
  if (!env) {
    const available = Object.keys(config.environments).join(', ');
    throw new Error(
      `Environment "${envName}" is not defined in ${CONFIG_FILENAME}. Available environments: ${available}`,
    );
  }
  return { name: envName, env };
}

export function getEnvSecretVarName(prefix: string, envName: string): string {
  const normalized = envName.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase();
  return `${prefix}_${normalized}`;
}
