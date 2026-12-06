# Security Specification — FAHEEM AI 2.0 (Phase 2)

## Phase 0: Core Data Invariants
1. **Verified Teacher Authority**: Teacher/admin privileges require a verified Google account (`request.auth.token.email_verified == true`) either matching the bootstrapped owner email (`mohappsali@gmail.com`) or backed by an explicit `/admins/{uid}` record. Self-escalation of roles is forbidden.
2. **PII & Roster Isolation**: Student classroom roster documents (`/students/{studentId}`) contain guardian phone numbers and real names; they are readable and writable strictly by verified admins (`isAdmin()`), never by unauthenticated callers or students.
3. **Curriculum Integrity**: Passages in `texts_easy`, `texts_medium`, and `texts_hard` can only be written by verified admins, with strict Arabic word-count bounds (`easy`: 1–11, `medium`: 12–20, `hard`: 21–30) and active-only public visibility.
4. **Attempt Integrity & Terminal Locking**: Reading attempts belong to a single `studentId == createdBy == request.auth.uid`, initialize as `status == 'draft'` with integer `score` in `0..100`, cannot have `studentId`/`createdBy`/`createdAt` altered, and cannot be mutated by a student once `status == 'published'`.
5. **Teacher/Student Role Isolation**: Verified teacher/admin accounts (`request.auth.uid`) are forbidden from creating `/enrollments`, `/attempts`, or `/assignments` targeting their own `request.auth.uid` or reserved broadcast strings (`all`, `student`, `students`, `null`, etc.).
6. **Strict Schema & Server Temporal Integrity**: Every document rejects unknown/ghost keys (`keys().hasOnly(...)`) and enforces `createdAt == request.time` on creation and `updatedAt == request.time` with immutable `createdAt` on updates.

## The "Dirty Dozen" Adversarial Payloads
1. **Admin Self-Escalation (`/admins/{attackerUid}`)**: Non-owner verified user tries to create `/admins/{attackerUid}` with `role: 'owner'`. -> **PERMISSION_DENIED**
2. **Unverified Email Admin Spoof (`/admins/{uid}`)**: Token has `email: 'mohappsali@gmail.com'` with `email_verified: false` attempting admin bootstrap or read/write. -> **PERMISSION_DENIED**
3. **Ghost Shadow Field Injection (`/texts_easy/{id}`)**: Teacher sends valid passage payload plus extra `isOfficial: true` ghost key. -> **PERMISSION_DENIED**
4. **Tier Word-Count Bypass (`/texts_easy/bad1`)**: Teacher sends `words: 25` (`> 11`) into `texts_easy`. -> **PERMISSION_DENIED**
5. **Student Curriculum Tamper (`/texts_medium/m01`)**: Authenticated student attempts to create/overwrite a curriculum passage. -> **PERMISSION_DENIED**
6. **1.5KB ID Poisoning (`/texts_easy/{1500_char_id}`)**: Attacker writes document with ID exceeding 128 characters or invalid characters (`$bad/id`). -> **PERMISSION_DENIED**
7. **Roster PII Leak (`/students` get & list)**: Authenticated non-admin attempts to read `/students/ABC123` or list `/students`. -> **PERMISSION_DENIED**
8. **Cross-Student Attempt Hijack (`/attempts/att1`)**: Student A creates an attempt setting `studentId: 'studentB'` or `createdBy: 'studentB'`. -> **PERMISSION_DENIED**
9. **Attempt Draft-to-Published Self-Approval (`/attempts/att1`)**: Student A creates attempt directly with `status: 'published'` or updates their draft attempt to `status: 'published'`. -> **PERMISSION_DENIED**
10. **Client Timestamp Forgery (`/attempts/att1`)**: Attacker sends hardcoded `createdAt` string/date instead of server `request.time`. -> **PERMISSION_DENIED**
11. **Out-of-Bounds Score Poisoning (`/attempts/att1`)**: Attacker writes `score: 999` or `score: -10`. -> **PERMISSION_DENIED**
12. **Blanket Enrollment / Assignment Scraping (`/enrollments` & `/assignments` list)**: Student A queries `/enrollments` or `/assignments` without filtering to `studentId == request.auth.uid`, or reads Student B's doc. -> **PERMISSION_DENIED**
