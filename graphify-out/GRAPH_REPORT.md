# Graph Report - CECICS_webApp  (2026-11-30)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 934 nodes · 2428 edges · 51 communities (38 shown, 13 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 17 edges (avg confidence: 0.86)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `c6d72216`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- lop-mo-phong/page.tsx
- llm_client.py
- simulation_digest_cron.ts
- Graphify RAG & AST Scripting
- Clinical Conflict Detection & State
- types.ts
- SMTP & IMAP Mailbox Integration
- DatabaseSnapshot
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
- Google Sheets Data Store
- Auth & Cookie Debugging Skill
- Quy trình Vận hành Chuẩn (SOP) — CECICS Web App MVP
- Outbox Email Dispatcher
- Initial Sheets Table Setup
- Next.js Environment Declarations
- FullCalendar Core Plugin
- Google Auth Library
- main.js
- retrofit_calendar_events.ts
- Hướng dẫn Cài đặt & Đấu nối Google Sheets + Apps Script (100% Miễn phí)
- DomainError
- CSS Module Declarations
- createSheetsStore_
- postcss.config.mjs
- createSheetsStore_
- triggers.js
- test_google_access.ts
- mail.js
- setup.js
- next-env.d.ts
- typescript@^5.9.3
- postcss.config.mjs
- css.d.ts
- { GET, POST }
- postcss.config.mjs

## God Nodes (most connected - your core abstractions)
1. `executeAction()` - 44 edges
2. `getCurrentUser()` - 37 edges
3. `SimClassesPage()` - 37 edges
4. `SchedulePage()` - 31 edges
5. `getSnapshot()` - 30 edges
6. `next` - 30 edges
7. `useApp()` - 29 edges
8. `formatVnDate()` - 28 edges
9. `todayVnYmd()` - 27 edges
10. `vitest` - 27 edges

## Surprising Connections (you probably didn't know these)
- `createInMemoryStore()` --calls--> `buildMockSeed()`  [EXTRACTED]
  tests/sim-class-workflow.test.ts → src/lib/mock-seed.ts
- `main()` --calls--> `sendNotificationEmail()`  [EXTRACTED]
  scripts/send_official_weekly_schedule.ts → src/lib/mailer.ts
- `seedToSheets()` --calls--> `toRow()`  [EXTRACTED]
  scripts/seed_to_sheets.ts → src/core/schema.ts
- `main()` --calls--> `readAllFromSheets()`  [EXTRACTED]
  scripts/audit_sheets_mock.ts → src/lib/sheets.ts
- `createMemoryStore()` --calls--> `idFieldOf()`  [EXTRACTED]
  tests/workflows.test.ts → src/core/schema.ts

## Import Cycles
- 2-file cycle: `src/core/cme.ts -> src/core/mutations.ts -> src/core/cme.ts`

## Hyperedges (group relationships)
- **CECICS Token & Prompt Optimization Standards** — agent_skills_graphify_rag_skill_doc, agent_skills_microsoft_token_economizer_skill_doc, docs_prompt_optimization_rules_doc [EXTRACTED 1.00]

## Communities (51 total, 13 thin omitted)

### Community 0 - "lop-mo-phong/page.tsx"
Cohesion: 0.06
Nodes (67): react, CmeAdminPage(), SwapPage(), RoomAssignmentPage(), EscalationsPage(), FormState, SchedulePage(), formatDateYYYYMMDD() (+59 more)

### Community 1 - "llm_client.py"
Cohesion: 0.05
Nodes (24): batch_convert_directory(), convert_file_to_markdown(), main(), convert_html_to_pdf_playwright(), export_weekly_schedule(), generate_weekly_schedule_html(), get_academic_week_number(), get_next_week_range() (+16 more)

### Community 2 - "simulation_digest_cron.ts"
Cohesion: 0.06
Nodes (50): concatenated, __dirname, distDir, order, rootDir, srcDir, __dirname, nextConfig (+42 more)

### Community 3 - "Graphify RAG & AST Scripting"
Cohesion: 0.11
Nodes (37): SimClassesPage(), addItemRow(), handleCreateFull(), handleGenerateRecurring(), openTechReviewModal(), updateItemRow(), findConflicts(), findEquipmentConflicts() (+29 more)

### Community 4 - "Clinical Conflict Detection & State"
Cohesion: 0.06
Nodes (41): pending, run(), sendCommand(), socket, tls, waitTag(), cmd(), p (+33 more)

### Community 5 - "types.ts"
Cohesion: 0.09
Nodes (27): AdminPage(), ALL_MODULES, ALL_ROLES, AppShell(), NavItem, ACCESS_LEVEL_LABELS, ACCESS_LEVELS, AccessLevel (+19 more)

