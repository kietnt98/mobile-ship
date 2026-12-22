import type { MobshipConfig } from '../core/config/schema.js';

function renderTagsBlock(tags?: string[], defaultTags?: string[]): string {
  const effective = tags && tags.length > 0 ? tags : defaultTags;
  if (!effective || effective.length === 0) return '';
  return `  tags:\n${effective.map((t) => `    - ${t}`).join('\n')}\n`;
}

function renderCliBootstrapSnippet(cliPackage: string, caCertPath?: string, npmRegistry?: string): string {
  const lines: string[] = [];
  if (caCertPath) {
    lines.push(`    - export NODE_EXTRA_CA_CERTS="${caCertPath}"`);
    lines.push(`    - git config --global http.sslCAInfo "${caCertPath}"`);
  }
  if (npmRegistry) {
    lines.push(`    - export npm_config_registry="${npmRegistry}"`);
  }
  lines.push(
    `    - |
      CLI_PKG="${cliPackage}"
      if [[ "$CLI_PKG" == github:* ]]; then
        REPO_SLUG="\${CLI_PKG#github:}"
        if [ -n "$MOBSHIP_CLI_TOKEN" ]; then
          CLONE_URL="https://x-access-token:\${MOBSHIP_CLI_TOKEN}@github.com/\${REPO_SLUG}.git"
        else
          CLONE_URL="https://github.com/\${REPO_SLUG}.git"
        fi
        (cd /tmp && rm -rf mobship-cli && git clone --depth 1 "$CLONE_URL" mobship-cli && cd mobship-cli && npm ci --no-audit --no-fund && npm run build)
        MOBSHIP_BIN="node /tmp/mobship-cli/dist/cli/index.js"
      elif [[ "$CLI_PKG" == http://* || "$CLI_PKG" == https://* ]]; then
        CLONE_URL="$CLI_PKG"
        if [ -n "$MOBSHIP_CLI_TOKEN" ]; then
          CLONE_URL="\${CLONE_URL/https:\\/\\//https://oauth2:\${MOBSHIP_CLI_TOKEN}@}"
        elif [ -n "$CI_JOB_TOKEN" ]; then
          CLONE_URL="\${CLONE_URL/https:\\/\\//https://gitlab-ci-token:\${CI_JOB_TOKEN}@}"
        fi
        (cd /tmp && rm -rf mobship-cli && git clone --depth 1 "$CLONE_URL" mobship-cli && cd mobship-cli && npm ci --no-audit --no-fund && npm run build)
        MOBSHIP_BIN="node /tmp/mobship-cli/dist/cli/index.js"
      else
        MOBSHIP_BIN="npx --yes $CLI_PKG"
      fi`,
  );
  return lines.join('\n');
}

