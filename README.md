# Kuta Learning

## Frontend applications

- Student app: `Frontend/front-ui`
- Content-manager admin app: `admin_ui/admin`

Each app is a separate Vite project with its own dependencies and build. From either
app directory, run `npm install` and `npm run dev`. The student app uses port 5173; the
admin app uses port 5174.

The student app's `VITE_ADMIN_APP_URL` setting points content-manager sign-ins to the
admin app. Both apps use `VITE_API_BASE_URL` for the backend API. For a deployed admin
app, include its origin in the backend's `CORS_ORIGINS` setting.

## National exam access

National exams can be configured as `FREE`, `PAID`, or `PREVIEW` (the first five
questions are available in preview mode). Pricing rules use one-time `perExamPrice`
and optional `shortNotesPrice` amounts. Students can view the effective access mode
and prices in `GET /api/national-exams/subjects/:subjectId/exams`, then request a
purchase with `POST /api/national-exams/:examId/purchases` and
`{ "includesShortNotes": true|false }`.

Purchase requests remain `PENDING` until payment is confirmed. No payment provider is
currently integrated; an authorized super admin can confirm a request through
`POST /api/super-admin/exam-purchases/:purchaseId/confirm`. Access is granted only
after confirmation.

School license batches can target one subject or all subjects for a grade, and set
`includeShortNotes` when generated. Redeeming a code unlocks the selected exam-year
range for one year from redemption.

Short notes can be linked to an aligned national-exam topic. Content managers load
available topics with `GET /api/short-notes/topics?subjectId=<id>&gradeLevel=<grade>`
and must provide the selected `topicId` when creating a note. After a student finishes
a topic-filtered question set, the authenticated student app should request matching
notes with `GET /api/short-notes/recommendations?topicId=<id>`. The filtered-question
flow does not persist completion on the server, so the app calls this after its own
completion state is reached. The response includes matching note summaries and an
`isAccessible` flag, allowing the app to open entitled notes or show the short-notes
purchase path.