### Community 6 - "SMTP & IMAP Mailbox Integration"
Cohesion: 0.11
Nodes (17): EquipmentPage(), handleRunLessonSuggestion(), runSimulationDispatch(), TabKey, calculateEquipmentUsageMap(), DispatchEquipmentQuery, dispatchLeastUsedEquipment(), DispatchResult (+9 more)

### Community 7 - "DatabaseSnapshot"
Cohesion: 0.14
Nodes (24): ResearchPage(), OsceFloorPlanPage(), playStationChime(), CviCvrCalculator(), CviCvrCalculatorProps, calculateStationCviCvr(), CviItemEvaluation, CviItemResult (+16 more)

### Community 8 - "TypeScript Build Configuration"
Cohesion: 0.09
Nodes (27): AuditLogRecord, CampusRecord, CmeAssessmentRecord, CmeAttendanceRecord, CmeCourseRecord, CmeRegistrationRecord, CmeSettlementRecord, CmeStudentRecord (+19 more)

### Community 9 - "FullCalendar & Next.js Core Deps"
Cohesion: 0.13
Nodes (20): ActionItemExtract, GET(), matchCecicsStaff(), POST(), CECICS_AFFILIATED_STAFF_EMAILS, CECICS_OFFICIAL_STAFF_EMAILS, filterInternalRecipients(), isCecicsInternalStaff() (+12 more)

### Community 10 - "Tailwind & Tooling Dependencies"
Cohesion: 0.12
Nodes (16): next, POST(), dynamic, GET(), POST(), dynamic, GET(), dynamic (+8 more)

### Community 11 - "Gas Build Scripts"
Cohesion: 0.20
Nodes (18): next-auth, dynamic, GET(), dynamic, GET(), dynamic, GET(), GET() (+10 more)

### Community 12 - "Standard Operating Procedures (SOP)"
Cohesion: 0.16
Nodes (14): nodemailer, createCmeSmtpTransporter(), POST(), dynamic, POST(), createSmtpTransporter(), formatIcsDateTime(), generateSessionIcs() (+6 more)

### Community 13 - "Core Package Manifest"
Cohesion: 0.10
Nodes (20): 1. Nguyên Tắc 4 Tầng Tối Ưu, 2. Lệnh CLI Thường Dùng, Graphify RAG & Token Optimization Skill, 1. Ba Trụ Cột Tối Ưu Cốt Lõi, 2. Các Lệnh CLI Quản Trị Thường Dùng, Microsoft TokenEconomizer Integration Guide, 1. MÔ HÌNH PHÂN TẦNG VAI TRÒ 4 LỚP (TIERED ARCHITECTURE), 2.1. Gemma qua Google AI Studio API (+12 more)

### Community 14 - "NPM Lifecycle Scripts"
Cohesion: 0.21
Nodes (14): ActionResult, DomainError, executeAction(), generateCenterRecurringMeetingsInternal(), nextId(), notifyUser(), recordAudit(), validateTimeWindow() (+6 more)

### Community 15 - "Google Apps Script Manifest"
Cohesion: 0.16
Nodes (17): google-auth-library@^11.3.4, google-auth-library, columnsOf(), excelFractionToTime(), excelSerialToYmd(), FieldType, fromRow(), parseCell() (+9 more)

### Community 16 - "IMAP Email Query Utilities"
Cohesion: 0.19
Nodes (14): db, POST(), dynamic, POST(), dynamic, POST(), auth, ensureFile() (+6 more)

### Community 17 - "Apps Script Webhook & HMAC"
Cohesion: 0.19
Nodes (12): main(), TRANSACTIONAL, seedToSheets(), AppContextValue, idFieldOf(), TABLE_NAMES, TableName, addDaysYmd() (+4 more)

### Community 18 - "Deployment & Sheets Setup Guide"
Cohesion: 0.10
Nodes (19): compilerOptions, allowJs, baseUrl, esModuleInterop, incremental, isolatedModules, jsx, lib (+11 more)

### Community 19 - "React 19 & Next.js Guidance"
Cohesion: 0.11
Nodes (18): devDependencies, esbuild@^0.28.2, postcss@^8.5.33, tailwindcss@^4.3.5, tsx@^4.23.15, @types/google-apps-script@^2.0.15, @types/nodemailer@^8.0.2, @types/react-dom@^19.3.0 (+10 more)

