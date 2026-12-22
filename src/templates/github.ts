import type { MobshipConfig } from '../core/config/schema.js';
import { getEnvSecretVarName } from '../core/config/loader.js';

export function renderGitHubBuildWorkflow(config: MobshipConfig): string {
  const hasAndroid = config.project.platforms.includes('android');
  const hasIos = config.project.platforms.includes('ios');
  const isFlutter = config.project.type === 'flutter';
  const cliPackage = config.ci.cli_package ?? 'mobship';
  const envNames = Object.keys(config.environments);
  const defaultEnv = envNames[0] ?? 'dev';

  const platformOptions =
    hasAndroid && hasIos
      ? ['all', 'android', 'ios']
      : hasAndroid
        ? ['android']
        : ['ios'];

  const androidSecretMappings = Object.entries(config.environments)
    .map(([name, env]) => {
      const varName = env.firebase_android_app_id_env ?? getEnvSecretVarName('FIREBASE_ANDROID_APP_ID', name);
      return `          ${varName}: \${{ secrets.${varName} }}`;
    })
    .join('\n');

  const iosSecretMappings = Object.entries(config.environments)
    .map(([name, env]) => {
      const varName = env.firebase_ios_app_id_env ?? getEnvSecretVarName('FIREBASE_IOS_APP_ID', name);
      return `          ${varName}: \${{ secrets.${varName} }}`;
    })
    .join('\n');

  const notifyNeeds = [
    'resolve',
    ...(hasAndroid ? ['build-android'] : []),
    ...(hasIos ? ['build-ios'] : []),
  ];

  const androidJob = hasAndroid
    ? `
  build-android:
    name: Build & Distribute Android
    needs: [resolve]
    if: inputs.platform == 'all' || inputs.platform == 'android'
    runs-on: ubuntu-latest
    outputs:
      firebase_url: \${{ steps.distribute.outputs.firebase_url }}
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Java 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'

      - name: Cache Gradle dependencies
        uses: actions/cache@v4
        with:
          path: |
            ~/.gradle/caches
            ~/.gradle/wrapper
          key: \${{ runner.os }}-gradle-\${{ hashFiles('**/*.gradle*', '**/gradle-wrapper.properties') }}
          restore-keys: |
            \${{ runner.os }}-gradle-
${
  isFlutter
    ? `
      - name: Set up Flutter
        uses: subosito/flutter-action@v2
        with:
          cache: true
      - name: Install Flutter dependencies
        run: flutter pub get
`
    : ''
}
      - name: Set up Ruby & Fastlane
        uses: ruby/setup-ruby@v1
        with:
          ruby-version: '3.2'
          bundler-cache: true

      - name: Prepare Signing & Firebase Credentials
        env:
          ANDROID_KEYSTORE_BASE64: \${{ secrets.ANDROID_KEYSTORE_BASE64 }}
          FIREBASE_SERVICE_ACCOUNT_JSON: \${{ secrets.FIREBASE_SERVICE_ACCOUNT_JSON }}
        run: |
          if [ -n "$ANDROID_KEYSTORE_BASE64" ]; then
            echo "$ANDROID_KEYSTORE_BASE64" | base64 --decode > /tmp/keystore.jks
          fi
          if [ -n "$FIREBASE_SERVICE_ACCOUNT_JSON" ]; then
            echo "$FIREBASE_SERVICE_ACCOUNT_JSON" > /tmp/firebase-service-account.json
          fi

      - name: Build & Upload to Firebase App Distribution
        id: distribute
        env:
          MOBSHIP_ENV: \${{ needs.resolve.outputs.env }}
          MOBSHIP_VERSION_NAME: \${{ needs.resolve.outputs.version_name }}
          MOBSHIP_BUILD_NUMBER: \${{ needs.resolve.outputs.build_number }}
          MOBSHIP_ANDROID_FLAVOR: \${{ needs.resolve.outputs.android_flavor }}
          MOBSHIP_DART_DEFINE_FILE: \${{ needs.resolve.outputs.dart_define_file }}
          MOBSHIP_FIREBASE_GROUPS: \${{ needs.resolve.outputs.firebase_groups }}
          MOBSHIP_FIREBASE_ANDROID_APP_ID: \${{ needs.resolve.outputs.firebase_android_app_id }}
          MOBSHIP_FIREBASE_ANDROID_APP_ID_ENV: \${{ needs.resolve.outputs.firebase_android_app_id_env }}
          MOBSHIP_RELEASE_NOTES: \${{ needs.resolve.outputs.release_notes }}
          ANDROID_KEYSTORE_PATH: /tmp/keystore.jks
          ANDROID_KEYSTORE_PASSWORD: \${{ secrets.ANDROID_KEYSTORE_PASSWORD }}
          ANDROID_KEY_ALIAS: \${{ secrets.ANDROID_KEY_ALIAS }}
          ANDROID_KEY_PASSWORD: \${{ secrets.ANDROID_KEY_PASSWORD }}
          FIREBASE_SERVICE_ACCOUNT_PATH: /tmp/firebase-service-account.json
          FIREBASE_TOKEN: \${{ secrets.FIREBASE_TOKEN }}
${androidSecretMappings}
        run: |
          if [ -z "$MOBSHIP_FIREBASE_ANDROID_APP_ID" ] && [ -n "$MOBSHIP_FIREBASE_ANDROID_APP_ID_ENV" ]; then
            export MOBSHIP_FIREBASE_ANDROID_APP_ID="\${!MOBSHIP_FIREBASE_ANDROID_APP_ID_ENV}"
          fi
          bundle exec fastlane android distribute

      - name: Upload Android Build Artifact
        uses: actions/upload-artifact@v4
        if: always()
        with:
          name: android-\${{ needs.resolve.outputs.env }}-\${{ needs.resolve.outputs.version_name }}-\${{ needs.resolve.outputs.build_number }}
          path: |
            build/app/outputs/**/*.apk
            build/app/outputs/**/*.aab
            app/build/outputs/**/*.apk
            app/build/outputs/**/*.aab
          if-no-files-found: ignore
`
    : '';

  const iosJob = hasIos
    ? `
  build-ios:
    name: Build & Distribute iOS
    needs: [resolve]
    if: inputs.platform == 'all' || inputs.platform == 'ios'
    runs-on: macos-latest
    outputs:
      firebase_url: \${{ steps.distribute.outputs.firebase_url }}
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
${
  isFlutter
    ? `
      - name: Set up Flutter
        uses: subosito/flutter-action@v2
        with:
          cache: true
      - name: Install Flutter dependencies
        run: flutter pub get
`
    : ''
}
      - name: Set up Ruby & Fastlane
        uses: ruby/setup-ruby@v1
        with:
          ruby-version: '3.2'
          bundler-cache: true

      - name: Prepare Signing & Firebase Credentials
        env:
          FIREBASE_SERVICE_ACCOUNT_JSON: \${{ secrets.FIREBASE_SERVICE_ACCOUNT_JSON }}
          APP_STORE_CONNECT_API_KEY_P8: \${{ secrets.APP_STORE_CONNECT_API_KEY_P8 }}
        run: |
          if [ -n "$FIREBASE_SERVICE_ACCOUNT_JSON" ]; then
            echo "$FIREBASE_SERVICE_ACCOUNT_JSON" > /tmp/firebase-service-account.json
          fi
          if [ -n "$APP_STORE_CONNECT_API_KEY_P8" ]; then
            echo "$APP_STORE_CONNECT_API_KEY_P8" | base64 --decode > /tmp/AuthKey.p8
          fi

      - name: Build & Upload to Firebase App Distribution
        id: distribute
        env:
          MOBSHIP_ENV: \${{ needs.resolve.outputs.env }}
          MOBSHIP_VERSION_NAME: \${{ needs.resolve.outputs.version_name }}
          MOBSHIP_BUILD_NUMBER: \${{ needs.resolve.outputs.build_number }}
          MOBSHIP_IOS_SCHEME: \${{ needs.resolve.outputs.ios_scheme }}
          MOBSHIP_IOS_EXPORT_METHOD: \${{ needs.resolve.outputs.ios_export_method }}
          MOBSHIP_DART_DEFINE_FILE: \${{ needs.resolve.outputs.dart_define_file }}
          MOBSHIP_FIREBASE_GROUPS: \${{ needs.resolve.outputs.firebase_groups }}
          MOBSHIP_FIREBASE_IOS_APP_ID: \${{ needs.resolve.outputs.firebase_ios_app_id }}
          MOBSHIP_FIREBASE_IOS_APP_ID_ENV: \${{ needs.resolve.outputs.firebase_ios_app_id_env }}
          MOBSHIP_RELEASE_NOTES: \${{ needs.resolve.outputs.release_notes }}
          FIREBASE_SERVICE_ACCOUNT_PATH: /tmp/firebase-service-account.json
          FIREBASE_TOKEN: \${{ secrets.FIREBASE_TOKEN }}
          APP_STORE_CONNECT_API_KEY_ID: \${{ secrets.APP_STORE_CONNECT_API_KEY_ID }}
          APP_STORE_CONNECT_ISSUER_ID: \${{ secrets.APP_STORE_CONNECT_ISSUER_ID }}
          APP_STORE_CONNECT_API_KEY_PATH: /tmp/AuthKey.p8
          MATCH_GIT_URL: \${{ secrets.MATCH_GIT_URL }}
          MATCH_PASSWORD: \${{ secrets.MATCH_PASSWORD }}
${iosSecretMappings}
        run: |
          if [ -z "$MOBSHIP_FIREBASE_IOS_APP_ID" ] && [ -n "$MOBSHIP_FIREBASE_IOS_APP_ID_ENV" ]; then
            export MOBSHIP_FIREBASE_IOS_APP_ID="\${!MOBSHIP_FIREBASE_IOS_APP_ID_ENV}"
          fi
          bundle exec fastlane ios distribute

      - name: Upload iOS Build Artifact
        uses: actions/upload-artifact@v4
        if: always()
        with:
          name: ios-\${{ needs.resolve.outputs.env }}-\${{ needs.resolve.outputs.version_name }}-\${{ needs.resolve.outputs.build_number }}
          path: |
            build/ios/ipa/*.ipa
            *.ipa
          if-no-files-found: ignore
`
    : '';

  const statusExpression =
    hasAndroid && hasIos
      ? "(needs.resolve.result == 'failure' || needs.build-android.result == 'failure' || needs.build-ios.result == 'failure') && 'failure' || 'success'"
      : hasAndroid
        ? "(needs.resolve.result == 'failure' || needs.build-android.result == 'failure') && 'failure' || 'success'"
        : "(needs.resolve.result == 'failure' || needs.build-ios.result == 'failure') && 'failure' || 'success'";

  return `# Generated by mobship — Mobile CI/CD Automation
name: Mobship Build & Distribute

permissions:
  contents: write

on:
  workflow_dispatch:
    inputs:
      env:
        description: "Target environment (${envNames.join(', ')})"
        required: true
        default: "${defaultEnv}"
        type: string
      platform:
        description: "Target platform"
        required: true
        default: "${platformOptions[0]}"
        type: choice
        options:
${platformOptions.map((p) => `          - ${p}`).join('\n')}
      version:
        description: "Optional version override (e.g. 1.2.3)"
        required: false
        type: string
      build_number:
        description: "Optional build number override"
        required: false
        type: string
      bump:
        description: "Optional semver bump (patch, minor, major)"
        required: false
        type: string
      notes:
        description: "Optional custom release notes"
        required: false
        type: string

jobs:
  resolve:
    name: Resolve Dynamic Config & Version
    runs-on: ubuntu-latest
    outputs:
      env: \${{ steps.resolve.outputs.env }}
      version_name: \${{ steps.resolve.outputs.version_name }}
      build_number: \${{ steps.resolve.outputs.build_number }}
      auto_tag: \${{ steps.resolve.outputs.auto_tag }}
      tag_name: \${{ steps.resolve.outputs.tag_name }}
      android_flavor: \${{ steps.resolve.outputs.android_flavor }}
      ios_scheme: \${{ steps.resolve.outputs.ios_scheme }}
      ios_export_method: \${{ steps.resolve.outputs.ios_export_method }}
      dart_define_file: \${{ steps.resolve.outputs.dart_define_file }}
      firebase_groups: \${{ steps.resolve.outputs.firebase_groups }}
      firebase_android_app_id: \${{ steps.resolve.outputs.firebase_android_app_id }}
      firebase_ios_app_id: \${{ steps.resolve.outputs.firebase_ios_app_id }}
      firebase_android_app_id_env: \${{ steps.resolve.outputs.firebase_android_app_id_env }}
      firebase_ios_app_id_env: \${{ steps.resolve.outputs.firebase_ios_app_id_env }}
      release_notes: \${{ steps.resolve.outputs.release_notes }}
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '22'

      - name: Resolve environment, version & release notes
        id: resolve
        env:
          MOBSHIP_CLI_TOKEN: \${{ secrets.MOBSHIP_CLI_TOKEN }}
        run: |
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
          else
            MOBSHIP_BIN="npx --yes $CLI_PKG"
          fi
          $MOBSHIP_BIN resolve-build \\
            --env "\${{ inputs.env }}" \\
            --version "\${{ inputs.version }}" \\
            --build-number "\${{ inputs.build_number }}" \\
            --bump "\${{ inputs.bump }}" \\
            --notes "\${{ inputs.notes }}" \\
            --output-github
${androidJob}${iosJob}
  notify:
    name: Send Release Notes Notification
    needs: [${notifyNeeds.join(', ')}]
    if: always()
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '22'

      - name: Create & push auto Git tag (if enabled)
        if: \${{ needs.resolve.outputs.auto_tag == 'true' && (${statusExpression}) == 'success' }}
        run: |
          git config user.name "mobship-bot"
          git config user.email "mobship-bot@users.noreply.github.com"
          git tag -f "\${{ needs.resolve.outputs.tag_name }}"
          git push origin "refs/tags/\${{ needs.resolve.outputs.tag_name }}" --force

      - name: Notify Telegram / Discord
        env:
          MOBSHIP_CLI_TOKEN: \${{ secrets.MOBSHIP_CLI_TOKEN }}
          TELEGRAM_BOT_TOKEN: \${{ secrets.TELEGRAM_BOT_TOKEN }}
          TELEGRAM_CHAT_ID: \${{ secrets.TELEGRAM_CHAT_ID }}
          DISCORD_WEBHOOK_URL: \${{ secrets.DISCORD_WEBHOOK_URL }}
          MOBSHIP_RELEASE_NOTES: \${{ needs.resolve.outputs.release_notes }}
        run: |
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
          else
            MOBSHIP_BIN="npx --yes $CLI_PKG"
          fi
          $MOBSHIP_BIN notify \\
            --status "\${{ ${statusExpression} }}" \\
            --env "\${{ needs.resolve.outputs.env || inputs.env }}" \\
            --platform "\${{ inputs.platform }}" \\
            --version "\${{ needs.resolve.outputs.version_name || 'unknown' }}" \\
            --build-number "\${{ needs.resolve.outputs.build_number || '0' }}" \\
            --branch "\${{ github.ref_name }}" \\
            --commit "\${{ github.sha }}" \\
            --firebase-url "\${{ ${hasAndroid && hasIos ? 'needs.build-android.outputs.firebase_url || needs.build-ios.outputs.firebase_url' : hasAndroid ? 'needs.build-android.outputs.firebase_url' : 'needs.build-ios.outputs.firebase_url'} }}" \\
            --pipeline-url "\${{ github.server_url }}/\${{ github.repository }}/actions/runs/\${{ github.run_id }}"
`;
}

