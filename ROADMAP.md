# Roadmap & Trạng thái Dự án `mobship`

Tài liệu này lưu lại toàn bộ hiện trạng đã hoàn thành và kế hoạch chi tiết các phần chưa làm để dễ dàng tiếp tục ở các phiên làm việc sau.

---

## 1. Thông tin Dự án

- **Tên CLI**: `mobship` (`mobile-automation`)
- **Tech stack**: Node.js (>=20) + TypeScript (ESM), Commander, `@clack/prompts`, Zod, Vitest, Fastlane (trong CI).
- **Mục tiêu**: Công cụ cài vào repo mobile (**Flutter**, **Android Native**, **iOS Native**) để tự động hóa toàn bộ quy trình build, phân phối Firebase App Distribution, đẩy lên Store, và nhận thông báo Telegram/Discord.
- **Trạng thái kiểm thử gần nhất**:
  - `npm run typecheck`: Pass (0 lỗi)
  - `npm test`: **4 test files, 19/19 tests pass**
  - `npm run build`: Pass
  - Đã tạo và test thực tế trên repo Flutter mẫu: `examples/sample-flutter-app/`

---

## 2. Các phần ĐÃ hoàn thành (Phase 1, 2, 3 & 5 cơ bản)

- [x] **Core Config & Schema (`src/core/config/`)**
  - File cấu hình `.mobship.yml` validate bằng Zod.
  - Hỗ trợ **Dynamic Environments** (số lượng & tên môi trường tự do, không cố định 3 tên).
- [x] **Auto-Detectors (`src/core/detectors/`)**
  - Tự nhận diện **Flutter**, **Android Native**, **iOS Native**.
  - Tự nhận diện Git remote (**GitHub**, **GitLab**, kể cả self-hosted & nested groups).
- [x] **Dynamic Versioning (`src/core/versioning/resolver.ts`)**
  - Chiến lược `version_strategy`: `project_file`, `git_tag`, `custom_command`, `manual`.
  - Chiến lược `build_number_strategy`: `ci_run`, `project_file`, `timestamp`, `git_commit_count`, `custom_command`, `manual` (+ `build_number_offset`).
  - Hỗ trợ `--version`, `--build-number`, `--bump patch|minor|major`, và `version_suffix` theo từng env.
- [x] **Changelog / Release Notes (`src/core/changelog/generator.ts`)**
  - Tự động đọc `git log` và nhóm theo Conventional Commits (`feat`, `fix`, `perf`, `refactor`, `chore`).
- [x] **CI Providers (`src/providers/ci/`)**
  - `GitHubProvider`: `workflow_dispatch`, mã hóa & upload repo secrets (libsodium sealed-box), liệt kê secrets & workflow runs.
  - `GitLabProvider`: Pipeline Trigger API, upsert CI/CD variables, liệt kê variables & pipelines.
- [x] **Notifiers (`src/providers/notify/`)**
  - `TelegramNotifier` (HTML format) & `DiscordNotifier` (Rich Embeds) + `dispatchNotifications`.
- [x] **CI & Fastlane Templates (`src/templates/`)**
  - GitHub Actions: `.github/workflows/mobship-build.yml`
  - GitLab CI: `.mobship/gitlab-ci.yml` + include trong `.gitlab-ci.yml`
  - Fastlane: `Gemfile`, `fastlane/Pluginfile`, `fastlane/Fastfile` (Flutter, Android Native, iOS Native + Firebase App Distribution)
  - Checklist secrets: `.mobship/secrets-checklist.md`
- [x] **CLI Commands (`src/cli/commands/`)**
  - `mobship init [--yes]`
  - `mobship env list | add | remove`
  - `mobship auth login | status`
  - `mobship secrets list | setup`
  - `mobship build [--env --platform --branch --version --build-number --bump --notes --dry-run]`
  - `mobship resolve-build [--output-github | --output-dotenv | --json]`
  - `mobship notify`
  - `mobship doctor [--test-notify]`
- [x] **Repo mẫu để test**: `examples/sample-flutter-app/`

---

## 3. Kế hoạch CÒN CHƯA LÀM (Để làm tiếp sau)

### Phase 4: Chọn bản build cũ -> Submit Google Play / App Store -> Theo dõi Review

#### 4A. Build Registry (`src/core/registry/`)
- [ ] Chuẩn hóa `build-manifest.json` (gồm `buildId`, `env`, `platform`, `versionName`, `buildNumber`, `commitSha`, `branch`, `artifactUrls`, `createdAt`).
- [ ] Cập nhật pipeline build (`mobship-build.yml` & `.mobship/gitlab-ci.yml`) để upload artifact đã ký (`.aab` / `.ipa`) + `build-manifest.json` lên:
  - **GitHub Releases** (pre-release tag `mobship-build/<env>/<version>+<build>`)
  - **GitLab Generic Package Registry**
- [ ] Viết `BuildRegistry` adapter (`listBuilds`, `getBuild`, `downloadArtifact`) cho GitHub & GitLab.

#### 4B. Lệnh `mobship release` & Release Pipeline
- [ ] Tạo lệnh `mobship release`:
  - Lấy danh sách các bản build trước đó từ Build Registry, cho dev dùng phím mũi tên chọn.
  - Chọn Store đích:
    - **Google Play**: chọn track (`internal`, `alpha`, `beta`, `production`), tỉ lệ rollout (`10%`, `100%`, ...), release notes.
    - **Apple App Store**: chọn `TestFlight` hoặc `App Store Review` (`submit_for_review: true`), release notes.
  - Trigger pipeline release với `build_id` & tham số tương ứng.
