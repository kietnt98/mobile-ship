# mobship (`mobile-ship`)

> Công cụ CLI tự động hóa CI/CD cho **Mobile Developer** (**Flutter**, **Android Native**, **iOS Native**) trên **GitHub Actions** và **GitLab CI/CD** — tích hợp **Fastlane**, **Firebase App Distribution**, và thông báo Release Notes tự động qua **Telegram Bot** / **Discord Webhook**.

---

## Mục lục

- [Tính năng chính](#tính-năng-chính)
- [Kiến trúc hoạt động](#kiến-trúc-hoạt-động)
- [Yêu cầu hệ thống](#yêu-cầu-hệ-thống)
- [Cài đặt](#cài-đặt)
- [Hướng dẫn sử dụng từng bước](#hướng-dẫn-sử-dụng-từng-bước)
- [Cấu hình `.mobship.yml`](#cấu-hình-mobshipyml)
- [Dynamic Versioning (Đánh version động)](#dynamic-versioning-đánh-version-động)
- [Dynamic Environments (Môi trường tùy biến)](#dynamic-environments-môi-trường-tùy-biến)
- [Quản lý Secrets & Bảo mật](#quản-lý-secrets--bảo-mật)
- [Danh sách lệnh CLI](#danh-sách-lệnh-cli)
- [Dự án mẫu (`examples/sample-flutter-app`)](#dự-án-mẫu-examplessample-flutter-app)
- [Phát triển & Kiểm thử](#phát-triển--kiểm-thử)
- [Roadmap](#roadmap)

---

## Tính năng chính

- **Cài đặt tự động vào repo mobile trong 1 lệnh (`mobship init`)**:
  - Tự động nhận diện loại dự án (**Flutter**, **Android Native**, **iOS Native**) và nền tảng Git (**GitHub Actions**, **GitLab CI/CD**, hỗ trợ cả self-hosted).
  - Sinh sẵn `.mobship.yml`, file pipeline CI, `fastlane/Fastfile`, `Gemfile`, `fastlane/Pluginfile`, và `.mobship/secrets-checklist.md`.
- **Gõ 1 lệnh để Build -> Firebase App Distribution -> Telegram / Discord (`mobship build`)**:
  - Trigger trực tiếp GitHub Actions (`workflow_dispatch`) hoặc GitLab CI Pipeline qua API.
  - Tự động sinh **Release Notes** từ git commits kể từ tag gần nhất (phân nhóm chuẩn Conventional Commits: `feat`, `fix`, `perf`, `refactor`, `chore`).
  - Dùng **Fastlane** bên trong CI để build, ký app (Android/iOS) và đẩy lên **Firebase App Distribution** theo đúng tester group.
  - Gửi thông báo đẹp mắt (kèm Release Notes và link CI) tới **Telegram Bot** (HTML) và/hoặc **Discord Webhook** (Rich Embeds).
- **Dynamic Environments (Không giới hạn số lượng & tên)**:
  - Khai báo tự do bất kỳ môi trường nào (`dev`, `qa`, `uat`, `sandbox`, `client-a`, `prod`, ...).
  - Thêm/xóa nhanh qua `mobship env add` / `mobship env remove`, CI tự resolve cấu hình tại runtime.
- **Dynamic Versioning (Tùy biến theo từng project)**:
  - Hỗ trợ nhiều chiến lược đánh `versionName` & `buildNumber`: đọc từ file project (`pubspec.yaml`, `build.gradle(.kts)`, `project.pbxproj`), Git tag, CI run number, timestamp, git commit count, hoặc chạy `custom_command` riêng của project.
  - Hỗ trợ override nhanh qua `--version`, `--build-number`, `--bump patch|minor|major` và `version_suffix` theo từng môi trường.
- **Quản lý Secrets an toàn (`mobship secrets setup`)**:
  - Tuyệt đối không commit token/key vào Git.
  - Hỗ trợ nhập trực tiếp token hoặc đường dẫn file `.json`, `.jks`, `.p8` ngay trên terminal -> tự mã hóa (libsodium sealed-box cho GitHub) và đẩy thẳng lên GitHub Actions Secrets / GitLab CI Variables.

---

## Kiến trúc hoạt động

`mobship` sử dụng mô hình **Thin CI Templates + Smart CLI**: repo mobile chỉ chứa file YAML và `Fastfile` tối giản; toàn bộ logic resolve version, tạo changelog, gửi Telegram/Discord nằm trong CLI và được CI gọi lại qua `npx mobship <helper>`.

```mermaid
flowchart LR
    Dev["Mobile Dev\n(mobship build)"] -->|"Trigger API"| CI["GitHub Actions /\nGitLab CI"]
    CI --> Resolve["1. mobship resolve-build\n(Dynamic Env + Version + Changelog)"]
    Resolve --> Fastlane["2. Fastlane Build & Sign\n(Flutter / Android / iOS)"]
    Fastlane --> Firebase["3. Firebase App Distribution\n(Tester Groups + Release Notes)"]
    Firebase --> Notify["4. mobship notify\n(Telegram Bot / Discord)"]
```

---

## Yêu cầu hệ thống

- **Node.js** `>= 20.0.0`
- **Git**
- Trong môi trường CI:
  - GitHub Actions hoặc GitLab CI/CD (có runner macOS nếu build iOS)
  - Fastlane được cài tự động trong pipeline qua `Gemfile`

---

## Cài đặt

Cài toàn cục qua **npm** (hoặc chạy trực tiếp bằng `npx mobship`):

```bash
npm install -g mobship
```

Kiểm tra cài đặt thành công:

```bash
mobship --cli-version
mobship --help
```

*(Hoặc nếu muốn build từ source code: `git clone git@github.com:kietnt98/mobile-ship.git && cd mobile-ship && npm install && npm run build && npm link`)*

---

## Hướng dẫn sử dụng từng bước

### Bước 1: Khởi tạo trong repo Mobile của bạn (chỉ làm 1 lần / repo)

```bash
cd /path/to/your-mobile-repo
mobship init
```

Hoặc khởi tạo nhanh với cấu hình tự nhận diện mặc định:

```bash
mobship init --yes
```

Sau khi chạy xong, **commit và push** các file sinh ra lên Git:
- `.mobship.yml`
- `.github/workflows/mobship-build.yml` *(GitHub)* hoặc `.mobship/gitlab-ci.yml` + `.gitlab-ci.yml` *(GitLab)*
- `Gemfile`, `fastlane/Pluginfile`, `fastlane/Fastfile`
- `.mobship/secrets-checklist.md`

### Bước 2: Đăng nhập Git & Upload Secrets (Firebase, Telegram/Discord, Signing)

```bash
# 1. Lưu GitHub/GitLab Personal Access Token cục bộ (~/.mobship/credentials.json)
#    (Bỏ qua nếu máy đã login `gh` CLI hoặc đã set env GITHUB_TOKEN / GITLAB_TOKEN)
mobship auth login

# 2. Nhập tương tác và đẩy secrets thẳng lên GitHub Actions Secrets / GitLab CI Variables
mobship secrets setup

# 3. Kiểm tra lại toàn bộ cấu hình & gửi tin nhắn test
mobship doctor --test-notify
```

### Bước 3: Gõ 1 lệnh để Build & Gửi Release Notes

```bash
# Chế độ tương tác (chọn environment & platform từ .mobship.yml)
mobship build

# Gõ 1 lệnh nhanh cho môi trường bất kỳ
mobship build --env uat --platform all

# Chỉ build Android trên branch cụ thể
mobship build --env qa --platform android --branch develop

# Tự động bump semver (patch | minor | major)
mobship build --env prod --bump patch

# Ép version & build number cụ thể
mobship build --env staging --version 2.1.0 --build-number 150

# Truyền Release Notes thủ công (mặc định tự gom từ git commits)
mobship build --env dev --notes "Fix lỗi đăng nhập & tối ưu màn hình giỏ hàng"

# Xem trước bản tóm tắt mà chưa trigger CI thật
mobship build --env uat --dry-run
```

---

## Cấu hình `.mobship.yml`

Ví dụ đầy đủ một file `.mobship.yml`:

```yaml
project:
  name: shop_demo
  type: flutter # flutter | android | ios
  platforms:
    - android
    - ios

ci:
  provider: github # github | gitlab
  repository: org/shop-demo
  # host: https://gitlab.company.com  # Tùy chọn nếu dùng self-hosted
  default_branch: main

versioning:
  version_strategy: project_file      # project_file | git_tag | custom_command | manual
  build_number_strategy: ci_run       # project_file | ci_run | timestamp | git_commit_count | custom_command | manual
  build_number_offset: 0
  tag_prefix: v
  # command: "node scripts/get-version.js"  # Dùng khi strategy là custom_command
  default_version: 1.0.0

environments:
  dev:
    android_flavor: dev
    ios_scheme: dev
    ios_export_method: ad-hoc
    version_suffix: -dev
    dart_define_file: .env.dev
    firebase_android_app_id_env: FIREBASE_ANDROID_APP_ID_DEV
    firebase_ios_app_id_env: FIREBASE_IOS_APP_ID_DEV
    firebase_groups:
      - internal-devs
    promotable_to_store: false

  uat:
    android_flavor: uat
    ios_scheme: uat
    ios_export_method: ad-hoc
    version_suffix: -uat
    firebase_android_app_id_env: FIREBASE_ANDROID_APP_ID_UAT
    firebase_ios_app_id_env: FIREBASE_IOS_APP_ID_UAT
    firebase_groups:
      - qa-team
      - client-uat
    promotable_to_store: false

  prod:
    android_flavor: prod
    ios_scheme: prod
    ios_export_method: ad-hoc
    firebase_android_app_id_env: FIREBASE_ANDROID_APP_ID_PROD
    firebase_ios_app_id_env: FIREBASE_IOS_APP_ID_PROD
    firebase_groups:
      - stakeholders
    promotable_to_store: true

notifications:
  telegram:
    enabled: true
    parse_mode: HTML
  discord:
    enabled: true
    username: Mobship Bot
```

---

## Dynamic Versioning (Đánh version động)

Mỗi dự án mobile có thể chọn cách đánh `versionName` và `buildNumber` độc lập nhau:

| Chiến lược | Áp dụng cho | Cách hoạt động |
| :--- | :--- | :--- |
| `project_file` | `versionName` / `buildNumber` | Đọc trực tiếp từ `pubspec.yaml` (Flutter), `build.gradle(.kts)` (Android), hoặc `project.pbxproj` (iOS) |
| `git_tag` | `versionName` | Đọc từ Git tag gần nhất theo `tag_prefix` (mặc định `v`) |
| `ci_run` | `buildNumber` | Lấy từ `GITHUB_RUN_NUMBER` hoặc `CI_PIPELINE_IID` (+ `build_number_offset`) |
| `timestamp` | `buildNumber` | Tự sinh số theo định dạng `YYMMDDHHmm` (an toàn trong giới hạn int32 của Android `versionCode`) |
| `git_commit_count` | `buildNumber` | Đếm tổng số commit của nhánh hiện tại (+ `build_number_offset`) |
| `custom_command` | Cả hai | Chạy script riêng của project (nhận env `MOBSHIP_ENV`), đọc output dạng `1.2.3+45` hoặc JSON `{"versionName":"1.2.3","buildNumber":45}` |
| `manual` | Cả hai | Dùng `default_version` hoặc truyền trực tiếp qua `--version` / `--build-number` |

#### Dynamic Version Rules (`auto_bump`, `format`, `auto_tag`)
Bạn chỉ cần khai báo rule trong `.mobship.yml` — mỗi lần build tool sẽ tự nâng và định dạng version theo rule (có thể override riêng theo từng môi trường):

```yaml
versioning:
  version_strategy: git_tag          # Đọc mốc version từ git tag gần nhất
  auto_bump: conventional            # none | patch | minor | major | conventional (tự nâng theo git commit)
  format: "{major}.{minor}.{patch}"  # Biến hỗ trợ: {major}, {minor}, {patch}, {YYYY}, {YY}, {MM}, {DD}, {run}, {build}, {env}, {branch}, {sha}
  build_number_strategy: ci_run
  auto_tag: true                     # Tự động tạo & push git tag sau khi build thành công
  tag_format: "{env}/v{version}+{build}"

environments:
  dev:
    version_format: "{YYYY}.{MM}.{DD}.{run}-{env}" # Override format CalVer riêng cho dev
    auto_bump: none
  prod:
    auto_bump: conventional                        # Tự nâng SemVer theo Conventional Commits
```

---

## Dynamic Environments (Môi trường tùy biến)

Không giới hạn số lượng hay tên cố định — bạn có thể quản lý môi trường bất kỳ lúc nào:

```bash
# Xem tất cả môi trường hiện có
mobship env list

# Thêm môi trường mới (tự cập nhật .mobship.yml, CI workflow & secrets checklist)
mobship env add client-a --flavor clientA --scheme Runner-ClientA --suffix -clientA --groups client-a-qa

# Xóa môi trường
mobship env remove client-a
```

---

## Quản lý Secrets & Bảo mật

Mọi token, keystore, service account được lưu trên **GitHub Actions Secrets** hoặc **GitLab CI/CD Variables** (không lưu trong repo Git).

| Secret / Variable | Bắt buộc | Mô tả |
| :--- | :--- | :--- |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Có *(hoặc `FIREBASE_TOKEN`)* | Nội dung file Service Account JSON từ Firebase Console |
| `FIREBASE_ANDROID_APP_ID_<ENV>` | Có *(nếu build Android)* | Firebase Android App ID cho từng môi trường (vd: `FIREBASE_ANDROID_APP_ID_UAT`) |
| `FIREBASE_IOS_APP_ID_<ENV>` | Có *(nếu build iOS)* | Firebase iOS App ID cho từng môi trường (vd: `FIREBASE_IOS_APP_ID_UAT`) |
| `TELEGRAM_BOT_TOKEN` | Khi bật Telegram | Token từ `@BotFather` |
| `TELEGRAM_CHAT_ID` | Khi bật Telegram | Chat ID của nhóm / kênh / cá nhân nhận thông báo |
| `DISCORD_WEBHOOK_URL` | Khi bật Discord | Webhook URL của kênh Discord |
| `ANDROID_KEYSTORE_BASE64` | Tùy chọn | File `.jks`/`.keystore` mã hóa base64 (CLI tự encode khi dùng `mobship secrets setup`) |
| `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Tùy chọn | Thông tin ký bản Android release |
| `APP_STORE_CONNECT_API_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_API_KEY_P8` | Tùy chọn | App Store Connect API Key (file `.p8` tự encode base64 qua CLI) |
| `MATCH_GIT_URL`, `MATCH_PASSWORD` | Tùy chọn | Dùng nếu dự án iOS quản lý cert qua Fastlane Match |

---

## Danh sách lệnh CLI

| Lệnh | Mô tả |
| :--- | :--- |
| `mobship init [--yes]` | Cài đặt `.mobship.yml`, CI pipeline và Fastlane vào repo mobile |
| `mobship env list \| add \| remove` | Quản lý danh sách môi trường động |
| `mobship auth login \| status` | Lưu và kiểm tra token GitHub / GitLab trên máy local |
| `mobship secrets list \| setup` | Kiểm tra và đẩy secrets trực tiếp lên GitHub Actions / GitLab CI |
| `mobship build [options]` | Trigger CI pipeline build -> Firebase App Distribution -> Telegram/Discord |
| `mobship doctor [--test-notify]` | Kiểm tra config, CI files, auth, secrets, Firebase pre-flight (`--firebase-sa`, `--firebase-app-id`) và gửi tin nhắn test |
| `mobship auth login [--host <url>]` | Lưu token GitHub / GitLab SaaS / GitLab Enterprise theo từng host riêng biệt |
| `mobship resolve-build [options]` | *(CI Helper)* Resolve cấu hình môi trường, version động và git changelog |
| `mobship notify [options]` | *(CI Helper)* Gửi thông báo kết quả build & Release Notes tới Telegram / Discord |

---

## Dự án mẫu (`examples/sample-flutter-app`)

Repo có sẵn một dự án Flutter mẫu tại [`examples/sample-flutter-app`](examples/sample-flutter-app) đã chạy `mobship init` và thêm môi trường `uat` để bạn thử nghiệm ngay:

```bash
cd examples/sample-flutter-app
node ../../dist/cli/index.js env list
node ../../dist/cli/index.js resolve-build --env uat --json
node ../../dist/cli/index.js build --env uat --platform all --bump patch --dry-run
node ../../dist/cli/index.js doctor
```

---

## Phát triển & Kiểm thử

```bash
# Kiểm tra TypeScript types
npm run typecheck

# Chạy toàn bộ unit & integration tests (Vitest)
npm test

# Build TypeScript -> dist/
npm run build
```

---

## Roadmap

Xem chi tiết trạng thái hiện tại và kế hoạch **Phase 4** (Build Registry, chọn bản build cũ promote lên Google Play / App Store qua `mobship release`, và tự động theo dõi trạng thái review gửi qua Telegram/Discord qua `mobship track-review`) tại **[ROADMAP.md](ROADMAP.md)**.