### Community 20 - "Google Calendar Sync Engine"
Cohesion: 0.12
Nodes (17): dependencies, exceljs@^4.4.0, @fullcalendar/daygrid@^6.1.22, @fullcalendar/list@^6.1.22, @fullcalendar/timegrid@^6.1.22, next@^15.5.29, next-auth@^5.0.0-beta.32, nodemailer@^8.0.11 (+9 more)

### Community 21 - "Google Sheets Data Store"
Cohesion: 0.12
Nodes (16): 10. ⏱️ Phân Hệ Thống Kê & Đối Soát Giờ Giảng (Faculty Hours & Audit), 11. ⚙️ Phân Hệ Quản Trị Danh Mục Dùng Chung (System Administration), 1. 📊 Phân Hệ Tổng Quan Điều Hành (Executive Dashboard), 2. 📅 Phân Hệ Lịch Giảng & Lịch Coi Thi (Master Clinical Schedule), 3. 🚪 Phân Hệ Gán Phòng & Phân Bổ Giảng Đường (Intelligent Room Assignment), 4. 🔄 Phân Hệ Hoán Đổi Lịch Giảng (Peer Shift Swapping), 5. 🩺 Phân Hệ Lớp Mô Phỏng & Dự Trù Vật Tư (Sim Classes & Multi-Session Series), 6. 🧭 Phân Hệ Sơ Đồ Trực Quan Trạm Thi OSCE (OSCE Circuit & Live Floor Plan) (+8 more)

### Community 22 - "Auth & Cookie Debugging Skill"
Cohesion: 0.30
Nodes (13): applyCalendarEffects_(), applyCalendarEffectsLocked_(), dedupeCalendarEvents_(), dedupeCalendarEventsApply(), dedupeCalendarEventsDryRun(), findEventsForSession_(), getCenterCalendar_(), getSessionAttendeesEmails_() (+5 more)

### Community 23 - "Quy trình Vận hành Chuẩn (SOP) — CECICS Web App MVP"
Cohesion: 0.24
Nodes (11): ALLOWED_ACTIONS, BodySchema, POST(), dynamic, POST(), ActionName, invokeGasAction(), buildSwapRequestEmailHtml() (+3 more)

### Community 24 - "Outbox Email Dispatcher"
Cohesion: 0.27
Nodes (6): importLegacyCmeData(), registerCmeCourseAction(), DataStore, Rec, DatabaseSnapshot, MemoryDataStore

### Community 25 - "Initial Sheets Table Setup"
Cohesion: 0.27
Nodes (11): CmeRegistrationContent(), CmeRegistrationPage(), Course, CmeBankConfig, CmeScheduleSession, formatIcsDateTime(), generateCmeIcsContent(), generateCmeTransferMemo() (+3 more)

### Community 26 - "Next.js Environment Declarations"
Cohesion: 0.17
Nodes (5): vitest, ActionSideEffects, SessionRecord, VerificationLockRecord, ctx

### Community 27 - "FullCalendar Core Plugin"
Cohesion: 0.27
Nodes (8): html, sampleItems, dynamic, POST(), sendNotificationEmail(), BuildWeeklyEmailParams, buildWeeklyScheduleEmailHtml(), WeeklyScheduleItem

### Community 28 - "Google Auth Library"
Cohesion: 0.18
Nodes (11): 1. Đơn vị Đào tạo (Lịch giảng), 2. Đơn vị Hành chính (Gán phòng & Coi thi), 3. Giảng viên (Kể cả giảng viên thỉnh giảng có email trong Whitelist), 4. Đầu mối Bộ môn & Đơn vị Kỹ thuật (Lớp Mô phỏng & Thiết bị), 5. Ban Lãnh đạo (Trưởng & Phó Trung tâm), Quy trình Vận hành Chuẩn (SOP) — CECICS Web App MVP, 1. Công Nghệ & Kiến Trúc, 2. Quy Tắc Phân Quyền & Nghiệp Vụ Y Khoa (+3 more)

### Community 29 - "main.js"
Cohesion: 0.18
Nodes (10): @fullcalendar/interaction@^6.1.22, description, @types/node@^26.6.6, engines, node, name, private, version (+2 more)

### Community 30 - "retrofit_calendar_events.ts"
Cohesion: 0.20
Nodes (10): scripts, build, dev, gas:build, gas:push, lint, seed, start (+2 more)

### Community 31 - "Hướng dẫn Cài đặt & Đấu nối Google Sheets + Apps Script (100% Miễn phí)"
Cohesion: 0.22
Nodes (8): dependencies, exceptionLogging, oauthScopes, runtimeVersion, timeZone, webapp, access, executeAs

