# Graph Report - CECICS_webApp  (2026-12-03)

## Corpus Check
- 183 files · ~308,576 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 9 file(s) not represented in the graph (top: .bat 3, .example 1, (none) 1)

## Summary
- 1128 nodes · 2960 edges · 67 communities (48 shown, 19 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 28 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `2a03af60`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- lop-mo-phong/page.tsx
- permissions.ts
- mailer.ts
- Graphify RAG & AST Scripting
- ref_fs
- types.ts
- SMTP & IMAP Mailbox Integration
- EquipmentPage
- TypeScript Build Configuration
- FullCalendar & Next.js Core Deps
- Tailwind & Tooling Dependencies
- Gas Build Scripts
- Standard Operating Procedures (SOP)
- Core Package Manifest
- NPM Lifecycle Scripts
- Google Apps Script Manifest
- IMAP Email Query Utilities
- Apps Script Webhook & HMAC
- Deployment & Sheets Setup Guide
- React 19 & Next.js Guidance
- Google Calendar Sync Engine
- time.ts
- mutations.ts
- Quy trình Vận hành Chuẩn (SOP) — CECICS Web App MVP
- Outbox Email Dispatcher
- Initial Sheets Table Setup
- Next.js Environment Declarations
- FullCalendar Core Plugin
- Google Auth Library
- main.js
- simulation-crawler.ts
- Hướng dẫn Cài đặt & Đấu nối Google Sheets + Apps Script (100% Miễn phí)
- DomainError
- createSheetsStore_
- triggers.js
- test_google_access.ts
- lookup-student/route.ts
- email-schedule-sync.ts
- useApp
- executeAction
- Spec: Khắc Phục Lưu & Điều Chỉnh Tức Thì Người Dùng (Admin Users)
- equipment-dispatch.ts
- build.mjs
- CECICS Core Workflows Runbook & Standard Operating Procedures (SOP)
- analytics.ts
- research-projects.ts
- repository.ts
- @fullcalendar/interaction
- gan-phong/page.tsx
- II. NỘI DUNG THẢO LUẬN & BÁO CÁO CHI TIẾT
- recharts
- @tailwindcss/postcss@^4.3.5
- CECICS Document Converter (Microsoft MarkItDown)
- @types/nodemailer@^8.0.2
- package.json
- typescript@^5.9.3

## God Nodes (most connected - your core abstractions)
1. `executeAction()` - 44 edges
2. `getCurrentUser()` - 39 edges
3. `SimClassesPage()` - 37 edges
4. `getSnapshot()` - 37 edges
5. `DatabaseSnapshot` - 35 edges
6. `SchedulePage()` - 35 edges
7. `formatVnDate()` - 34 edges
8. `vitest` - 34 edges
9. `next` - 33 edges
10. `useApp()` - 31 edges

## Surprising Connections (you probably didn't know these)
- `2. Proposed Solution` --references--> `AdminPage()`  [INFERRED]
  docs/specs/user-edit-save-feedback.md → src/app/(app)/quan-tri/page.tsx
- `1. Problem Statement` --references--> `readAllFromSheets()`  [INFERRED]
  docs/specs/user-edit-save-feedback.md → src/lib/sheets.ts
- `5. Testing Strategy` --references--> `readAllFromSheets()`  [INFERRED]
  docs/specs/user-edit-save-feedback.md → src/lib/sheets.ts
- `main()` --calls--> `getSnapshot()`  [EXTRACTED]
  scripts/email_schedule_cron.ts → src/lib/repository.ts
- `executeImportRealCmeData()` --calls--> `buildCleanDb()`  [EXTRACTED]
  scripts/import_all_cme_raw.ts → src/lib/mock-seed.ts

## Import Cycles
- 2-file cycle: `src/core/cme.ts -> src/core/mutations.ts -> src/core/cme.ts`

## Hyperedges (group relationships)
- **CECICS Token & Prompt Optimization Standards** — agent_skills_graphify_rag_skill_doc, agent_skills_microsoft_token_economizer_skill_doc, docs_prompt_optimization_rules_doc [EXTRACTED 1.00]

## Communities (67 total, 19 thin omitted)

### Community 0 - "lop-mo-phong/page.tsx"
Cohesion: 0.11
Nodes (23): SimClassesPage(), addItemRow(), handleCreateFull(), handleGenerateRecurring(), updateItemRow(), computeItemTotal(), defaultTimesForBuoi(), generateRecurringSessions() (+15 more)

### Community 1 - "permissions.ts"
Cohesion: 0.10
Nodes (26): AdminPage(), ALL_MODULES, ALL_ROLES, AppShell(), NavItem, ACCESS_LEVEL_LABELS, ACCESS_LEVELS, AccessLevel (+18 more)

### Community 2 - "mailer.ts"
Cohesion: 0.08
Nodes (27): nodemailer@^8.0.11, nodemailer, main(), createCmeSmtpTransporter(), POST(), CmeRegistrationContent(), CmeRegistrationPage(), Course (+19 more)

### Community 3 - "Graphify RAG & AST Scripting"
Cohesion: 0.05
Nodes (24): batch_convert_directory(), convert_file_to_markdown(), main(), convert_html_to_pdf_playwright(), export_weekly_schedule(), generate_weekly_schedule_html(), get_academic_week_number(), get_next_week_range() (+16 more)

### Community 4 - "ref_fs"
Cohesion: 0.19
Nodes (14): envLocalPath, run(), LinkCheckResult, verifyBatchLinks(), verifySingleLink(), envLocalPath, fetchCurrentRealWeekActivity(), RealWeekActivity (+6 more)

### Community 5 - "types.ts"
Cohesion: 0.06
Nodes (41): pending, run(), sendCommand(), socket, tls, waitTag(), cmd(), p (+33 more)

### Community 6 - "SMTP & IMAP Mailbox Integration"
Cohesion: 0.11
Nodes (27): google-auth-library, main(), TRANSACTIONAL, APPLY, TARGETS, seedToSheets(), CME_TABLES, syncCmeToSheets() (+19 more)

### Community 7 - "EquipmentPage"
Cohesion: 0.13
Nodes (4): EquipmentPage(), handleRunLessonSuggestion(), runSimulationDispatch(), suggestEquipmentAndConsumablesForLesson()

### Community 8 - "TypeScript Build Configuration"
Cohesion: 0.12
Nodes (16): devDependencies, esbuild@^0.28.2, postcss@^8.5.33, tsx@^4.23.15, @types/google-apps-script@^2.0.15, @types/node@^26.6.6, @types/react@^19.3.0, @types/react-dom@^19.3.0 (+8 more)

### Community 9 - "FullCalendar & Next.js Core Deps"
Cohesion: 0.14
Nodes (25): html, sampleItems, dynamic, GET(), getMondayOfWeek(), BuildWeeklyEmailParams, buildWeeklyScheduleEmailHtml(), WeeklyScheduleItem (+17 more)

### Community 10 - "Tailwind & Tooling Dependencies"
Cohesion: 0.14
Nodes (24): ResearchPage(), OsceFloorPlanPage(), playStationChime(), CviCvrCalculator(), CviCvrCalculatorProps, calculateStationCviCvr(), CviItemEvaluation, CviItemResult (+16 more)

### Community 11 - "Gas Build Scripts"
Cohesion: 0.07
Nodes (26): AuditLogRecord, CampusRecord, DEFAULT_SETTINGS, DefaultSettings, EQUIPMENT_STATUSES, EquipmentMaintenanceRecord, ESCALATION_ACTIONS, INCIDENT_ASSESSMENTS (+18 more)

### Community 12 - "Standard Operating Procedures (SOP)"
Cohesion: 0.12
Nodes (21): exceljs, ActionItemExtract, GET(), matchCecicsStaff(), POST(), CECICS_AFFILIATED_STAFF_EMAILS, CECICS_OFFICIAL_STAFF_EMAILS, filterInternalRecipients() (+13 more)

### Community 13 - "Core Package Manifest"
Cohesion: 0.20
Nodes (7): vitest, TableName, addDaysYmd(), VerificationLockRecord, buildMockSeed(), createInMemoryStore(), createInMemoryStore()

### Community 14 - "NPM Lifecycle Scripts"
Cohesion: 0.11
Nodes (18): dependencies, exceljs@^4.4.0, @fullcalendar/core@^6.1.22, @fullcalendar/daygrid@^6.1.22, @fullcalendar/list@^6.1.22, @fullcalendar/react@^6.1.22, google-auth-library@^11.3.4, next@^15.5.29 (+10 more)

### Community 15 - "Google Apps Script Manifest"
Cohesion: 0.18
Nodes (7): lookupStudentByCccdAndDob(), DataStore, Rec, DatabaseSnapshot, createTestStore(), MemoryDataStore, MemoryDataStore

### Community 16 - "IMAP Email Query Utilities"
Cohesion: 0.21
Nodes (20): cleanAcademicTitle(), executeImportRealCmeData(), RAW_CME_COURSES_DATA, RawCourseData, RawStudentRow, findStudentInSnapshot(), importLegacyCmeData(), lookupStudentLearningTranscript() (+12 more)

### Community 17 - "Apps Script Webhook & HMAC"
Cohesion: 0.10
Nodes (20): 1. Nguyên Tắc 4 Tầng Tối Ưu, 2. Lệnh CLI Thường Dùng, Graphify RAG & Token Optimization Skill, 1. Ba Trụ Cột Tối Ưu Cốt Lõi, 2. Các Lệnh CLI Quản Trị Thường Dùng, Microsoft TokenEconomizer Integration Guide, 1. MÔ HÌNH PHÂN TẦNG VAI TRÒ 4 LỚP (TIERED ARCHITECTURE), 2.1. Gemma qua Google AI Studio API (+12 more)

### Community 18 - "Deployment & Sheets Setup Guide"
Cohesion: 0.10
Nodes (19): compilerOptions, allowJs, baseUrl, esModuleInterop, incremental, isolatedModules, jsx, lib (+11 more)

### Community 19 - "React 19 & Next.js Guidance"
Cohesion: 0.12
Nodes (16): 10. ⏱️ Phân Hệ Thống Kê & Đối Soát Giờ Giảng (Faculty Hours & Audit), 11. ⚙️ Phân Hệ Quản Trị Danh Mục Dùng Chung (System Administration), 1. 📊 Phân Hệ Tổng Quan Điều Hành (Executive Dashboard), 2. 📅 Phân Hệ Lịch Giảng & Lịch Coi Thi (Master Clinical Schedule), 3. 🚪 Phân Hệ Gán Phòng & Phân Bổ Giảng Đường (Intelligent Room Assignment), 4. 🔄 Phân Hệ Hoán Đổi Lịch Giảng (Peer Shift Swapping), 5. 🩺 Phân Hệ Lớp Mô Phỏng & Dự Trù Vật Tư (Sim Classes & Multi-Session Series), 6. 🧭 Phân Hệ Sơ Đồ Trực Quan Trạm Thi OSCE (OSCE Circuit & Live Floor Plan) (+8 more)

### Community 20 - "Google Calendar Sync Engine"
Cohesion: 0.30
Nodes (13): applyCalendarEffects_(), applyCalendarEffectsLocked_(), dedupeCalendarEvents_(), dedupeCalendarEventsApply(), dedupeCalendarEventsDryRun(), findEventsForSession_(), getCenterCalendar_(), getSessionAttendeesEmails_() (+5 more)

### Community 21 - "time.ts"
Cohesion: 0.12
Nodes (23): FormState, SchedulePage(), formatDateYYYYMMDD(), formatTimeHHmm(), handleEventDrop(), handleEventResize(), openNew(), EmailScheduleSyncModal() (+15 more)

### Community 22 - "mutations.ts"
Cohesion: 0.19
Nodes (23): openTechReviewModal(), findConflicts(), findEquipmentConflicts(), findLecturerConflicts(), findRoomConflicts(), parseRoomIds(), Slot, ActionResult (+15 more)

### Community 23 - "Quy trình Vận hành Chuẩn (SOP) — CECICS Web App MVP"
Cohesion: 0.18
Nodes (11): 1. Đơn vị Đào tạo (Lịch giảng), 2. Đơn vị Hành chính (Gán phòng & Coi thi), 3. Giảng viên (Kể cả giảng viên thỉnh giảng có email trong Whitelist), 4. Đầu mối Bộ môn & Đơn vị Kỹ thuật (Lớp Mô phỏng & Thiết bị), 5. Ban Lãnh đạo (Trưởng & Phó Trung tâm), Quy trình Vận hành Chuẩn (SOP) — CECICS Web App MVP, 1. Công Nghệ & Kiến Trúc, 2. Quy Tắc Phân Quyền & Nghiệp Vụ Y Khoa (+3 more)

### Community 24 - "Outbox Email Dispatcher"
Cohesion: 0.25
Nodes (10): Assessment, AttendanceSummary, CmeTranscriptLookupContent(), CmeTranscriptLookupPage(), formatDateVn(), HistoryRegistration, LookupResponse, maskCccd() (+2 more)

### Community 25 - "Initial Sheets Table Setup"
Cohesion: 0.20
Nodes (10): scripts, build, dev, gas:build, gas:push, lint, seed, start (+2 more)

### Community 26 - "Next.js Environment Declarations"
Cohesion: 0.22
Nodes (8): dependencies, exceptionLogging, oauthScopes, runtimeVersion, timeZone, webapp, access, executeAs

### Community 27 - "FullCalendar Core Plugin"
Cohesion: 0.52
Nodes (6): computeHmacHex_(), doGet(), doPost(), getTargetSpreadsheet_(), jsonOut_(), verifySignature_()

### Community 28 - "Google Auth Library"
Cohesion: 0.33
Nodes (5): loadEnv(), RoomRecord, runRetrofit(), SessionRecord, UserRecord

### Community 29 - "main.js"
Cohesion: 0.33
Nodes (6): Bước 1 — Chuẩn bị tài khoản Google của Trung tâm, Bước 2 — Triển khai Google Apps Script (Cửa ghi có khóa `LockService`), Bước 3 — Cấu hình Google Cloud (Đăng nhập OAuth & Đọc Sheets), Bước 4 — Nạp danh mục ban đầu vào Sheets, Bước 5 — Triển khai lên Vercel (hoặc Cloudflare Pages), Hướng dẫn Cài đặt & Đấu nối Google Sheets + Apps Script (100% Miễn phí)

### Community 30 - "simulation-crawler.ts"
Cohesion: 0.30
Nodes (13): fetchLiveSimulationArticles(), getSimulationConferencesTracker(), getVerifiedSimulationArticles(), getWeeklySimulationDigestData(), SimulationArticle, SimulationConference, buildSimulationDigestEmailHtml(), SimulationDigestEmailParams (+5 more)

### Community 31 - "Hướng dẫn Cài đặt & Đấu nối Google Sheets + Apps Script (100% Miễn phí)"
Cohesion: 0.40
Nodes (5): 1. Phòng Tránh Hydration Mismatch (Server vs Client), 2. Loại Bỏ Request Waterfalls & Tối Ưu Data Fetching, 3. Tối Ưu Re-renders Trên Giao Diện Lịch & Ma Trận Phòng, 4. Tailwind CSS v4 Best Practices, Next.js 15 & React 19 Best Practices for CECICS

### Community 32 - "DomainError"
Cohesion: 0.67
Nodes (3): createSheetsStore_(), getSheet_(), readTable_()

### Community 34 - "createSheetsStore_"
Cohesion: 0.67
Nodes (3): 1. Cấu Trúc Xác Thực 2 Chế Độ, 2. Các Lỗi Phổ Biến & Cách Khắc Phục, CECICS Authentication & Cookie Debugging Skill

### Community 41 - "email-schedule-sync.ts"
Cohesion: 0.08
Nodes (51): main(), parseArgs(), sendViaCecicsSmtp(), ApplyOperationSchema, ApplySchema, ListSchema, POST(), RequestSchema (+43 more)

### Community 42 - "useApp"
Cohesion: 0.17
Nodes (19): react, CmeAdminPage(), SwapContent(), SwapPage(), EscalationsPage(), TabKey, HoursReportPage(), ActionItem (+11 more)

### Community 43 - "executeAction"
Cohesion: 0.30
Nodes (9): DomainError, executeAction(), generateCenterRecurringMeetingsInternal(), nextId(), notifyUser(), recordAudit(), validateTimeWindow(), canViewSimClass() (+1 more)

### Community 44 - "Spec: Khắc Phục Lưu & Điều Chỉnh Tức Thì Người Dùng (Admin Users)"
Cohesion: 0.25
Nodes (7): 1. Problem Statement, 2. Proposed Solution, 3. User Stories & Acceptance Criteria, 4. Architectural & Implementation Decisions, 5. Testing Strategy, 6. Out of Scope, Spec: Khắc Phục Lưu & Điều Chỉnh Tức Thì Người Dùng (Admin Users)

### Community 45 - "equipment-dispatch.ts"
Cohesion: 0.33
Nodes (10): calculateEquipmentUsageMap(), DispatchEquipmentQuery, dispatchLeastUsedEquipment(), DispatchResult, EquipmentCandidate, LessonEquipmentConsumableSuggestion, ConsumableRecord, EquipmentCatalogRecord (+2 more)

### Community 46 - "build.mjs"
Cohesion: 0.18
Nodes (8): concatenated, __dirname, distDir, order, rootDir, srcDir, __dirname, nextConfig

### Community 47 - "CECICS Core Workflows Runbook & Standard Operating Procedures (SOP)"
Cohesion: 0.11
Nodes (17): 1. Luồng Hành chính (Administration & Office Flow), 2. Luồng Kỹ thuật & Vật tư Mô phỏng (Technical & Consumables Flow), 3. Luồng Đào tạo & Khóa học (Undergraduate & CME Training Flow), 4. Luồng Nghiên cứu Khoa học & Đổi mới Sáng tạo (Research Flow), 5. Ánh Xạ Graphify Knowledge Graph & Tra Cứu Kiến Trúc Mã Nguồn, A. Lịch Giảng dạy Đại học & Sau Đại học, A. Nguyên tắc Giao dịch & Email Công vụ, A. Quản lý Không gian & Hạ tầng (+9 more)

### Community 48 - "analytics.ts"
Cohesion: 0.14
Nodes (26): dynamic, GET(), dynamic, POST(), DashboardPage(), KpiCard(), computeDashboardMetrics(), DashboardMetrics (+18 more)

### Community 49 - "research-projects.ts"
Cohesion: 0.52
Nodes (5): DATA_FILE, getResearchProjects(), ResearchProject, saveResearchProjects(), upsertResearchProject()

### Community 50 - "repository.ts"
Cohesion: 0.06
Nodes (62): next, next-auth, db, ALLOWED_ACTIONS, BodySchema, POST(), POST(), POST() (+54 more)

### Community 52 - "gan-phong/page.tsx"
Cohesion: 0.17
Nodes (5): RoomAssignmentPage(), AiAdvisorModal(), fetchAdvice(), handleQuickPrompt(), AiAdvisorModalProps

### Community 53 - "II. NỘI DUNG THẢO LUẬN & BÁO CÁO CHI TIẾT"
Cohesion: 0.14
Nodes (13): 1. Tiến độ sản xuất video đào tạo mô phỏng chuẩn SSH, 2. Công tác kiểm định chất lượng và truyền thông số, 3. Công tác tổ chức văn bản và định mức học phí, 4. Biên soạn giáo trình & tài liệu Sau Đại học, 5. Số hóa hạ tầng học tập & Vận hành Learning Space, 6.1. Phiên Tiền Hội nghị (Pre-Conference Workshop):, 6.2. Phiên Hội nghị Chính thức:, 6. Định hướng phân công báo cáo viên tại Hội nghị Khoa học Công nghệ lần thứ XX năm 2027 (+5 more)

### Community 56 - "CECICS Document Converter (Microsoft MarkItDown)"
Cohesion: 0.29
Nodes (6): 1. Mục Đích & Vai Trò, 2. Cách Thực Thi, 3. Quy Tắc Bảo Mật & Y Khoa, CECICS Document Converter (Microsoft MarkItDown), Chuyển đổi hàng loạt trong thư mục:, Chuyển đổi tệp đơn lẻ:

### Community 58 - "package.json"
Cohesion: 0.18
Nodes (10): @fullcalendar/timegrid@^6.1.22, description, tailwindcss@^4.3.5, engines, node, name, private, version (+2 more)

## Knowledge Gaps
- **38 isolated node(s):** `{ GET, POST }`, `1. Nguyên Tắc 4 Tầng Tối Ưu`, `2. Lệnh CLI Thường Dùng`, `1. Ba Trụ Cột Tối Ưu Cốt Lõi`, `2. Các Lệnh CLI Quản Trị Thường Dùng` (+33 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 397 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **19 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `next` connect `repository.ts` to `permissions.ts`, `mailer.ts`, `FullCalendar & Next.js Core Deps`, `email-schedule-sync.ts`, `useApp`, `Standard Operating Procedures (SOP)`, `Tailwind & Tooling Dependencies`, `NPM Lifecycle Scripts`, `analytics.ts`, `Outbox Email Dispatcher`, `package.json`?**
  _High betweenness centrality (0.059) - this node is a cross-community bridge._
- **Are the 5 inferred relationships involving `executeAction()` (e.g. with `dispatchLeastUsedEquipment()` and `.append()`) actually correct?**
  _`executeAction()` has 5 INFERRED edges - model-reasoned connections that need verification._
- **What connects `{ GET, POST }`, `1. Nguyên Tắc 4 Tầng Tối Ưu`, `2. Lệnh CLI Thường Dùng` to the rest of the system?**
  _38 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `lop-mo-phong/page.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.11428571428571428 - nodes in this community are weakly interconnected._
- **Why does `react` connect `useApp` to `lop-mo-phong/page.tsx`, `permissions.ts`, `mailer.ts`, `Tailwind & Tooling Dependencies`, `NPM Lifecycle Scripts`, `analytics.ts`, `repository.ts`, `gan-phong/page.tsx`, `time.ts`, `Outbox Email Dispatcher`, `package.json`?**
  _High betweenness centrality (0.044) - this node is a cross-community bridge._
- **Should `permissions.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.0951219512195122 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `Core Package Manifest` to `lop-mo-phong/page.tsx`, `permissions.ts`, `mailer.ts`, `ref_fs`, `SMTP & IMAP Mailbox Integration`, `TypeScript Build Configuration`, `email-schedule-sync.ts`, `Tailwind & Tooling Dependencies`, `FullCalendar & Next.js Core Deps`, `Standard Operating Procedures (SOP)`, `equipment-dispatch.ts`, `Google Apps Script Manifest`, `IMAP Email Query Utilities`, `research-projects.ts`, `mutations.ts`, `package.json`, `simulation-crawler.ts`?**
  _High betweenness centrality (0.031) - this node is a cross-community bridge._