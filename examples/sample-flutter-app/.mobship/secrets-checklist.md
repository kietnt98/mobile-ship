# Mobship CI/CD Secrets Checklist

Configure the following secrets in **GitHub Actions Secrets (Settings -> Secrets and variables -> Actions)** for repository `demo-org/shop-demo`.

> **Quick Setup (Recommended):** Instead of adding them manually on the web UI, run:
> ```bash
> npx mobship secrets setup
> ```
> This command will prompt for each value/file and upload them directly to GitHub via API.

| Secret / Variable Name | Status | Description |
| :--- | :--- | :--- |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Required | Firebase Service Account JSON content (recommended) — or use FIREBASE_TOKEN |
| `FIREBASE_ANDROID_APP_ID_DEV` | Required | Firebase Android App ID for environment "dev" |
| `FIREBASE_IOS_APP_ID_DEV` | Required | Firebase iOS App ID for environment "dev" |
| `FIREBASE_ANDROID_APP_ID_STAGING` | Required | Firebase Android App ID for environment "staging" |
| `FIREBASE_IOS_APP_ID_STAGING` | Required | Firebase iOS App ID for environment "staging" |
| `FIREBASE_ANDROID_APP_ID_PROD` | Required | Firebase Android App ID for environment "prod" |
| `FIREBASE_IOS_APP_ID_PROD` | Required | Firebase iOS App ID for environment "prod" |
| `FIREBASE_ANDROID_APP_ID_UAT` | Required | Firebase Android App ID for environment "uat" |
| `FIREBASE_IOS_APP_ID_UAT` | Required | Firebase iOS App ID for environment "uat" |
| `TELEGRAM_BOT_TOKEN` | Required | Telegram Bot token from @BotFather |
| `TELEGRAM_CHAT_ID` | Required | Telegram group/channel/user chat ID |
| `ANDROID_KEYSTORE_BASE64` | Optional | Android release keystore (.jks/.keystore) encoded as base64 |
| `ANDROID_KEYSTORE_PASSWORD` | Optional | Android keystore password |
| `ANDROID_KEY_ALIAS` | Optional | Android signing key alias |
| `ANDROID_KEY_PASSWORD` | Optional | Android signing key password |
| `APP_STORE_CONNECT_API_KEY_ID` | Optional | App Store Connect API Key ID |
| `APP_STORE_CONNECT_ISSUER_ID` | Optional | App Store Connect Issuer ID |
| `APP_STORE_CONNECT_API_KEY_P8` | Optional | App Store Connect .p8 key file encoded as base64 |
| `MATCH_GIT_URL` | Optional | Fastlane Match certificates git repo URL (optional) |
| `MATCH_PASSWORD` | Optional | Fastlane Match encryption password (optional) |