### Community 32 - "DomainError"
Cohesion: 0.52
Nodes (6): computeHmacHex_(), doGet(), doPost(), getTargetSpreadsheet_(), jsonOut_(), verifySignature_()

### Community 33 - "CSS Module Declarations"
Cohesion: 0.33
Nodes (6): Bước 1 — Chuẩn bị tài khoản Google của Trung tâm, Bước 2 — Triển khai Google Apps Script (Cửa ghi có khóa `LockService`), Bước 3 — Cấu hình Google Cloud (Đăng nhập OAuth & Đọc Sheets), Bước 4 — Nạp danh mục ban đầu vào Sheets, Bước 5 — Triển khai lên Vercel (hoặc Cloudflare Pages), Hướng dẫn Cài đặt & Đấu nối Google Sheets + Apps Script (100% Miễn phí)

### Community 34 - "createSheetsStore_"
Cohesion: 0.40
Nodes (5): 1. Phòng Tránh Hydration Mismatch (Server vs Client), 2. Loại Bỏ Request Waterfalls & Tối Ưu Data Fetching, 3. Tối Ưu Re-renders Trên Giao Diện Lịch & Ma Trận Phòng, 4. Tailwind CSS v4 Best Practices, Next.js 15 & React 19 Best Practices for CECICS

### Community 35 - "postcss.config.mjs"
Cohesion: 0.67
Nodes (3): createSheetsStore_(), getSheet_(), readTable_()

### Community 37 - "createSheetsStore_"
Cohesion: 0.67
Nodes (3): dynamic, GET(), generateExcelReportBuffer()

### Community 39 - "test_google_access.ts"
Cohesion: 0.67
Nodes (3): 1. Cấu Trúc Xác Thực 2 Chế Độ, 2. Các Lỗi Phổ Biến & Cách Khắc Phục, CECICS Authentication & Cookie Debugging Skill

## Knowledge Gaps
- **38 isolated node(s):** `{ GET, POST }`, `1. Nguyên Tắc 4 Tầng Tối Ưu`, `2. Lệnh CLI Thường Dùng`, `1. Ba Trụ Cột Tối Ưu Cốt Lõi`, `2. Các Lệnh CLI Quản Trị Thường Dùng` (+33 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 326 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **13 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `Next.js Environment Declarations` to `simulation_digest_cron.ts`, `Graphify RAG & AST Scripting`, `types.ts`, `SMTP & IMAP Mailbox Integration`, `DatabaseSnapshot`, `FullCalendar & Next.js Core Deps`, `NPM Lifecycle Scripts`, `Google Apps Script Manifest`, `Apps Script Webhook & HMAC`, `React 19 & Next.js Guidance`, `Outbox Email Dispatcher`, `Initial Sheets Table Setup`, `FullCalendar Core Plugin`, `main.js`?**
  _High betweenness centrality (0.057) - this node is a cross-community bridge._
- **Are the 5 inferred relationships involving `executeAction()` (e.g. with `dispatchLeastUsedEquipment()` and `.append()`) actually correct?**
  _`executeAction()` has 5 INFERRED edges - model-reasoned connections that need verification._
- **What connects `{ GET, POST }`, `1. Nguyên Tắc 4 Tầng Tối Ưu`, `2. Lệnh CLI Thường Dùng` to the rest of the system?**
  _38 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `lop-mo-phong/page.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.0598019801980198 - nodes in this community are weakly interconnected._
- **Why does `next` connect `Tailwind & Tooling Dependencies` to `lop-mo-phong/page.tsx`, `simulation_digest_cron.ts`, `createSheetsStore_`, `triggers.js`, `DatabaseSnapshot`, `types.ts`, `FullCalendar & Next.js Core Deps`, `Gas Build Scripts`, `Standard Operating Procedures (SOP)`, `IMAP Email Query Utilities`, `Google Calendar Sync Engine`, `Quy trình Vận hành Chuẩn (SOP) — CECICS Web App MVP`, `Initial Sheets Table Setup`, `FullCalendar Core Plugin`, `main.js`?**
  _High betweenness centrality (0.056) - this node is a cross-community bridge._
- **Should `llm_client.py` be split into smaller, more focused modules?**
  _Cohesion score 0.05333333333333334 - nodes in this community are weakly interconnected._
- **Why does `react` connect `lop-mo-phong/page.tsx` to `Graphify RAG & AST Scripting`, `types.ts`, `SMTP & IMAP Mailbox Integration`, `DatabaseSnapshot`, `Gas Build Scripts`, `Google Calendar Sync Engine`, `Initial Sheets Table Setup`, `main.js`?**
  _High betweenness centrality (0.036) - this node is a cross-community bridge._