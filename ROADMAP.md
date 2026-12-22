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

### Phase 4: Chọn bản build cũ -> Submit Google Play / App Store -> Theo dõi Review ✅ HOÀN THÀNH

#### 4A. Build Registry (`src/core/registry/`)
- [x] Chuẩn hóa `BuildRecord` & `BuildArtifact` (`src/core/registry/types.ts`).
- [x] Viết `GitHubBuildRegistry` (GitHub Releases `mobship-build/*`) & `GitLabBuildRegistry` (GitLab Generic Package Registry `mobship-builds`).

#### 4B. Lệnh `mobship release` & Release Pipeline
- [x] Tạo lệnh `mobship release` chọn bản build cũ tương tác (hoặc `--build-id`), chọn Google Play track/rollout hoặc Apple TestFlight / App Store Review.
- [x] Thêm template `.github/workflows/mobship-release.yml` & Fastlane lanes `android release` (`upload_to_play_store`) & `ios release` (`upload_to_testflight` / `upload_to_app_store`).
- [x] Gửi thông báo submit Store qua Telegram / Discord.

#### 4C. Theo dõi trạng thái Review tự động (`mobship track-review`)
- [x] Tạo `AppStoreConnectClient` (ES256 JWT + `GET /v1/apps/{id}/appStoreVersions`).
- [x] Tạo `GooglePlayClient` (RS256 OAuth2 + Android Publisher API v3 `edits/tracks`).
- [x] Lưu state chống spam thông báo (`src/core/store/review-state.ts`, chỉ báo khi trạng thái thay đổi).
- [x] Tạo lệnh `mobship track-review --notify` & `mobship status`.
- [x] Thêm Cron workflow `.github/workflows/mobship-review-tracker.yml` (`*/20 * * * *`) & job `mobship:track-review` trong `.mobship/gitlab-ci.yml`.
- [x] Bổ sung `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` vào `secrets-checklist.ts` và viết đầy đủ unit tests (`tests/phase4-release-and-review.test.ts`).

---

### Backlog cải thiện từ quá trình Test thật End-to-End (Ưu tiên cao)
- [x] **Validate Service Account JSON ngay trong `mobship secrets setup` & `secrets set`**: Kiểm tra `type === "service_account"`, `project_id`, `private_key` để chặn ngay lỗi đưa nhầm `google-services.json`.
- [x] **Pre-flight check Firebase trong `mobship doctor`**: Verify quyền `Firebase App Distribution Admin`, App ID và kiểm tra các `firebase_groups` trong `.mobship.yml` có tồn tại trên Firebase trước khi chạy CI (`--firebase-sa` & `--firebase-app-id`).
- [x] **Gắn link tải trực tiếp từ Firebase vào Telegram/Discord (`--firebase-url`)**: Lấy `lane_context[SharedValues::FIREBASE_APP_DISTRO_RELEASE][:testingUri]` từ Fastlane truyền sang job `notify` (cả GitHub Actions & GitLab CI).
- [x] **Đồng bộ fix mới nhất sang GitLab CI template (`src/templates/gitlab.ts`)**: Áp dụng `/tmp` clone + `MOBSHIP_CLI_TOKEN` + `CI_JOB_TOKEN` + `auto_tag` + `MOBSHIP_FIREBASE_URL`.
- [x] **Hỗ trợ đầy đủ GitLab Enterprise (Self-Hosted)**:
  - Cho phép nhập `ci.host` tùy ý trong `mobship init` & `mobship auth login` (kể cả domain không chứa chữ `gitlab`, vd `git.company.com`), lưu token theo từng host riêng biệt.
  - Cấu hình custom Runner tags trong `.mobship.yml` (`ci.gitlab.runner_tags` cho `resolve`, `android`, `ios`, `notify`).
  - Hỗ trợ CA certificate nội bộ (`ca_cert_path` -> `NODE_EXTRA_CA_CERTS` & `git http.sslCAInfo`) và kéo CLI từ GitLab mirror / private npm registry (`npm_registry`, `CI_JOB_TOKEN`).
- [x] **Tối ưu tốc độ CI bằng Gradle cache & nâng Node.js 22**: Cache `~/.gradle/caches` / `.gradle/caches` trên cả GitHub Actions & GitLab CI.
- [ ] **Publish `mobship` lên npm** *(chờ tài khoản npm của bạn để chạy `npm publish`)*.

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