export function renderGitLabCiConfig(config: MobshipConfig): string {
  const hasAndroid = config.project.platforms.includes('android');
  const hasIos = config.project.platforms.includes('ios');
  const isFlutter = config.project.type === 'flutter';
  const cliPackage = config.ci.cli_package ?? 'mobship';
  const defaultEnv = Object.keys(config.environments)[0] ?? 'dev';

  const gitlabCfg = config.ci.gitlab;
  const resolveTags = renderTagsBlock(gitlabCfg?.runner_tags?.resolve);
  const androidTags = renderTagsBlock(gitlabCfg?.runner_tags?.android);
  const iosTags = renderTagsBlock(gitlabCfg?.runner_tags?.ios, ['macos']);
  const notifyTags = renderTagsBlock(gitlabCfg?.runner_tags?.notify);

  const cliBootstrap = renderCliBootstrapSnippet(
    cliPackage,
    gitlabCfg?.ca_cert_path,
    gitlabCfg?.npm_registry,
  );

  const androidJob = hasAndroid
    ? `
mobship:build:android:
  stage: build
  image: ${isFlutter ? 'ghcr.io/cirruslabs/flutter:stable' : 'mingc/android-build-box:latest'}
${androidTags}  needs:
    - job: mobship:resolve
      artifacts: true
  rules:
    - if: '$MOBSHIP_ACTION == "build" && ($MOBSHIP_PLATFORM == "all" || $MOBSHIP_PLATFORM == "android")'
  cache:
    key: "mobship-gradle-$CI_COMMIT_REF_SLUG"
    paths:
      - .gradle/caches
      - .gradle/wrapper
  variables:
    GRADLE_USER_HOME: "$CI_PROJECT_DIR/.gradle"
  script:
    - if [ -n "$ANDROID_KEYSTORE_BASE64" ]; then echo "$ANDROID_KEYSTORE_BASE64" | base64 -d > /tmp/keystore.jks; fi
    - if [ -n "$FIREBASE_SERVICE_ACCOUNT_JSON" ]; then echo "$FIREBASE_SERVICE_ACCOUNT_JSON" > /tmp/firebase-service-account.json; fi
    - export ANDROID_KEYSTORE_PATH=/tmp/keystore.jks
    - export FIREBASE_SERVICE_ACCOUNT_PATH=/tmp/firebase-service-account.json
    - if [ -z "$MOBSHIP_FIREBASE_ANDROID_APP_ID" ] && [ -n "$MOBSHIP_FIREBASE_ANDROID_APP_ID_ENV" ]; then export MOBSHIP_FIREBASE_ANDROID_APP_ID=$(eval echo "\\$$MOBSHIP_FIREBASE_ANDROID_APP_ID_ENV"); fi
    ${isFlutter ? '- flutter pub get' : '# Android Native project'}
    - bundle install
    - bundle exec fastlane android distribute
    - |
      if [ -f mobship-firebase-url.txt ]; then
        echo "MOBSHIP_FIREBASE_URL=$(cat mobship-firebase-url.txt)" > mobship-android.env
      else
        touch mobship-android.env
      fi
  artifacts:
    when: always
    expire_in: 30 days
    reports:
      dotenv: mobship-android.env
    paths:
      - build/app/outputs/**/*.apk
      - build/app/outputs/**/*.aab
      - app/build/outputs/**/*.apk
      - app/build/outputs/**/*.aab
`
    : '';

  const iosJob = hasIos
    ? `
mobship:build:ios:
  stage: build
${iosTags}  needs:
    - job: mobship:resolve
      artifacts: true
  rules:
    - if: '$MOBSHIP_ACTION == "build" && ($MOBSHIP_PLATFORM == "all" || $MOBSHIP_PLATFORM == "ios")'
  script:
    - if [ -n "$FIREBASE_SERVICE_ACCOUNT_JSON" ]; then echo "$FIREBASE_SERVICE_ACCOUNT_JSON" > /tmp/firebase-service-account.json; fi
    - if [ -n "$APP_STORE_CONNECT_API_KEY_P8" ]; then echo "$APP_STORE_CONNECT_API_KEY_P8" | base64 -d > /tmp/AuthKey.p8; fi
    - export FIREBASE_SERVICE_ACCOUNT_PATH=/tmp/firebase-service-account.json
    - export APP_STORE_CONNECT_API_KEY_PATH=/tmp/AuthKey.p8
    - if [ -z "$MOBSHIP_FIREBASE_IOS_APP_ID" ] && [ -n "$MOBSHIP_FIREBASE_IOS_APP_ID_ENV" ]; then export MOBSHIP_FIREBASE_IOS_APP_ID=$(eval echo "\\$$MOBSHIP_FIREBASE_IOS_APP_ID_ENV"); fi
    ${isFlutter ? '- flutter pub get' : '# iOS Native project'}
    - bundle install
    - bundle exec fastlane ios distribute
    - |
      if [ -f mobship-firebase-url.txt ]; then
        echo "MOBSHIP_FIREBASE_URL=$(cat mobship-firebase-url.txt)" > mobship-ios.env
      else
        touch mobship-ios.env
      fi
  artifacts:
    when: always
    expire_in: 30 days
    reports:
      dotenv: mobship-ios.env
    paths:
      - build/ios/ipa/*.ipa
      - "*.ipa"
`
    : '';

  return `# Generated by mobship — Mobile CI/CD Automation (GitLab SaaS & GitLab Enterprise)
stages:
  - resolve
  - build
  - notify

variables:
  MOBSHIP_ENV: "${defaultEnv}"
  MOBSHIP_PLATFORM: "${hasAndroid && hasIos ? 'all' : hasAndroid ? 'android' : 'ios'}"

mobship:resolve:
  stage: resolve
  image: node:22-alpine
${resolveTags}  rules:
    - if: '$MOBSHIP_ACTION == "build"'
  before_script:
    - apk add --no-cache git bash
  script:
${cliBootstrap}
    - |
      $MOBSHIP_BIN resolve-build \\
        --env "$MOBSHIP_ENV" \\
        --version "$MOBSHIP_VERSION" \\
        --build-number "$MOBSHIP_BUILD_NUMBER" \\
        --bump "$MOBSHIP_BUMP" \\
        --notes "$MOBSHIP_NOTES" \\
        --output-dotenv mobship.env
  artifacts:
    reports:
      dotenv: mobship.env
${androidJob}${iosJob}
mobship:notify:success:
  stage: notify
  image: node:22-alpine
${notifyTags}  when: on_success
  rules:
    - if: '$MOBSHIP_ACTION == "build"'
  before_script:
    - apk add --no-cache git bash
  script:
    - |
      if [ "$MOBSHIP_AUTO_TAG" = "true" ] && [ -n "$MOBSHIP_TAG_NAME" ]; then
        git config user.name "mobship-bot"
        git config user.email "mobship-bot@gitlab.local"
        git tag -f "$MOBSHIP_TAG_NAME"
        if [ -n "$MOBSHIP_GIT_PUSH_TOKEN" ]; then
          PUSH_URL="\${CI_REPOSITORY_URL/gitlab-ci-token:\${CI_JOB_TOKEN}/oauth2:\${MOBSHIP_GIT_PUSH_TOKEN}}"
          git push "$PUSH_URL" "refs/tags/$MOBSHIP_TAG_NAME" --force || true
        fi
      fi
${cliBootstrap}
    - |
      $MOBSHIP_BIN notify \\
        --status success \\
        --env "$MOBSHIP_ENV" \\
        --platform "$MOBSHIP_PLATFORM" \\
        --version "$MOBSHIP_VERSION_NAME" \\
        --build-number "$MOBSHIP_BUILD_NUMBER" \\
        --branch "$CI_COMMIT_REF_NAME" \\
        --commit "$CI_COMMIT_SHORT_SHA" \\
        --firebase-url "$MOBSHIP_FIREBASE_URL" \\
        --pipeline-url "$CI_PIPELINE_URL"

mobship:notify:failure:
  stage: notify
  image: node:22-alpine
${notifyTags}  when: on_failure
  rules:
    - if: '$MOBSHIP_ACTION == "build"'
  before_script:
    - apk add --no-cache git bash
  script:
${cliBootstrap}
    - |
      $MOBSHIP_BIN notify \\
        --status failure \\
        --env "$MOBSHIP_ENV" \\
        --platform "$MOBSHIP_PLATFORM" \\
        --version "\${MOBSHIP_VERSION_NAME:-unknown}" \\
        --build-number "\${MOBSHIP_BUILD_NUMBER:-0}" \\
        --branch "$CI_COMMIT_REF_NAME" \\
        --commit "$CI_COMMIT_SHORT_SHA" \\
        --pipeline-url "$CI_PIPELINE_URL"

mobship:track-review:
  stage: notify
  image: node:22-alpine
${notifyTags}  rules:
    - if: '$CI_PIPELINE_SOURCE == "schedule" || $MOBSHIP_ACTION == "track-review"'
  cache:
    key: "mobship-review-state"
    paths:
      - .mobship/review-state.json
  before_script:
    - apk add --no-cache git bash
  script:
${cliBootstrap}
    - $MOBSHIP_BIN track-review --state-file .mobship/review-state.json --notify
`;
}

export function renderGitLabRootInclude(): string {
  return `# Included by mobship — Mobile CI/CD Automation
include:
  - local: '.mobship/gitlab-ci.yml'
`;
}