export function renderGitHubReleaseWorkflow(config: MobshipConfig): string {
  const hasAndroid = config.project.platforms.includes('android');
  const hasIos = config.project.platforms.includes('ios');
  const cliPackage = config.ci.cli_package ?? 'mobship';

  const storeOptions =
    hasAndroid && hasIos
      ? ['google-play', 'app-store', 'both']
      : hasAndroid
        ? ['google-play']
        : ['app-store'];

  const androidJob = hasAndroid
    ? `
  release-android:
    name: Promote Android Build to Google Play
    if: inputs.store == 'google-play' || inputs.store == 'both'
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Ruby & Fastlane
        uses: ruby/setup-ruby@v1
        with:
          ruby-version: '3.2'
          bundler-cache: true

      - name: Download selected build artifact from GitHub Releases
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        run: |
          mkdir -p /tmp/mobship-release
          gh release download "mobship-build/\${{ inputs.build_id }}" -D /tmp/mobship-release -p "*.aab" -p "*.apk" || true
          ARTIFACT=$(ls /tmp/mobship-release/*.aab /tmp/mobship-release/*.apk 2>/dev/null | head -n 1)
          if [ -z "$ARTIFACT" ]; then
            echo "No Android .aab or .apk found in release mobship-build/\${{ inputs.build_id }}"
            exit 1
          fi
          echo "MOBSHIP_ARTIFACT_PATH=$ARTIFACT" >> "$GITHUB_ENV"

      - name: Prepare Google Play Credentials
        env:
          GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: \${{ secrets.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON }}
        run: |
          echo "$GOOGLE_PLAY_SERVICE_ACCOUNT_JSON" > /tmp/google-play-sa.json

      - name: Upload to Google Play via Fastlane
        env:
          GOOGLE_PLAY_SERVICE_ACCOUNT_PATH: /tmp/google-play-sa.json
          MOBSHIP_PLAY_TRACK: \${{ inputs.play_track }}
          MOBSHIP_PLAY_ROLLOUT: \${{ inputs.play_rollout }}
        run: bundle exec fastlane android release
`
    : '';

  const iosJob = hasIos
    ? `
  release-ios:
    name: Promote iOS Build to App Store Connect
    if: inputs.store == 'app-store' || inputs.store == 'both'
    runs-on: macos-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Ruby & Fastlane
        uses: ruby/setup-ruby@v1
        with:
          ruby-version: '3.2'
          bundler-cache: true

      - name: Download selected iOS build artifact from GitHub Releases
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        run: |
          mkdir -p /tmp/mobship-release
          gh release download "mobship-build/\${{ inputs.build_id }}" -D /tmp/mobship-release -p "*.ipa" || true
          ARTIFACT=$(ls /tmp/mobship-release/*.ipa 2>/dev/null | head -n 1)
          if [ -z "$ARTIFACT" ]; then
            echo "No iOS .ipa found in release mobship-build/\${{ inputs.build_id }}"
            exit 1
          fi
          echo "MOBSHIP_ARTIFACT_PATH=$ARTIFACT" >> "$GITHUB_ENV"

      - name: Prepare App Store Connect API Key
        env:
          APP_STORE_CONNECT_API_KEY_P8: \${{ secrets.APP_STORE_CONNECT_API_KEY_P8 }}
        run: |
          echo "$APP_STORE_CONNECT_API_KEY_P8" | base64 --decode > /tmp/AuthKey.p8

      - name: Upload to TestFlight / App Store via Fastlane
        env:
          APP_STORE_CONNECT_API_KEY_ID: \${{ secrets.APP_STORE_CONNECT_API_KEY_ID }}
          APP_STORE_CONNECT_ISSUER_ID: \${{ secrets.APP_STORE_CONNECT_ISSUER_ID }}
          APP_STORE_CONNECT_API_KEY_PATH: /tmp/AuthKey.p8
          MOBSHIP_IOS_DESTINATION: \${{ inputs.ios_destination }}
        run: bundle exec fastlane ios release
`
    : '';

  const needs = [
    ...(hasAndroid ? ['release-android'] : []),
    ...(hasIos ? ['release-ios'] : []),
  ];
  const statusExpr =
    hasAndroid && hasIos
      ? "(needs.release-android.result == 'failure' || needs.release-ios.result == 'failure') && 'failure' || 'success'"
      : hasAndroid
        ? "needs.release-android.result == 'failure' && 'failure' || 'success'"
        : "needs.release-ios.result == 'failure' && 'failure' || 'success'";

  return `# Generated by mobship — Store Release Promotion (Google Play / Apple App Store)
name: Mobship Store Release

on:
  workflow_dispatch:
    inputs:
      build_id:
        description: "Build ID from Build Registry (e.g. prod/1.2.0+45)"
        required: true
        type: string
      store:
        description: "Target store"
        required: true
        default: "${storeOptions[0]}"
        type: choice
        options:
${storeOptions.map((s) => `          - ${s}`).join('\n')}
      play_track:
        description: "Google Play track (internal, alpha, beta, production)"
        required: false
        default: "internal"
        type: string
      play_rollout:
        description: "Google Play staged rollout fraction (e.g. 0.1, 1.0)"
        required: false
        default: "1.0"
        type: string
      ios_destination:
        description: "Apple destination (testflight or appstore)"
        required: false
        default: "testflight"
        type: string
      notes:
        description: "Optional store release notes"
        required: false
        type: string

jobs:${androidJob}${iosJob}
  notify:
    name: Notify Store Submission
    needs: [${needs.join(', ')}]
    if: always()
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '22'

      - name: Send Telegram / Discord notification
        env:
          TELEGRAM_BOT_TOKEN: \${{ secrets.TELEGRAM_BOT_TOKEN }}
          TELEGRAM_CHAT_ID: \${{ secrets.TELEGRAM_CHAT_ID }}
          DISCORD_WEBHOOK_URL: \${{ secrets.DISCORD_WEBHOOK_URL }}
        run: |
          npx --yes ${cliPackage} notify \\
            --status "\${{ ${statusExpr} }}" \\
            --env "store:\${{ inputs.store }}" \\
            --platform "\${{ inputs.store }}" \\
            --version "\${{ inputs.build_id }}" \\
            --build-number "release" \\
            --notes "\${{ inputs.notes || 'Promoted build to store' }}" \\
            --pipeline-url "\${{ github.server_url }}/\${{ github.repository }}/actions/runs/\${{ github.run_id }}"
`;
}

