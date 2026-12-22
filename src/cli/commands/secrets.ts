import fs from 'node:fs';
import path from 'node:path';
import * as p from '@clack/prompts';
import pc from 'picocolors';
import { resolveProviderToken } from '../../core/auth/store.js';
import { loadConfig } from '../../core/config/loader.js';
import { validateServiceAccountJson } from '../../core/firebase/validator.js';
import { createCIProvider } from '../../providers/ci/factory.js';
import { getRequiredSecrets } from '../../templates/secrets-checklist.js';

export async function runSecretsListCommand(cwd = process.cwd()): Promise<void> {
  const config = loadConfig(cwd);
  const { token } = resolveProviderToken(config.ci.provider, config.ci.host);
  const required = getRequiredSecrets(config);

  let existing = new Set<string>();
  if (token) {
    const provider = createCIProvider(config, token);
    const list = await provider.listSecrets();
    existing = new Set(list);
  }

  console.log(
    pc.bold(`\nCI Secrets for ${config.ci.repository} (${config.ci.provider}):\n`),
  );

  for (const spec of required) {
    const status = !token
      ? pc.dim('unknown (not logged in)')
      : existing.has(spec.name)
        ? pc.green('✔ configured')
        : spec.required
          ? pc.red('✖ missing (required)')
          : pc.yellow('○ not set (optional)');

    console.log(`  ${pc.cyan(spec.name.padEnd(36))} ${status}`);
    console.log(`    ${pc.dim(spec.description)}`);
  }
  console.log('');
}

export async function runSecretsSetupCommand(cwd = process.cwd()): Promise<void> {
  const config = loadConfig(cwd);
  const { token } = resolveProviderToken(config.ci.provider, config.ci.host);

  if (!token) {
    throw new Error(
      `No ${config.ci.provider} token found. Run "mobship auth login" or set ${config.ci.provider === 'github' ? 'GITHUB_TOKEN' : 'GITLAB_TOKEN'} first.`,
    );
  }

  const provider = createCIProvider(config, token);
  const required = getRequiredSecrets(config);

  let existing = new Set<string>();
  try {
    existing = new Set(await provider.listSecrets());
  } catch {
    // proceed even if listing fails
  }

  p.intro(
    pc.bgCyan(
      pc.black(` mobship secrets setup — ${config.ci.repository} (${config.ci.provider}) `),
    ),
  );

  const selectedNames = await p.multiselect<string>({
    message: 'Select secrets/variables to configure and upload to CI:',
    initialValues: required
      .filter((s) => s.required && !existing.has(s.name))
      .map((s) => s.name),
    options: required.map((s) => ({
      value: s.name,
      label: `${s.name} ${existing.has(s.name) ? pc.green('(already set)') : s.required ? pc.red('(missing)') : pc.dim('(optional)')}`,
      hint: s.description,
    })),
    required: false,
  });

  if (p.isCancel(selectedNames) || selectedNames.length === 0) {
    p.outro('No secrets selected.');
    return;
  }

  const selectedSet = new Set(selectedNames);
  const orderedSpecs = required.filter((s) => selectedSet.has(s.name));

  for (const spec of orderedSpecs) {
    let secretValue = '';

    if (spec.isFile) {
      const filePathOrRaw = await p.text({
        message: `${spec.name}: Enter local file path (or paste raw content, Enter to skip):`,
        placeholder: spec.base64Encode ? './release.keystore' : './firebase-service-account.json',
      });
      if (p.isCancel(filePathOrRaw)) {
        p.cancel('Cancelled.');
        process.exit(0);
      }

      const trimmed = (filePathOrRaw ?? '').trim();
      if (trimmed) {
        const resolvedPath = path.resolve(cwd, trimmed);
        if (fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isFile()) {
          const buf = fs.readFileSync(resolvedPath);
          secretValue = spec.base64Encode ? buf.toString('base64') : buf.toString('utf-8');
        } else {
          secretValue = trimmed;
        }
      }
    } else if (
      spec.name.startsWith('FIREBASE_ANDROID_APP_ID') ||
      spec.name.startsWith('FIREBASE_IOS_APP_ID') ||
      spec.name === 'TELEGRAM_CHAT_ID'
    ) {
      const input = await p.text({
        message: `${spec.name} (${spec.description} — Enter to skip):`,
      });
      if (p.isCancel(input)) {
        p.cancel('Cancelled.');
        process.exit(0);
      }
      secretValue = (input ?? '').trim();
    } else {
      const input = await p.password({
        message: `${spec.name} (${spec.description} — Enter to skip):`,
      });
      if (p.isCancel(input)) {
        p.cancel('Cancelled.');
        process.exit(0);
      }
      secretValue = (input ?? '').trim();
    }

    if (!secretValue) {
      p.log.warn(`Skipped ${spec.name} (empty value).`);
      continue;
    }

    if (spec.name === 'FIREBASE_SERVICE_ACCOUNT_JSON') {
      const check = validateServiceAccountJson(secretValue);
      if (!check.valid) {
        p.log.error(pc.red(`✖ Invalid FIREBASE_SERVICE_ACCOUNT_JSON: ${check.error}`));
        continue;
      }
      p.log.info(
        pc.dim(
          `Verified Service Account JSON (project_id: ${check.data!.project_id}, email: ${check.data!.client_email})`,
        ),
      );
    }

    const spinner = p.spinner();
    spinner.start(`Uploading ${spec.name} to ${config.ci.provider}...`);
    await provider.setSecret(spec.name, secretValue);
    spinner.stop(pc.green(`✔ Uploaded ${spec.name}`));
  }

  p.outro(pc.green('All selected secrets uploaded! Run "mobship doctor" to verify.'));
}

export async function runSecretsSetCommand(
  name: string,
  valueOrFile: string,
  options: { base64?: boolean; cwd?: string } = {},
): Promise<void> {
  const cwd = options.cwd ?? process.cwd();
  const config = loadConfig(cwd);
  const { token } = resolveProviderToken(config.ci.provider, config.ci.host);

  if (!token) {
    throw new Error(
      `No ${config.ci.provider} token found. Run "mobship auth login" or set ${config.ci.provider === 'github' ? 'GITHUB_TOKEN' : 'GITLAB_TOKEN'} first.`,
    );
  }

  const trimmed = valueOrFile.trim();
  const resolvedPath = path.resolve(cwd, trimmed);
  let secretValue = trimmed;
  if (fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isFile()) {
    const buf = fs.readFileSync(resolvedPath);
    secretValue = options.base64 ? buf.toString('base64') : buf.toString('utf-8');
  }

  if (name === 'FIREBASE_SERVICE_ACCOUNT_JSON') {
    const check = validateServiceAccountJson(secretValue);
    if (!check.valid) {
      throw new Error(`Invalid FIREBASE_SERVICE_ACCOUNT_JSON: ${check.error}`);
    }
    console.log(
      pc.dim(
        `Verified Service Account JSON (project_id: ${check.data!.project_id}, email: ${check.data!.client_email})`,
      ),
    );
  }

  const provider = createCIProvider(config, token);
  await provider.setSecret(name, secretValue);
  console.log(pc.green(`✔ Uploaded ${name} to ${config.ci.provider} (${config.ci.repository})`));
}