- [ ] Thêm template pipeline release:
  - `.github/workflows/mobship-release.yml`
  - Job `mobship:release:*` trong `.mobship/gitlab-ci.yml`
- [ ] Thêm Fastlane lanes `android release` (`supply`) & `ios release` (`pilot` / `deliver`) tải lại artifact đã build (không phải build lại từ đầu).
- [ ] Gửi thông báo *"Đã submit bản build lên Google Play / App Store"* qua Telegram / Discord.

#### 4C. Theo dõi trạng thái Review tự động (`mobship track-review`)
- [ ] Tạo `src/providers/store/types.ts` (interface `StoreReviewTracker`).
- [ ] Tạo `src/providers/store/app-store.ts`:
  - Gọi **App Store Connect API** (JWT ES256 từ `.p8` key).
  - Kiểm tra `GET /v1/appStoreVersions`: theo dõi `WAITING_FOR_REVIEW` -> `IN_REVIEW` -> `READY_FOR_SALE` / `PENDING_DEVELOPER_RELEASE` (🟢 Approved) hoặc `REJECTED` / `METADATA_REJECTED` (🔴 Rejected).
- [ ] Tạo `src/providers/store/google-play.ts`:
  - Gọi **Google Play Android Publisher API v3** (Service Account OAuth2 JWT).
  - Kiểm tra trạng thái release trên track (`draft`, `inProgress`, `completed`, `halted`) kèm link mở nhanh Google Play Console.
- [ ] Cơ chế lưu State chống spam thông báo:
  - Lưu `review-state.json` trên orphan branch `mobship-state` (hoặc GitLab Package Registry / GitHub Gist), chỉ gửi thông báo khi trạng thái thay đổi.
- [ ] Tạo lệnh `mobship track-review` & `mobship status` (xem trạng thái pipeline & review hiện tại).
- [ ] Thêm template Cron workflow:
  - `.github/workflows/mobship-review-tracker.yml` (`schedule: '*/20 * * * *'`)
  - Job `mobship:track-review` cho GitLab Scheduled Pipeline.
- [ ] Bổ sung secret `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` vào `secrets-checklist.ts` và `mobship secrets setup`.
- [ ] Viết unit tests cho `BuildRegistry`, `AppStoreConnectClient`, `GooglePlayClient`, và `mobship release` / `track-review`.

---

### Backlog cải thiện từ quá trình Test thật End-to-End (Ưu tiên cao)
- [ ] **Validate Service Account JSON ngay trong `mobship secrets setup`**: Kiểm tra `type === "service_account"`, `project_id`, `private_key` để chặn ngay lỗi đưa nhầm `google-services.json`.
- [ ] **Pre-flight check Firebase trong `mobship doctor`**: Verify quyền `Firebase App Distribution Admin`, App ID và kiểm tra các `firebase_groups` trong `.mobship.yml` có tồn tại trên Firebase trước khi chạy CI.
- [ ] **Gắn link tải trực tiếp từ Firebase vào Telegram/Discord (`--firebase-url`)**: Lấy `lane_context[SharedValues::FIREBASE_APP_DISTRO_RELEASE][:testingUri]` từ Fastlane truyền sang job `notify` để tester bấm tải app thẳng trên Telegram/Discord.
- [ ] **Đồng bộ fix mới nhất sang GitLab CI template (`src/templates/gitlab.ts`)**: Áp dụng `/tmp` clone + `MOBSHIP_CLI_TOKEN` + `auto_tag` giống GitHub Actions.
- [ ] **Hỗ trợ đầy đủ GitLab Enterprise (Self-Hosted)**:
  - Cho phép nhập `ci.host` tùy ý trong `mobship init` & `mobship auth login` (kể cả domain không chứa chữ `gitlab`, vd `git.company.com`), lưu token theo từng host riêng biệt.
  - Cấu hình custom Runner tags trong `.mobship.yml` (`ci.gitlab.runner_tags` cho `resolve`, `android`, `ios`, `notify`).
  - Hỗ trợ CA certificate nội bộ (self-signed SSL) và kéo CLI từ GitLab Package Registry / mirror nội bộ bằng `CI_JOB_TOKEN` (chạy được trong mạng nội bộ không cần internet ra GitHub).
- [ ] **Tối ưu tốc độ CI bằng Gradle cache**: Cache `~/.gradle/caches` trong workflow để giảm thời gian build Android từ ~4–5 phút xuống ~1–2 phút.
- [ ] **Publish `mobship` lên npm (hoặc Public repo)**: Để CI gọi `npx --yes mobship` trực tiếp không cần `MOBSHIP_CLI_TOKEN` và không tốn thời gian `npm ci && tsc` mỗi job.
- [ ] **Nâng cấp GitHub Actions runner actions**: Xử lý cảnh báo deprecation Node.js 20 của `actions/checkout` / `actions/setup-node`.

### Backlog mở rộng sau Phase 4 (Tùy chọn)
- [ ] Hỗ trợ thêm CI provider: **Bitbucket Pipelines**, **Azure DevOps**.
- [ ] Hỗ trợ thêm kênh thông báo: **Slack**, **Microsoft Teams**.
- [ ] Hỗ trợ thêm loại dự án mobile: **React Native**, **Kotlin Multiplatform (KMP)**.
- [ ] Đóng gói & publish lên **npm** (`npx mobship`).

---

## 4. Hướng dẫn tiếp tục ở phiên làm việc sau

1. Kiểm tra nhanh trạng thái hiện tại:
   ```bash
   cd /Users/ts.1186/Documents/mobile-automation
   npm test && npm run build
   ```
2. Nhắn cho AI:
   > *"Đọc file `ROADMAP.md` và triển khai tiếp Phase 4 (Build Registry, `mobship release`, và `mobship track-review`)."*