export function renderGitHubReviewTrackerWorkflow(config: MobshipConfig): string {
  const cliPackage = config.ci.cli_package ?? 'mobship';
  return `# Generated by mobship — Automated Store Review Status Tracker
name: Mobship Review Tracker

on:
  schedule:
    - cron: '*/20 * * * *'
  workflow_dispatch:

jobs:
  track-review:
    name: Poll App Store & Google Play Review Status
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '22'

      - name: Restore previous review state cache
        uses: actions/cache@v4
        with:
          path: .mobship/review-state.json
          key: mobship-review-state-\${{ github.run_id }}
          restore-keys: |
            mobship-review-state-

      - name: Check Store Review Status & Notify on Changes
        env:
          APP_STORE_CONNECT_API_KEY_ID: \${{ secrets.APP_STORE_CONNECT_API_KEY_ID }}
          APP_STORE_CONNECT_ISSUER_ID: \${{ secrets.APP_STORE_CONNECT_ISSUER_ID }}
          APP_STORE_CONNECT_API_KEY_P8: \${{ secrets.APP_STORE_CONNECT_API_KEY_P8 }}
          GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: \${{ secrets.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON }}
          TELEGRAM_BOT_TOKEN: \${{ secrets.TELEGRAM_BOT_TOKEN }}
          TELEGRAM_CHAT_ID: \${{ secrets.TELEGRAM_CHAT_ID }}
          DISCORD_WEBHOOK_URL: \${{ secrets.DISCORD_WEBHOOK_URL }}
        run: |
          npx --yes ${cliPackage} track-review --state-file .mobship/review-state.json --notify
`;
}
