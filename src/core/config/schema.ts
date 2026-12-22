import { z } from 'zod';

export const ProjectTypeSchema = z.enum(['flutter', 'android', 'ios']);
export type ProjectType = z.infer<typeof ProjectTypeSchema>;

export const PlatformSchema = z.enum(['android', 'ios']);
export type Platform = z.infer<typeof PlatformSchema>;

export const CIProviderTypeSchema = z.enum(['github', 'gitlab']);
export type CIProviderType = z.infer<typeof CIProviderTypeSchema>;

export const VersionStrategySchema = z.enum([
  'project_file',
  'git_tag',
  'custom_command',
  'manual',
]);
export type VersionStrategy = z.infer<typeof VersionStrategySchema>;

export const BuildNumberStrategySchema = z.enum([
  'project_file',
  'ci_run',
  'timestamp',
  'git_commit_count',
  'custom_command',
  'manual',
]);
export type BuildNumberStrategy = z.infer<typeof BuildNumberStrategySchema>;

export const AutoBumpStrategySchema = z.enum([
  'none',
  'patch',
  'minor',
  'major',
  'conventional',
]);
export type AutoBumpStrategy = z.infer<typeof AutoBumpStrategySchema>;

export const IosExportMethodSchema = z.enum([
  'ad-hoc',
  'development',
  'enterprise',
  'app-store',
]);

export const EnvironmentConfigSchema = z.object({
  android_flavor: z.string().optional(),
  ios_scheme: z.string().optional(),
  ios_export_method: IosExportMethodSchema.default('ad-hoc'),
  version_suffix: z.string().optional(),
  version_format: z.string().optional(),
  auto_bump: AutoBumpStrategySchema.optional(),
  dart_define_file: z.string().optional(),
  build_args: z.array(z.string()).default([]),
  firebase_android_app_id: z.string().optional(),
  firebase_ios_app_id: z.string().optional(),
  firebase_android_app_id_env: z.string().optional(),
  firebase_ios_app_id_env: z.string().optional(),
  firebase_groups: z.array(z.string()).default([]),
  promotable_to_store: z.boolean().default(false),
});
export type EnvironmentConfig = z.infer<typeof EnvironmentConfigSchema>;

export const VersioningConfigSchema = z.object({
  version_strategy: VersionStrategySchema.default('project_file'),
  build_number_strategy: BuildNumberStrategySchema.default('ci_run'),
  build_number_offset: z.number().int().nonnegative().default(0),
  auto_bump: AutoBumpStrategySchema.default('none'),
  format: z.string().optional(),
  auto_tag: z.boolean().default(false),
  tag_format: z.string().default('{env}/v{version}+{build}'),
  tag_prefix: z.string().default('v'),
  command: z.string().optional(),
  default_version: z.string().default('1.0.0'),
});
export type VersioningConfig = z.infer<typeof VersioningConfigSchema>;

export const NotificationsConfigSchema = z.object({
  telegram: z
    .object({
      enabled: z.boolean().default(false),
      parse_mode: z.enum(['HTML', 'MarkdownV2']).default('HTML'),
    })
    .default({ enabled: false, parse_mode: 'HTML' }),
  discord: z
    .object({
      enabled: z.boolean().default(false),
      username: z.string().default('Mobship Bot'),
    })
    .default({ enabled: false, username: 'Mobship Bot' }),
});
export type NotificationsConfig = z.infer<typeof NotificationsConfigSchema>;

export const BotConfigSchema = z.object({
  prefix: z.string().min(1).default('!'),
  allowed_user_ids: z.array(z.union([z.string(), z.number()]).transform(String)).default([]),
  allowed_chat_ids: z.array(z.union([z.string(), z.number()]).transform(String)).default([]),
  telegram: z
    .object({
      enabled: z.boolean().default(true),
    })
    .default({ enabled: true }),
  discord: z
    .object({
      enabled: z.boolean().default(true),
    })
    .default({ enabled: true }),
});
export type BotConfig = z.infer<typeof BotConfigSchema>;

export const StoresConfigSchema = z
  .object({
    android: z
      .object({
        package_name: z.string().optional(),
        default_track: z.string().default('internal'),
      })
      .optional(),
    ios: z
      .object({
        bundle_id: z.string().optional(),
        app_id: z.string().optional(),
      })
      .optional(),
  })
  .optional();

export const GitLabEnterpriseConfigSchema = z.object({
  runner_tags: z
    .object({
      resolve: z.array(z.string()).optional(),
      android: z.array(z.string()).optional(),
      ios: z.array(z.string()).optional(),
      notify: z.array(z.string()).optional(),
    })
    .optional(),
  ca_cert_path: z.string().optional(),
  npm_registry: z.string().url().optional(),
});
export type GitLabEnterpriseConfig = z.infer<typeof GitLabEnterpriseConfigSchema>;

export const MobshipConfigSchema = z.object({
  project: z.object({
    name: z.string().min(1, 'Project name is required'),
    type: ProjectTypeSchema,
    platforms: z.array(PlatformSchema).min(1, 'At least one platform is required'),
    android_dir: z.string().optional(),
    ios_dir: z.string().optional(),
  }),
  ci: z.object({
    provider: CIProviderTypeSchema,
    repository: z.string().min(1, 'Repository (e.g. owner/repo) is required'),
    host: z.string().url().optional(),
    default_branch: z.string().default('main'),
    cli_package: z.string().default('mobship'),
    gitlab: GitLabEnterpriseConfigSchema.optional(),
  }),
  versioning: VersioningConfigSchema.default({}),
  environments: z
    .record(
      z.string().regex(/^[a-zA-Z0-9_-]+$/, 'Environment name must be alphanumeric, dash, or underscore'),
      EnvironmentConfigSchema,
    )
    .refine((envs) => Object.keys(envs).length > 0, {
      message: 'At least one environment must be configured',
    }),
  notifications: NotificationsConfigSchema.default({}),
  bot: BotConfigSchema.optional(),
  stores: StoresConfigSchema,
});

export type MobshipConfig = z.infer<typeof MobshipConfigSchema>;
