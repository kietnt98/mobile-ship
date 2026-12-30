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
- [Đẩy bản build cũ lên Store (`mobship release`)](#đẩy-bản-build-cũ-lên-store-mobship-release)
- [Theo dõi trạng thái Review tự động (`mobship track-review`)](#theo-dõi-trạng-thái-review-tự-động-mobship-track-review)
- [ChatOps: Gõ lệnh build trực tiếp trên Telegram / Discord](#chatops-gõ-lệnh-build-trực-tiếp-trên-telegram--discord)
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
- **Promote bản build cũ lên Google Play / Apple App Store (`mobship release`)**:
  - Đọc danh sách các bản build trước đó từ **Build Registry** (GitHub Releases / GitLab Package Registry) -> chọn bằng phím mũi tên để đẩy thẳng lên Store mà **không cần build lại từ đầu**.
  - Hỗ trợ Google Play tracks (`internal`, `alpha`, `beta`, `production` + staged rollout) và Apple TestFlight / App Store Review.
- **Theo dõi trạng thái Review tự động (`mobship track-review` & `mobship status`)**:
  - Cron pipeline chạy định kỳ (mỗi 20 phút) gọi trực tiếp **App Store Connect API** & **Google Play Android Publisher API**.
  - Tự động lưu state chống spam và gửi thông báo ngay khi trạng thái review thay đổi (**🟢 Approved / Live**, **🟡 In Review**, **🔴 Rejected / Halted**) qua Telegram / Discord.
- **ChatOps Bot (`mobship bot`)**:
  - Cho phép Dev/QA/PM gõ `/build dev android` (Telegram) hoặc `!build dev android` (Discord) ngay trong nhóm chat, hỗ trợ whitelist bảo mật, Multi-Project Bot, và sinh sẵn gói deploy 24/7 (Cloudflare Workers miễn phí & Docker).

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

### Cách 1: Cài qua npm (Khuyên dùng)

**Cài toàn cục (global):**
```bash
npm install -g mobship
```

**Hoặc chạy trực tiếp không cần cài (`npx`):**
```bash
npx mobship init
npx mobship build --env dev --platform android
```

### Cách 2: Cài trực tiếp từ GitHub

```bash
npm install -g git+https://github.com/kietnt98/mobile-ship.git
```

### Cách 3: Cài thủ công (Manual) từ Source Code

Phù hợp khi bạn muốn tự build local, tùy biến source code hoặc dùng trong mạng nội bộ không truy cập npmjs.org:

```bash
# 1. Clone source code
git clone git@github.com:kietnt98/mobile-ship.git
cd mobile-ship

# 2. Cài dependencies & build TypeScript -> dist/
npm install
npm run build

# 3. Link lệnh `mobship` toàn cục trên máy
npm link
```

*(Nếu không muốn chạy `npm link`, bạn có thể gọi trực tiếp bằng Node ở bất kỳ repo mobile nào: `node /duong-dan/toi/mobile-ship/dist/cli/index.js init`).*

**Kiểm tra cài đặt thành công:**
```bash
mobship --cli-version
mobship --help
```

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

### Bước 2: Cấu hình Secrets (Firebase, Telegram/Discord, Signing)

Bạn có thể chọn **Cách tự động qua CLI** (khuyên dùng) hoặc **Cách thủ công trên Web UI**:

#### Cách 2A: Tự động bằng CLI (Khuyên dùng)

```bash
# 1. Lưu GitHub / GitLab (hoặc GitLab Enterprise) Personal Access Token cục bộ (~/.mobship/credentials.json)
#    (Bỏ qua nếu máy đã login `gh` CLI hoặc đã set env GITHUB_TOKEN / GITLAB_TOKEN)
mobship auth login
# Ví dụ cho GitLab Enterprise:
# mobship auth login --provider gitlab --host https://git.company.com

# 2. Nhập tương tác và đẩy secrets thẳng lên GitHub Actions Secrets / GitLab CI Variables
mobship secrets setup

# (Hoặc cập nhật nhanh 1 secret bất kỳ trong 1 dòng lệnh)
mobship secrets set FIREBASE_SERVICE_ACCOUNT_JSON ./firebase-service-account.json
mobship secrets set FIREBASE_ANDROID_APP_ID_DEV "1:123456789:android:abcdef"

# 3. Kiểm tra lại toàn bộ cấu hình, quyền Firebase & gửi tin nhắn test
mobship doctor \
  --firebase-sa ./firebase-service-account.json \
  --firebase-app-id "1:123456789:android:abcdef" \
  --test-notify
```

#### Cách 2B: Cấu hình thủ công (Manual) trên Web UI

Nếu bạn không muốn cấp quyền ghi secrets cho CLI, hãy mở file `.mobship/secrets-checklist.md` vừa được sinh ra trong repo và tự thêm từng biến tại:
- **GitHub**: *Repository -> Settings -> Secrets and variables -> Actions -> New repository secret*
- **GitLab / GitLab Enterprise**: *Project -> Settings -> CI/CD -> Variables -> Add variable*

Các lệnh chuẩn bị file thủ công (nếu cần encode base64):
```bash
# Encode Android Keystore (.jks) sang base64 (macOS / Linux)
base64 -i release.keystore | tr -d '\n' | pbcopy

# Encode App Store Connect API Key (.p8) sang base64
base64 -i AuthKey_XXXXXX.p8 | tr -d '\n' | pbcopy
```

> **Checklist bắt buộc trên Firebase Console (tránh lỗi lúc upload):**
> 1. Dùng đúng **Service Account JSON** (*Project Settings -> Service accounts -> Generate new private key*) — **KHÔNG** dùng `google-services.json`.
> 2. Vào **Google Cloud Console -> IAM** của đúng `project_id`, cấp quyền **`Firebase App Distribution Admin`** cho email Service Account đó.
> 3. Vào **Firebase Console -> App Distribution -> Testers & Groups**, tạo đúng tên group trùng với `firebase_groups` trong `.mobship.yml` và đảm bảo **Package name (`applicationId`)** của app khớp với Firebase App ID.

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
  # host: https://git.company.com     # Dùng cho GitLab Enterprise / Self-Hosted
  default_branch: main
  cli_package: mobship                # Mặc định chạy từ npm (`mobship`), hoặc trỏ repo git nội bộ
  # Cấu hình mở rộng cho GitLab Enterprise (tùy chọn):
  # gitlab:
  #   runner_tags:
  #     resolve: [docker-internal]
  #     android: [android-runner]
  #     ios: [macos-runner]
  #     notify: [docker-internal]
  #   ca_cert_path: /etc/ssl/certs/corp-ca.crt
  #   npm_registry: https://npm.company.internal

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
| `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` | Khi submit / track Google Play | Service Account JSON có quyền Release Manager trên Google Play Console |
| `APP_STORE_CONNECT_API_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_API_KEY_P8` | Tùy chọn | App Store Connect API Key (file `.p8` tự encode base64 qua CLI) |
| `MATCH_GIT_URL`, `MATCH_PASSWORD` | Tùy chọn | Dùng nếu dự án iOS quản lý cert qua Fastlane Match |

---

## Đẩy bản build cũ lên Store (`mobship release`)

Thay vì phải build lại từ đầu mỗi khi submit app, `mobship` theo nguyên tắc **"Build Once, Promote Everywhere"**:

### 1. Khai báo thông tin Store trong `.mobship.yml`
```yaml
stores:
  android:
    package_name: com.example.myapp
    default_track: internal # internal | alpha | beta | production
  ios:
    bundle_id: com.example.myapp
    app_id: "1234567890"    # Apple ID của app trong App Store Connect
```

### 2. Chọn bản build cũ & submit lên Store
```bash
# Chế độ tương tác: hiện danh sách bản build từ Build Registry để dùng phím mũi tên chọn
mobship release

# Hoặc truyền tham số trực tiếp
mobship release --build-id prod/1.2.0+45 --store google-play --track production --rollout 0.1
mobship release --build-id prod/1.2.0+45 --store app-store --ios-destination appstore
mobship release --build-id prod/1.2.0+45 --store both --dry-run
```

**Luồng tự động trên CI (`mobship-release.yml`):**
1. Tải đúng file `.aab` / `.apk` / `.ipa` đã ký từ Build Registry (GitHub Releases `mobship-build/<build_id>` hoặc GitLab Generic Package Registry).
2. Chạy Fastlane `android release` (`upload_to_play_store`) và/hoặc `ios release` (`upload_to_testflight` / `upload_to_app_store` với `submit_for_review: true`).
3. Gửi thông báo *"Đã submit lên Store"* qua Telegram / Discord.

---

## Theo dõi trạng thái Review tự động (`mobship track-review`)

Sau khi submit app lên Store, bạn không cần F5 App Store Connect hay Google Play Console liên tục:

- **GitHub Actions**: workflow `.github/workflows/mobship-review-tracker.yml` tự động chạy định kỳ **mỗi 20 phút** (lưu state qua `actions/cache@v4`, không làm rác lịch sử Git).
- **GitLab CI**: tạo 1 **Scheduled Pipeline** (vd mỗi 20 phút) -> job `mobship:track-review` tự động chạy.
- **Chạy thủ công bất kỳ lúc nào**:
  ```bash
  # Kiểm tra trạng thái review hiện tại và gửi Telegram/Discord nếu có thay đổi
  mobship track-review --notify

  # Xem tổng quan CI pipelines gần đây, Build Registry & trạng thái review mới nhất
  mobship status
  ```

### Các trạng thái được theo dõi & thông báo (chống spam — chỉ báo khi đổi trạng thái)
- **Apple App Store Connect API (ES256 JWT)**:
  - `WAITING_FOR_REVIEW` (⏳) -> `IN_REVIEW` (🟡) -> `PENDING_DEVELOPER_RELEASE` / `READY_FOR_SALE` (🟢 Đã duyệt / Lên Store) hoặc `REJECTED` / `METADATA_REJECTED` (🔴 Bị từ chối).
- **Google Play Android Publisher API v3 (RS256 OAuth2)**:
  - Theo dõi trạng thái release từng track: `draft`, `inProgress` (🟡 đang rollout), `completed` (🚀 đã live), `halted` (🛑 bị dừng) kèm link mở nhanh Google Play Console.

---

## Danh sách lệnh CLI

| Lệnh | Mô tả |
| :--- | :--- |
| `mobship init [--yes]` | Cài đặt `.mobship.yml`, CI pipeline và Fastlane vào repo mobile |
| `mobship env list \| add \| remove` | Quản lý danh sách môi trường động |
| `mobship auth login \| status` | Lưu và kiểm tra token GitHub / GitLab trên máy local |
| `mobship secrets list \| setup` | Kiểm tra và đẩy secrets trực tiếp lên GitHub Actions / GitLab CI |
| `mobship build [options]` | Trigger CI pipeline build -> Firebase App Distribution -> Telegram/Discord |
| `mobship release [options]` | Chọn bản build cũ từ Build Registry để đẩy lên Google Play / Apple App Store |
| `mobship track-review [--notify]` | Kiểm tra trạng thái review trên App Store Connect & Google Play, báo Telegram/Discord khi đổi trạng thái |
| `mobship status` | Xem các CI pipeline gần đây, danh sách build trong Registry và trạng thái review mới nhất |
| `mobship bot init [--target cloudflare\|docker\|both]` | Sinh sẵn bộ deploy bot 24/7 (Cloudflare Workers miễn phí &/hoặc Docker) |
| `mobship bot start [--config mobship-bot.yml]` | Chạy ChatOps Bot lắng nghe lệnh `/build` (Telegram) & `!build` (Discord) qua Polling/Gateway |
| `mobship bot webhook [--port 3000] [--config mobship-bot.yml]` | Chạy HTTP Webhook Server cho Telegram / Discord ChatOps (VPS / Docker / Reverse Proxy) |
| `mobship doctor [--test-notify]` | Kiểm tra config, CI files, auth, secrets, Firebase pre-flight (`--firebase-sa`, `--firebase-app-id`) và gửi tin nhắn test |
| `mobship auth login [--host <url>]` | Lưu token GitHub / GitLab SaaS / GitLab Enterprise theo từng host riêng biệt |
| `mobship resolve-build [options]` | *(CI Helper)* Resolve cấu hình môi trường, version động và git changelog |
| `mobship notify [options]` | *(CI Helper)* Gửi thông báo kết quả build & Release Notes tới Telegram / Discord |

---

## ChatOps: Gõ lệnh build trực tiếp trên Telegram / Discord

Bạn có thể cho QA / PM / Dev gõ tin nhắn trực tiếp vào nhóm **Telegram** hoặc **Discord** để kích hoạt build mà không cần mở terminal:

- **Telegram**: `/build dev android`, `/build uat all develop --bump patch`, `/envs`, `/status`, `/help`
- **Discord**: `!build dev android`, `!build uat all --version 2.0.0`, `!envs`, `!status`, `!help`

### 1. Cấu hình whitelist bảo mật trong `.mobship.yml` (khuyên dùng)
```yaml
bot:
  prefix: "!"               # Prefix lệnh cho Discord
  allowed_user_ids:         # Chỉ những user ID này mới được quyền trigger build
    - "123456789"
  allowed_chat_ids:         # Chỉ nhận lệnh từ các nhóm / channel này
    - "-1009876543210"
```

### 2. Chạy Bot (2 chế độ)

**Chế độ 1 — Long Polling / Gateway (chạy ngay trên máy, VPS hoặc Docker, không cần domain HTTPS):**
```bash
TELEGRAM_BOT_TOKEN="xxx" DISCORD_BOT_TOKEN="yyy" mobship bot start
```
*(Nếu dùng Discord Bot, nhớ bật **Message Content Intent** trong Discord Developer Portal -> Bot -> Privileged Gateway Intents).*

**Chế độ 2 — HTTP Webhook Server (dùng với reverse proxy HTTPS / Cloudflare Tunnel):**
```bash
TELEGRAM_BOT_TOKEN="xxx" TELEGRAM_WEBHOOK_SECRET="my-secret" mobship bot webhook --port 3000
```
- `GET /health` — kiểm tra trạng thái server
- `POST /webhook/telegram` — đăng ký với Telegram `setWebhook`
- `POST /webhook/discord` — endpoint nhận lệnh Discord (hỗ trợ header `X-Mobship-Secret`)

### 3. Deploy chạy 24/7 (Tắt máy vẫn gõ `/build` được)

Chạy lệnh sau để sinh sẵn bộ deploy cho project của bạn:
```bash
mobship bot init
# hoặc chọn thẳng:
mobship bot init --target cloudflare   # Miễn phí 100% trên Cloudflare Workers (không cần VPS)
mobship bot init --target docker       # Dockerfile + docker-compose.yml cho VPS / GitLab Enterprise
```

### 4. Multi-Project Bot (1 bot điều khiển nhiều repo mobile cho cả team/công ty)

Tạo 1 file `mobship-bot.yml`:
```yaml
prefix: "!"
allowed_user_ids: ["123456789"]
projects:
  shop-app:
    provider: github
    repository: org/shop-app
    platforms: [android, ios]
    environments: [dev, uat, prod]
  driver-app:
    provider: gitlab
    host: https://git.company.com
    repository: mobile/driver-app
    platforms: [android]
    environments: [dev, prod]
```
Chạy bot ở chế độ multi-project:
```bash
mobship bot start --config mobship-bot.yml
```
Sau đó gõ trong Telegram / Discord: `/projects`, `/build shop-app dev android`, `/build driver-app prod --bump patch`, `/status shop-app`.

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
