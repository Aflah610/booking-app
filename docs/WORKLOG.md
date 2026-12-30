# Work log (shared by Codex and Claude Code)

Newest first. One entry per finished piece of work: date, agent, what changed, what is live, what is open.
The website has its own log in the `mindlap-therapy` repo (`docs/WORKLOG.md`).

## 2026-12-30 · Claude Code · Package credits with no money left no longer pay for sessions (BK-00527)

- Report: ML-CL-00388, 4 sessions for 3,600 rupees; the second session took 0.4 credits worth 0 rupees plus 0.6 worth 540,
  leaving 2,160 instead of 1,800. The 0.4 came from another package with credits but no money left. That happens when
  dearer sessions take their full price (three at 1,200 use all 3,600 but only 3.6 credits).
- Now a paid package with no money left counts as used up: not spent, not shown as balance, not matched by the bookings
  filter "has package balance" (hasMoneyLeft in packages.repository.ts). Free packages (price 0) work as before.
- Migration 0060 corrects BK-00527 only, and only if its record is exactly as reported: 1 credit, 900 rupees, balance 1,800.
  It writes an audit row (correct_credit). Tests: packages.test.ts, "a package whose money is used up".
- OPEN: live data was not visible from here. Confirm ML-CL-00388 shows 1,800, and check whether other clients have a
  booking with a 0 rupee part from a used-up package; none were changed.

## 2026-12-30 · Claude Code · Team requests: links only after payment, CCD edit mobile, clients per psychologist, lead temperature

- Meeting links wait for payment (meetingLinkOpen in bookings/meeting.ts: paid or not_required). Cause: the Google event
  was made at booking time, so Google emailed the Meet invite, and reminders and /join never checked payment. Now an
  unpaid booking gets no calendar event; payment queues it (also "Mark as paid", which announces meeting_changed).
  /join and /manage say "Payment pending"; {{meeting_link}} is empty while unpaid; join-link reminders to the client are
  skipped. The booking page warns staff. The slot itself is still held in the app. Links already sent by Google before
  this change can't be taken back; their events are kept as they were.
- Edit client > Mobile number (clients.view + clients.contact: CCD, managers, admins): clients.changePhone. Refuses a
  number on another record, also in the Bin (merge instead). The audit log never holds the number.
- Clients page: a tab per psychologist with the number of current clients, plus Unassigned (clients.therapistCounts).
  Replaces the Psychologist dropdown in Filters.
- Leads: temperature Hot / Warm / Cold (lead.temperature, migration 0059): set on the lead, badge on board cards, column in
  the list, filter on both. Dragging a card keeps it.
- Migration 0059 also makes Ameen Dev past staff (off Availability and bookings). Undo: tick Current staff on his profile.
- Tests: unpaid-meeting-link, client-phone, lead-temperature.
- OPEN: check whether Ameen Dev has any upcoming sessions or assigned clients to hand over.

## 2026-12-03 · Claude Code · Audit fixes: safe deploys, records kept on delete, firm name, Next.js security

From the 3 Dec audit (Aflah approved the fixes).
- Next.js 16.4.1 -> 16.4.6 (advisories incl. HttpOnly cookie exposure and cross-client response injection on
  self-hosted); `npm audit --omit=dev` now 0. Dev-only cross-spawn fixed (4 moderate dev-tool advisories remain).
- Deploys: docker-entrypoint.sh exits when migrations fail (MIGRATIONS_OPTIONAL=true restores the old behaviour);
  /api/v1/health returns 503 "migrations pending" when the build's newest migration isn't applied
  (health.migrationsApplied); deploy/aws/deploy.sh tags the running image as mindlap-booking:previous, rolls back
  when the new one isn't healthy, and records the commit in /opt/mindlap/failed so it isn't rebuilt every 5 minutes
  (`deploy.sh --force` retries).
- Migration 0058: business name "My firm" -> "Mindlap", logo + brand colour #4A2E80 when unset, service
  "couple therapy" -> "Couple therapy"; client.anonymised_at; clients.delete overrides removed for non-admins.
- Deleting a client keeps the records (Aflah's choice): after 30 days in the Bin, or "Wipe details now", the client's
  name, phone (+99 placeholder), email and personal fields are wiped, booking form answers emptied, chats and leads
  removed; bookings, payments, packages, psychologist periods and case history stay. Managers lost clients.delete.
- Error alerts: instrumentation onRequestError + background worker failures email ADMIN_EMAILS (src/lib/error-alerts.ts,
  once per error per hour, 20/day, query strings dropped). Uptime: .github/workflows/uptime.yml every 15 min checks
  book.mindlap.in health, mindlap.in and the Worker; a failed run emails the repo owner.
- Login, forgot and reset password fields have aria-labels. Collect route reads WEBSITE_API_URL (defaults to the Worker).
- Test fix: bookings.list takes an optional `now`; the "upcoming, past and cancelled views" test passes its fixed date
  (it failed from 3 Dec 2026 once its December bookings were in the past).
- OPEN for Aflah: Lightsail restore test of the daily DB backup; staging environment; making this repo private needs
  a deploy key on the server first (deploy.sh fetches anonymously).

## 2026-11-29 · Claude Code · Therapist performance counts paid sessions only; follow-up Reschedule always works

- performance.repository sessionFacts: only paymentStatus paid / not_required and not note_waived not_paid (unpaid
  website attempts and unpaid desk bookings no longer inflate sessions and retention).
- Follow-up Reschedule: with a booked upcoming session it opens that booking to move (as before); with none it opens a
  small form to move the follow-up's suggested day and part of day (followUps.reschedule, posts "Rescheduled: ..."
  in the thread). Test in tests/follow-up-desk.test.ts.

## 2026-11-29 · Claude Code · Follow-ups: Reschedule button; list keeps its scroll

- Follow-up thread header: "Reschedule" between Update and Book session (bookings.reschedule): opens the booked
  session of this follow-up if still upcoming, else the client's next real upcoming booking, at /admin/bookings/<id>?move=1.
  Greyed out when there is none.
- Follow-ups list (KeepScroll.tsx): remembers its scroll position in sessionStorage, so opening a client no longer
  jumps the list back to the top.

## 2026-11-29 · Claude Code · End therapy with a reason; "Clients who stopped" in Therapist performance

- Client page (clients.view: admin, manager, CCD): "End therapy" with Why (Terminated / Client not responding /
  Client quit) and an optional note. clients.endTherapy closes the current client_therapist period with exit_reason
  and exit_note (migration 0057). "Previously" shows the ending.
- Reports > Therapist performance: "Clients who stopped" for the chosen period: per psychologist the count per reason
  and average sessions before stopping; per client sessions with that psychologist, last session, ended, reason.
  reports.therapyExits. Test in tests/reports.test.ts.

## 2026-11-29 · Claude Code · Reports > Incentives (admins)

- Aflah: from a psychologist's 4th session with the same client in a month, each session earns an incentive (count
  only, no amount). /admin/reports/incentives (accessRole admin only; tab hidden for others) with a month picker:
  per psychologist sessions held, clients, incentive sessions; per client sessions this month and which sessions
  (#n, date, booking ID). reports.incentiveSessions numbers held sessions per psychologist+client within the month
  (row_number), so a moved client starts at 1 with the new psychologist. Held = over, not cancelled/no-show, real
  payment rule, not note_waived not_paid. Test in tests/reports.test.ts.

## 2026-11-29 · Claude Code · A lead added by hand belongs to whoever added it

- Aflah: if Akhila adds a lead, it's Akhila's. leads.add passes addedBy; capture gives the new (or reopened) lead to the
  adder when they are active and on the lead team (inLeadTeam), otherwise round robin as before. WhatsApp leads
  unchanged. Test in tests/leads.test.ts.

## 2026-11-29 · Claude Code · CCD sell a package by QR while booking

- New booking > Payment > "Sell a package" now asks how they pay: "Payment QR for the package price" (default) or
  "Already paid" (old path). By QR: bookings.preparePackageSale sets booking.package_to_sell_id and amountPaise =
  package price (migration 0056), so the booking page QR and /pay page charge the package (pay page names it).
- On payment_success, container onEvent runs packagesRepo.sellBookedPackage: client_package with sessions-1 credits
  left, a credit_use of 1 credit for this booking, booking.package_sold_at set (idempotent). Test in packages.test.ts.
- Razorpay check (Aflah: international payments "sometimes" fail): last 30 days only one failed international card
  payment (customer cancelled Apple Pay, paid moments later); AU, DE and UK card payments captured. No ticket raised.

## 2026-11-29 · Claude Code · Booking page: Change psychologist (same time)

- Aflah: CCD were cancelling and rebooking to swap a psychologist. Booking page (upcoming, not started, with
  bookings.reschedule) has a "Change psychologist" card listing only people who offer the service and are free at that
  exact time (availability.slots excluding this booking). changePsychologistAction = bookings.reschedule with the same
  start and the new staffId, so payment and history move as with any reschedule.

## 2026-11-29 · Claude Code · Session number on bookings; session count when booking

- BookingDTO.sessionNo: which of the client's real sessions this is (cancelled/missed/unpaid-attempt/not_paid don't
  count; null for cancelled or missed bookings). Shown as "Session N" under the service in the Bookings list.
- New booking: the picked client (search or opened from their page) shows "N sessions done · M upcoming". Test added.

## 2026-11-29 · Claude Code · Pending notes: "psychologist has left" / "client didn't pay"; managers read case histories

- Pending case notes: two more choices. "Psychologist has left" and "Client didn't pay" set booking.note_waived
  (migration 0054, bookings.waiveNote; no status change) and drop the row. "Not paid" sessions don't count in sessions
  done. Past staff's sessions are left out of the list automatically. Test in tests/access.test.ts.
- Aflah: case histories visible to Akhila (manager). Migration 0055 sets manager casenotes.read_all on the live role
  (Roles & access); the code default for managers stays off.

## 2026-11-29 · Claude Code · CCD can open Pending case notes

- Aflah: coordinators mark sessions as "Not held". ccd default permissions gain casenotes.pending, and migration 0053
  sets it on the live role (Roles & access). The page lists sessions without a note, never note contents.

## 2026-11-29 · Claude Code · Pending case notes: "Not held" for sessions that didn't happen

- Each row on /admin/case-histories/pending has "Who missed it?" (client didn't come / psychologist couldn't attend)
  and "Not held": sessionNotHeldAction marks the booking no_show with that noShowBy, so it needs no note and leaves the
  list (pendingNotes only counts upcoming/completed). Booking access rules as for marking status elsewhere.

## 2026-11-29 · Claude Code · Search fixes found by testing every search box

- Tested Clients, Bookings, Case histories and the client picker with name, part name, case, client ID (ML-CL-00306,
  00306, 306), phone in four formats and email.
- Bookings had no search at all: added a box (searches all tabs) matching client name, email, phone (any format),
  client ID or booking ID (BK-00059 / 59, any prefix). bookings.repository searchWhere; IDs don't also match phones.
- Client picker (New booking, Register client) couldn't find a client by ID: clients.list matches client.number.
- Case histories: email added (client ID with zeros fixed earlier). Tests in tests/client-search.test.ts.

## 2026-11-28 · Claude Code · Case histories: search by client ID with leading zeros

- Searching "ML-CL-00725" or "00725" found nothing: the digits "00725" were compared with number::text "725".
  case-history list now matches number::text = String(Number(digits)) (as the Clients directory does). Test added.
  Note: the list still only holds people in treatment (paid/free session or clinical writing).

## 2026-11-28 · Claude Code · Follow-ups: filter by suggested date

- Follow-ups list (both the list page and an opened thread) has a date bar: Any date / Today / Next 7 days / Overdue,
  or a specific day (?when=today|week|overdue, ?on=YYYY-MM-DD; "today" in the firm's zone). Filtered lists sort by the
  soonest suggested day. Each row shows "for <day>" when a day was suggested. Repo list takes suggestedFrom/To. Test.

## 2026-11-28 · Claude Code · Follow-ups show the client's sessions done and session type

- Aflah: coordinators need to see whether it's Individual or Couple and the client's session count when arranging
  the next session. follow-up-desk columns gain sessionsDone (real held sessions, any psychologist) and lastService
  (service of the latest real session). Shown under each row in the Follow-ups list and as badges in the opened
  follow-up. Test added.

## 2026-11-20 · Claude Code · Merge joins two case histories when only one intake is written

- The first real merge was refused: the duplicate's case history had a session note but no intake. clients.merge now
  keeps the case history with the written intake and moves the other's session notes (renumbered after the kept
  ones), follow-up suggestions and edit requests onto it, then deletes the empty one. Two written intakes still
  refuse. Test extended.

## 2026-11-20 · Claude Code · Follow-ups for clients from before the app; merge duplicate client records

- A psychologist couldn't pick an assigned client in New follow-up because the client had no booking in the app
  (sessions before go-live). follow-up-desk clientsOf now also counts a psychologist's own assigned client with no
  real booking here at all; someone whose first session is still to come is still left out. Test added.
- Same person saved twice (booked with two mobile numbers): client edit page has "Merge with another record"
  (clients.delete: admin, manager). clients.merge moves bookings, credit purchases, packages, wallet, case history,
  psychologist periods, leads, chats and follow-ups onto the kept record; closes the moved open lead, follow-up or
  psychologist period where the kept one already has one; fills the kept record's blank details and notes the other
  mobile on it; bins the other record. Refuses if both case histories have content. Test added.

## 2026-11-19 · Claude Code · CCD can sell packages, also while booking

- New permission packages.sell ("Sell packages": sell a package / add wallet money; packages.manage still edits the
  catalogue). Default for ccd and manager; sellPackageAction/topUpWalletAction accept either; client Credits tab shows
  for either.
- New booking form: Payment choice (PaymentChoice.tsx): "Payment QR after booking" (default), "Use their package or
  wallet", or "Sell a package and pay with it" (package + how they paid). createBookingAction books, then sells and
  calls bookings.useCredit; if that step fails the booking stays and the booking page shows why.
- Fix: paying a desk booking with credit now announces payment_success, so the client's confirmation and the
  psychologist's notice (which wait for payment on desk bookings) go out. Test in tests/packages.test.ts.

## 2026-11-19 · Claude Code · Leads: coordinators' round robin, Online panel on the board, drag and drop

- Round robin team (leads.repository inLeadTeam): roles with leads.own PLUS every active Consultation Coordinator by
  designation (so Akhila, a manager, takes turns with Lumi). Offline or on leave = skipped; coming online picks up
  waiting leads. Migration 0052: role ccd gets leads.own and loses leads.all, so Lumi sees only her own leads/chats.
- Akhila (manager) starts on "My leads" on the board and "My chats" in Chats, with "Everyone" one click away.
  ?staff=all on the board, ?who=all in Chats.
- OnlinePanel.tsx on both board and list: your own switch (You're online / offline) and teammates' status; managers
  can switch others. Footer says who gets the next lead, or warns nobody is online.
- Board drag and drop (DragBoard.tsx, client): grip handle with pointer events (works on touch), floating card,
  highlighted target column, landing animation (.lead-landed in globals.css, reduced-motion respected). Dropping on
  Lost asks the reason. moveLeadAction -> leads.move (stage only; slides back on error). Test in tests/leads.test.ts.

## 2026-11-19 · Claude Code · Leads: coordinators' round robin, Online switch on the board, drag and drop

- Round robin team = roles with leads.own PLUS anyone with designation "Consultation Coordinator" (inLeadTeam in
  leads.repository), so Akhila (manager role) and Lumi (ccd) share leads in turn; Offline sends them to the other.
- Migration 0052: role_permission ccd leads.own = true, leads.all = false (each coordinator sees only their own leads
  and chats). Managers keep leads.all, but a manager in the lead team starts on "My leads" (board) / "My chats"
  (Chats tab, ?who=all for everyone). Board "Assigned to" select: "all" = Everyone.
- OnlinePanel.tsx (both layouts): a switch for yourself ("You're online, new leads come to you in turn"), the others'
  status (managers can set them), and who gets the next lead / "Nobody is online" warning.
- DragBoard.tsx: drag a card by its grip to another column (pointer events, works on touch), lifted card follows the
  pointer, target column highlights, card settles with .lead-landed animation (globals.css; off for reduced motion).
  Dropping on Lost asks for the reason. moveLeadAction -> leads.service.move (keeps follow-up date and notes).
  Fails slide back with the error.

## 2026-11-19 · Claude Code · Client contact details out of Google Calendar / Meet

- Aflah: the Meet "Information" tab showed the client's phone and email (from the calendar event description), which
  psychologists must not see. google.ts eventBody description is now only "Client: <name>" + "Booked through
  Mindlap." (no phone, email or staff notes).
- New calendar job action "refresh" (upsert with sendUpdates=none, via upsertEvent's new `silent` flag). Migration 0051
  widens the calendar_job_action check and queues a refresh for every upcoming session that has an event, so existing
  events lose the details without emailing clients. Note: if "invite clients" is on, the client's email still shows
  in the event's guest list.

## 2026-11-17 · Claude Code · Fathima to Past staff now

- Aflah: Fathima has left now (not after 22 Nov). Migration 0050 sets her staff record inactive (Past staff).
- BK-00061 (Sun 22 Nov 2026, 4:30 pm, paid) is still with her: Aflah's choice is that CCD calls the client and uses
  Reschedule (new psychologist and time; payment carries over). No agent change needed.

## 2026-11-17 · Claude Code · Cancelled times free at once; Fathima off the lists; Ashlin and Dilna on

- Bug (Aflah: a cancelled session's time didn't come back): bookings, holds and daily caps already ignored cancelled
  sessions, so the blocker was the copied Google busy times: a psychologist's calendar holds a copy of our own
  session (guest copy of the firm-calendar invite, or an event whose delete hasn't happened yet), and that copy kept
  the time closed after cancelling. availability.repository now skips calendar_busy rows that are one of our events
  (booking_calendar_event id) or sit exactly on a booking of the same person; calendar.service drops busy copies of
  an event as soon as it deletes it. Test in tests/calendar.test.ts.
- Migration 0049 (data): Fathima Sidhyc loses her services, weekly hours and date overrides (off the psychologist
  dropdowns, website and free times; BK-00061 on 22 Nov stays, staff record still current). Ashlin and Emtesan Dilna
  get Individual therapy (by name). They still have NO working hours: OPEN, waiting for Aflah.
- Website Worker: JSON replies sent with Cache-Control: no-store (website log).

## 2026-11-16 · Claude Code · Elizabeth Sara Joseph's staff record deleted

- Aflah: she has left. She had no bookings, clients or notes, so Staff > Delete staff member (not Past staff).
  Also removed from mindlap.in the same day (website log). Emtesan Dilna and Ashlin stay; still OPEN for them:
  services, working hours, WhatsApp numbers.

## 2026-11-16 · Claude Code · New psychologists sign in with @mindlap.in

- Emtesan Dilna, Elizabeth Sara Joseph and Ashlin couldn't sign in ("isn't set up as staff"): their staff records had
  personal emails but they used their new Workspace accounts. Staff emails changed to dilna@, elizabeth@ and
  ashlin@mindlap.in (Aflah confirmed). Still OPEN: services, working hours, WhatsApp numbers.

## 2026-11-15 · Claude Code · Session counts for CCD

- Aflah: CCD get asked how many sessions a client has had. Counts real sessions only (isConfirmedSession rule:
  paid, nothing to pay, or a desk booking; never failed/unpaid online attempts or released slots):
  - Client page header: "N sessions done · M upcoming", plus "K missed" when there are no-shows.
  - Clients list: "Bookings" column is now "Sessions" (done, and upcoming under it).
  - New booking client search: "N sessions done / M upcoming" instead of the raw booking count.
- clients.repository SESSION_DONE / SESSION_UPCOMING (alias b); list() and directory() return sessionsDone and
  sessionsUpcoming. The raw `bookings` count is kept for reports and existing callers.

## 2026-11-15 · Claude Code · Staff accounts for three new psychologists

- Added through Staff > Add a staff member (role and designation Psychologist, Asia/Kolkata): Emtesan Dilna,
  Elizabeth Sara Joseph, Ashlin. Names match what mindlap.in's Book Now buttons look up (book.js: dilna -> first
  name "emtesan"; elizabeth; ashlin). Sign-in emails are their own addresses (kept in the app only).
- OPEN: no services, working hours or WhatsApp numbers yet, so they can't be booked; waiting for Aflah. They set
  passwords with Forgot password.

## 2026-11-15 · Claude Code · Theresa moved to Past staff; Fathima after her last session

- Aflah: Theresa and Fathima have left. Theresa: Current staff switched off (Past staff), no upcoming sessions.
- Fathima: still Current on purpose. She takes her last paid session BK-00061 (Sun 22 Nov 2026, 4:30 pm IST, Aflah's
  choice). OPEN: switch her off (Staff > Fathima Sidhyc > Current staff) after 22 Nov.
- Both are already off mindlap.in (website log, same day).

## 2026-11-11 · Claude Code · Voice notes from Leads > Chats

- Chat page (/admin/leads/chats/[clientId]): "Record voice note" (VoiceNote.tsx). MediaRecorder records (WebM in
  Chrome), the browser decodes it and encodes MP3 mono 24 kHz 48 kbps with @breezystack/lamejs (new dependency,
  LGPL, loaded only on that button), preview, then POST /api/whatsapp/chat/[clientId]/voice (route handler, since
  server actions cap bodies at 1 MB). whatsappChat.replyVoice uploads to Meta /{phone}/media and sends type audio from
  the leads number; same 24h window and access rules as text; stored as kind audio with Meta's media id (plays back
  through /api/whatsapp/media). Max 5 minutes / 10 MB. Arrives as an audio clip, not a voice-note bubble (that needs
  OGG Opus, which Chrome can't record).
- next.config: Permissions-Policy allows microphone=(self) on /admin/leads/chats/* only; everywhere else unchanged.

## 2026-11-11 · Claude Code · Automatic welcome on the 774 leads number

- whatsappChat.receive: when someone messages 774 with no earlier message from them, or their last one was 24+ hours
  ago, the app replies by itself with WELCOME_TEXT (whatsapp-chat.dto.ts): welcome to Mindlap, coordinator will get
  back shortly, mindlap.in/book link. Free service reply inside the 24h window, no template. Stored as an outgoing
  message with no staff ("Automatic welcome" in the chat); it does not move the lead to Contacted. A refused send is
  kept as failed. A webhook Meta repeats does not send it twice. Tests in tests/whatsapp-chat.test.ts.

## 2026-11-11 · Claude Code · WhatsApp booking confirmation to clients; test client removed

- New Meta template booking_confirmed (Utility, en, on the 00282 "MindLap" WABA, APPROVED): "Hi {{1}}, your Mindlap
  session with {{2}} is booked for {{3}} at {{4}}. Booking ID: {{5}}. We will send you the join link before the
  session. Need help? Message our coordinator on WhatsApp: wa.me/918590991552".
- Live workflow "WhatsApp booking confirmation": Booking is made, straight away, client, params client_name / staff /
  date / time / booking_id.
- workflows.service: "booked" messages for an unpaid booking now wait for payment for the psychologist (as before) AND
  for the client on desk (CCD) bookings; they are queued on payment_success. Website bookings only announce "booked"
  once paid (or credit). Website bookings with online payment off are still confirmed straight away. Tests updated.
- Test client ML-CL-00370 (BK-00066/BK-00067) cancelled, binned and deleted for good at Aflah's request.

## 2026-11-11 · Claude Code · Lead page: no manual deal fields, no client record link

- Aflah: the "If converted, amount" and "what they bought" boxes are gone; a booking or payment on the app or website
  converts the lead and fills the deal in by itself (the sidebar "Deal" line still shows it). The update keeps any
  stored deal values instead of clearing them. The "Client record" link is removed too: CCD and managers do not see
  case histories.

## 2026-11-11 · Claude Code · Case histories list only paid clients

- Aflah: clients who haven't paid shouldn't show in Case histories. caseHistory list now needs a paid / not_required
  booking (not cancelled, slot kept) or clinical writing (notes, intake content, status past intake_pending). Dropped:
  "a psychologist is assigned" and "staff booking with no payment window" (unpaid CCD bookings). Test added.

## 2026-11-11 · Claude Code · No separate sales role: the CCD team works leads

- Aflah: no BDE/CCD split any more; a CCD team of three works leads together; Leads only for CCD, managers, admins.
  Roles & access: CCD now has leads.all (sees and reassigns every lead and chat). Psychologists none. Nobody has the
  BDE role, so new leads stay unassigned (no round robin) and the whole team sees them.
- Lumi (lumi@mindlap.in) already existed as "Lumi Maariya", CCD, current; left as is. Akhila stays Manager.

## 2026-11-11 · Claude Code · 774 leads chat confirmed working

- Live test by Aflah: messages to 774 create leads (board: 1 New lead, 1 Contacted) and show in Leads > Chats (2 chats),
  so the webhook path (Mindlap Messaging app, signature, leads number) works. A test from a number in the client Bin is
  hidden by design. Open: payment method on the Mind Lap messaging account; add BDE staff.

## 2026-11-11 · Claude Code · 774 connected as the leads number (no phone app)

- After Aflah deleted the WhatsApp Business app account for 774, Settings > WhatsApp > "Leads number without a phone
  app" succeeded: registered with Aflah's PIN, Mindlap Messaging subscribed to WABA 1670723201504753, leads number saved
  (phone id 1425373823995294). Leads menu now shows. Next: live message test both ways; payment method on Mind Lap.

## 2026-11-11 · Claude Code · Hours shown in AM/PM

- Aflah: CCD sees 24-hour times on staff hours. Browser time inputs follow the computer's locale, so they are replaced
  by components/TimeSelect (15-minute list labelled "9:00 AM", value still "HH:MM"; off-grid saved values kept).
  Used in HoursEditor (weekly hours) and the date-override form; override list text uses amPm(). Time off still uses
  datetime-local inputs.

## 2026-11-11 · Claude Code · Intake no longer stuck on "Intake pending"

- Cause: on intake step 6 the main button only saved; completing needed the small "Save and mark complete" button.
  Now saving step 6 calls caseHistory.completeIntakeIfReady (completes when complaints and primary diagnosis exist).
  Main button reads "Save and complete intake" while pending.
- Migration 0048 marks existing intake_pending records that already have complaints and a diagnosis as in_treatment
  (intake_completed_at = updated_at, by updated_by).

## 2026-11-11 · Claude Code · GET /api/v1/credits returns the client's name and email

- For the website's details step: a returning client (asked by their own OTP-verified number via the Worker) gets
  their saved name and email filled in. client is null for an unknown number.

## 2026-11-11 · Claude Code · Leads and Deals boards like the old Zoho CRM

- Aflah: leads should work like Zoho; Deals for website visitors who didn't pay. Choices: Zoho's exact lead stages,
  Deals = website only, board view.
- Lead stages: new (New lead), attempted, contacted, junk, lost, converted. follow_up removed (migration 0047 sets them
  to contacted; the follow-up date field stays). Open = new/attempted/contacted; closed = converted/lost/junk.
  lead_open_client_idx now excludes junk. A junk lead's number writing again stays junk (no new lead).
- /admin/leads is now a board (Board component) with search, owner and source filters; "List view" keeps the old
  lists (?layout=list). Header: Chats, Deals, List/Board view, New lead.
- /admin/leads/deals: website bookings (source web, not not_required). Paid = Closed won; a person's latest unpaid
  attempt with nothing paid since = Payment pending for 48 h (DEAL_PENDING_HOURS), then Closed lost. Derived, no
  table. BDEs see deals of their own leads' clients; managers/admins all. Cards link to the booking (bookings.all).
- Tests in tests/leads.test.ts (junk, board counts, website deal stages).

## 2026-11-11 · Claude Code · 774 connection paused by Aflah (one blocker left)

- Facebook OAuth redirect flow now works (code swap OK). Registration of 774 (phone id 1425373823995294, WABA
  1670723201504753) refused: "Cannot create certificate - This number is registered to an existing WhatsApp account"
  (code 100/2388001). Number at Meta: status PENDING, name_status PENDING_REVIEW, code_verification_status VERIFIED.
- Remaining step (Aflah, later): export needed chats, delete the WhatsApp (Business) account for 774 on the phone,
  wait ~5 min, then Settings > WhatsApp > "Leads number without a phone app" > Continue to Facebook again.
- Still open: payment method on the Mind Lap messaging account; one real message test after connecting.

## 2026-11-11 · Claude Code · Leads number (no phone app): standard Facebook OAuth redirect instead of the JS SDK

- FB.login (JS SDK) codes kept failing to swap: "Error validating verification code ... redirect_uri" (subcode 36008),
  also with an empty redirect_uri. "Continue as ..." skips embedded sign-up, so no session info either.
- Now Settings > WhatsApp > "Leads number without a phone app" is a plain form (WABA id, phone number id, PIN) whose
  action seals them with a state into an AES-GCM cookie (wa_connect, httpOnly, path /api/whatsapp/oauth/callback,
  10 min, key from AUTH_SECRET) and redirects to https://www.facebook.com/v21.0/dialog/oauth (client_id META_APP_ID,
  config_id META_ES_CONFIG_ID, response_type code). /api/whatsapp/oauth/callback checks admin + state, swaps the code
  WITH redirect_uri = AUTH_URL/api/whatsapp/oauth/callback, registers with the PIN, subscribes Mindlap Messaging, saves.
- Needs https://book.mindlap.in/api/whatsapp/oauth/callback in the Mindlap Messaging app's Valid OAuth Redirect URIs
  (Facebook Login for Business > Settings). ConnectWhatsApp "cloud" mode is now unused.

## 2026-11-11 · Claude Code · Leads number without a phone app connects through Meta sign-in

- Codex hit its usage limit while trying to reach the server. Server route avoided: META_APP_ID is Mindlap Messaging
  (1528505165963496), the app with the book.mindlap.in webhook, and WHATSAPP_APP_SECRET is its secret. So Settings >
  WhatsApp > "Leads number without a phone app" now uses Meta's embedded sign-up in "cloud" mode (no
  whatsapp_business_app_onboarding feature) plus a 6-digit PIN field. connect() exchanges the code for a Mindlap
  Messaging business token, registers the number with the PIN, then subscribes that app to the WABA. connectDirect
  (manual ids, server token, wrong app) removed. PIN is never stored.
- For 774: WABA 1670723201504753, phone number id 1425373823995294. Aflah chooses the PIN and signs in himself.
- Untested against real Meta until Aflah runs it; if Meta's window lists no existing number, the config id
  (META_ES_CONFIG_ID) may need to allow existing numbers.

## 2026-11-11 · Claude Code · 774 Meta setup progress (no code change)

- Update: mindlap-website now has Full access to Messaging account "Mind Lap" 1670723201504753 (774's WABA).
  774 phone number id: 1425373823995294. Still no payment method on that account.
- Webhook finding: app "Mindlap Messaging" (1528505165963496) has callback https://book.mindlap.in/api/whatsapp/webhook
  with "messages" subscribed. App "MindLap OTP" (2130581677532743) has NO callback. connectDirect subscribes the WABA
  to the app that owns WHATSAPP_ACCESS_TOKEN; if that token is the OTP app's (as noted 2026-10-27), 774's messages
  would go to an app with no webhook. Before connecting: subscribe WABA 1670723201504753 to Mindlap Messaging (a token
  of that app), or confirm which app the server token belongs to. WHATSAPP_APP_SECRET must be Mindlap Messaging's.
  Also check that Mindlap Messaging is published (unpublished apps receive only test webhooks).

- 774 is verified (status Pending) and has its own Messaging account "Mind Lap" (id 1670723201504753); display name
  "MindLap" in review at Meta. Duplicate unverified 774 entries were deleted (three).
- Blocking: system user mindlap-website (the server's WHATSAPP_ACCESS_TOKEN) has access only to the 00282 account, so
  the 774 phone number id is not visible to it yet. Aflah must assign the Mind Lap messaging account (and the 774
  WhatsApp account if listed) to mindlap-website with full control, and add a payment method to Mind Lap.
- Then: read the 774 phone number id, connect it in Settings > WhatsApp > "Leads number without a phone app" (WABA id,
  phone number id, PIN), check the webhook subscription, test one message both ways. Do NOT revoke or regenerate the
  mindlap-website token: OTP and reminders use it.

## 2026-11-09 · Claude Code · WhatsApp chat in Leads (774 moves off the phone)

- Aflah's decision: 774 leaves the WhatsApp Business app and goes fully on the Cloud API; leads and chat happen in the
  booking app like Zoho CRM. This replaces the Coexistence plan for 774 only. BDEs will be added later.
- New: migration 0046 whatsapp_message; features/whatsapp-chat; /admin/leads/chats (inbox) and /admin/leads/chats/[clientId]
  (thread, reply, auto refresh); /api/whatsapp/media/[id] (voice notes, photos, files fetched from Meta on open).
  Webhook stores incoming messages and delivery receipts for the leads number only.
- Access: leads.all (admin, manager) sees every chat, including clients who booked before and so have no lead; leads.own
  (BDE) only the chats of leads assigned to them. Unread clears for the owner, not when a manager looks in.
- Replies are free text within 24 h of the person's last message, otherwise refused with a message. First reply moves a
  new lead to contacted. A refused reply stays visible as Not sent.
- Settings > WhatsApp has "Leads number without a phone app": WABA id, phone number id, 6-digit PIN; registers the number
  and subscribes the app using WHATSAPP_ACCESS_TOKEN. PIN is not stored. Leads menu now also shows when the leads number
  is connected, even with no BDE.
- Open: finish 774 in WhatsApp Manager; give the token access to that WABA; billing on that WABA; templates for messaging
  after 24 h; sending photos or files from the app is not built; Google Sheets posting stays until LEADS_SHEET_KEY decided.

## 2026-11-05 · Claude Code · Psychologists are told only about paid sessions

- Aflah: a psychologist should be notified only after the booking is paid. Staff-recipient messages (email and
  WhatsApp, every trigger incl. reminders, moved, cancelled) now need paidSession(): payment paid or not_required and
  slot not released. Before, isConfirmedSession let unpaid CCD desk bookings through (e.g. BK-00039 awaiting QR).
- A desk booking fires "booked" at creation (client side); when its payment arrives (payment_success, source staff)
  the staff-recipient "booked" workflows are queued then. Reminders queued earlier send if paid by their time.
  Test in tests/invites.test.ts.

## 2026-11-05 · Claude Code · Akhila is a manager; managers may book

- Live data at Aflah's request: Akhila moved from CCD to Manager. Roles & access: Manager now also has
  bookings.create ("Book sessions for clients"), so Akhila (and Liba) can book, take payment and move sessions.

## 2026-11-05 · Claude Code · Psychologist WhatsApp on booking and on move

- Aflah: some psychologists say they get no WhatsApp reminder. Checked the run logs: every paid booking, web or CCD
  (e.g. BK-00030, BK-00035), queues client and psychologist reminders; due ones are Sent (Meta: 11 join messages
  delivered in 7 days, 82% read). Gaps were timing: most sessions are booked less than 24 h (often less than 3 h)
  ahead, so only the later reminders apply, and there was no WhatsApp at booking time (email only).
- Added live workflows (recipient staff, all services): "Psychologist: WhatsApp new booking" (trigger booked) and
  "Psychologist: WhatsApp session moved" (trigger rescheduled), both template session_reminder_day with
  staff, client_name, date, time, booking_id. Staff sends still need a confirmed session.

## 2026-11-05 · Claude Code · Follow-ups: a session that is over counts as seen

- Jasmin (and others) got an empty "New follow-up" client list: clientsOf required booking.status = 'completed', but
  staff almost never press Completed, so held sessions stay 'upcoming'. Now eligible = completed OR (upcoming and
  ends_at <= now), same as client status, performance and pending notes. Failed/released/unpaid web/no-show/
  cancelled stay excluded. Also eligible for a psychologist: their CURRENT client (open client_therapist) who had any
  held session or signed note with anyone (MCH clients, clients moved from a colleague). Codex's test updated (past-but-unmarked now counts) plus a new test. Picker wording changed.
- Live data: Nihla moved from BDE (Past) to CCD, designation Consultation Coordinator, current (Aflah's request).

## 2026-11-04 · Claude Code · Phone numbers: no more guessed country codes

- Aflah asked if client country codes were right. Live check of 317 clients: 17 are the deliberate +9100… MCH
  no-phone placeholders (fine); 34 others look wrong: +91 numbers with 11 digits, a leading 0 or a non-mobile start
  (several look like UAE 05… numbers saved under +91), and short "+7…", "+55…", "+56…" numbers that are Indian
  numbers a digit short. Cause: toE164 turned any unrecognised digit string into "+<digits>", and accepted any +91.
- toE164 now returns null for bare digits that are not 10 / 0+10 / 91+10, and for +91 that is not ten digits
  starting 6-9 (except the +9100 placeholder). Existing bad records are NOT changed; the list (client IDs only) was
  given to Aflah for CCD to correct by hand. Tests in tests/lib.test.ts.
- Also found: no client booking confirmation exists (email or WhatsApp); only reminders. Offered to Aflah.

## 2026-11-02 · Claude Code · At most 2 unpaid website checkouts per phone

- bookings.create (client mode, online payment): if the phone already has MAX_UNPAID_HOLDS (2) upcoming bookings
  with payment pending, slot not released and paymentDueAt still ahead, it throws conflict reason too_many_unpaid
  ("You already have bookings waiting for payment…"). Stops one OTP-verified number blocking a diary. Staff and
  paid/credit bookings unaffected. Worker conflict() treats too_many_unpaid as its own message, not "time taken".
- Correction to the review entry below: mindlap.in already sends HSTS/frame/nosniff headers (build_dist.py _headers).

## 2026-11-02 · Claude Code · Loophole review; client CSV export closed to CCD and sales

- /admin/export/clients needed only clients.contact, so CCD and BDE could download every client's phone and email
  by typing the URL (the button sits on Reports). Now also needs reports.view (admin, manager).
- Other findings reported to Aflah, not changed: CCD "Mark as paid" needs no proof; one OTP-verified number can start
  unlimited unpaid checkouts that each hold a slot for 10 minutes; OTP sends have no bot check (cost); mindlap.in sends
  no security headers; LEADS_SHEET_KEY still unset; Razorpay key secret should be regenerated (it was pasted in chat).

## 2026-11-02 · Claude Code · Admins can delete a staff member with no history

- Aflah: "Ameen Dev" was only a test psychologist; wanted it gone, not Past.
- Staff profile (admins only, not yourself): "Delete staff member", type their email to confirm. staff.remove deletes
  the row; set-up tables cascade (hours, services, calendar), but every history table (bookings, assignments, notes,
  follow-ups) has no cascade, so Postgres refuses (23503) and the app says to switch off Current staff instead.
  Audited (delete/staff with email). Tests in tests/staff-designation.test.ts.

## 2026-11-02 · Claude Code · Psychologist WhatsApp reminders live

- Aflah sent the psychologists' WhatsApp numbers; saved on the Staff profiles of Rashin, Christine, Fathima, Jasmin,
  Theresa and Ansha (numbers live only in the app, not here).
- Three new active workflows, recipient "staff", all services, reusing the APPROVED templates with the names swapped
  so it reads "Hi <psychologist>, your session with <client>…": "Psychologist: WhatsApp reminder 24 hours before"
  (session_reminder_day: staff, client_name, date, time, booking_id) and "… 3 hours / 30 minutes before (join link)"
  (session_reminder_join: staff, client_name, time, meeting_link, booking_id). Staff sends only for confirmed sessions.
- New-booking / moved / cancelled notices to psychologists stay email only: no approved template fits yet.
- Only bookings confirmed from now get them; reminders already queued before today are not back-filled.

## 2026-11-02 · Claude Code · Remove a staff double entry on a paid booking

- CCD sent a payment QR, the client paid through Razorpay, then CCD (page not refreshed) also clicked "Mark as paid".
  That saved a second staff payment, flagged needsRefund ("Refund this in Razorpay"), although no extra money moved.
- New: a flagged payment with source=staff now reads "Entered after the booking was already paid… double entry", and
  admins/managers (clients.delete) get "Remove this entry" (payments.removeStaffDuplicate, audited). Razorpay or
  website payments can never be removed this way; the booking stays paid. Test in tests/payments.test.ts.
- Aflah will brief CCD: after a QR/link payment the booking turns Paid by itself; Mark as paid is only for cash/transfer.

## 2026-11-02 · Claude Code · CCD may pick a client's first psychologist again

- Aflah: CCD booked a client and the profile said "No psychologist assigned" with no way for CCD to set it.
  Narrowed my 2026-10-28 change: choosing the FIRST psychologist is open to clients.view (CCD) again, on the client
  page and the Register form; CHANGING one still needs clients.reassign (admin + manager). Label now
  "Change a client's psychologist". Booking rule unchanged: desk bookings assign once paid (many tests rely on it;
  an attempt to assign at creation was reverted).

## 2026-11-02 · Claude Code · CCD payment QR opens Razorpay straight away

- Aflah chose "paying = agreeing": /pay/<id> (CollectPayment) no longer has the consent tick box. The Razorpay checkout
  opens by itself once checkout.js loads (once per visit); the Pay button stays for a retry. Above it:
  "By paying, you agree to the Terms & Conditions and Privacy Policy, and consent to therapy" with links.
  This replaces Codex's 2026-10-29 tick-box step on purpose (Aflah's decision); don't restore it.

## 2026-11-01 · Claude Code · staff WhatsApp number; WhatsApp workflows can go to the psychologist

- Migration 0045: staff.phone_e164. Staff profile (managers) has a "WhatsApp number" field (PhoneField, blank = none).
- WhatsApp workflow config gains `recipient` ("client" default | "staff"); form shows "Send to" for WhatsApp too.
  Staff sends need a confirmed session and a staff number; client sends still need the client's WhatsApp opt-in.
- Still to do before it sends: Meta utility templates for staff (new booking / reminders / moved / cancelled) on the
  OTP WABA, then WhatsApp workflows with recipient "staff" using them.

## 2026-11-01 · Claude Code · psychologist emails: new booking, reminders, moved, cancelled

- Aflah: psychologists should get a notice when booked plus the same reminders as clients. Created live in Workflows
  (recipient "The staff member booked", email; staff have no phone, so no WhatsApp): "Psychologist: new booking",
  reminders 24 h / 3 h (join link) / 30 min (join link), "session moved", "session cancelled". No client phone in them.
  (A first attempt briefly saved the client "Booking confirmation" preset for ~2 min; it was edited into the
  psychologist version.)
- Code: workflows compose() skips staff-recipient emails when the booking is not a confirmed session
  (isConfirmedSession), so the automatic cancel of an unpaid online attempt doesn't email the psychologist.
  BookingContextDTO gains paymentStatus, source, slotReleased.

## 2026-11-01 · Claude Code · phone layout for the psychologist's pages

- Aflah: one psychologist works only from a phone. Under md (768px):
  - Shell: the sideways-scrolling nav strip is gone; a "☰ Menu" button (MobileMenu, closes on navigation, shows the
    unread total) opens every page as a list. Desktop sidebar unchanged (same `links` list).
  - `.table-stack` (globals.css): under 640px rows become cards with labelled cells (data-label). Used by
    BookingsTable (Today, Bookings, client page), Clients/My clients and Case histories lists. `.tabs` scroll sideways.
  - Today: the three counters sit in one compact row. Calendar: phones get the week as a day-by-day list.
- Checked with a 390px preview frame (page HTML in a srcdoc iframe; the app sends X-Frame-Options).

## 2026-11-01 · Claude Code · "Complete intake" on the case page

- Rashin reported a filled case history still showing Intake pending. Cause: completion only happened from the intake
  wizard's step 6 ("intent=complete"); psychologists who edit section by section never see that button.
  Case page now shows an amber box while the intake is pending (for anyone who can write it): what is missing
  (complaints / primary diagnosis) or a "Complete intake" button (completeIntakeAction -> caseHistory.completeIntake).
  No data changed; e.g. ML-CL-00304 has complaints and diagnosis text "pending", so Rashin can complete it himself.

## 2026-11-01 · Claude Code · reschedule: pick any date

- Booking page move panel: a date field (AutoSubmitForm, min today) above the times, next to the day arrows.
  Reschedule on a session that has already started opens on today instead of the past day.

## 2026-11-01 · Claude Code · client Bin (30-day restore) and edit requests drop off after 30 days

- Migration 0044: client.deleted_at, client.deleted_by. "Delete client" now moves the client to the Bin
  (clients.service remove -> repo.bin): hidden from findById, Clients list/directory (registeredClientWhere),
  bookings list, case history list, pending case notes and follow-up client picker. Upcoming confirmed sessions
  still block it. /admin/clients/bin (clients.delete) lists the Bin with Restore and Delete for good (purge = the old
  hard delete). The background worker runs clients.emptyBin() every tick: Bin entries older than 30 days are
  deleted for good. A binned client who books again with the same phone comes back (upsertClient clears deleted_at).
  Bookings get() and reports still include binned clients' bookings until they are deleted for good.
- Case edit requests page: approved/rejected/used/expired requests older than 30 days after the decision are hidden
  (rows kept). Pending ones always show.

## 2026-11-01 · Claude Code · "Delete" link on the client page

- Client page: next to Edit, a red "Delete" link (clients.delete) jumps to the Delete client box (#delete) on the edit page.

## 2026-11-01 · Claude Code · admin deletes case history; delete client past failed attempts; reschedule after start

- New permission `casehistory.delete` (admin only by default): case history page has a red "Delete case history"
  box (type the client ID). caseHistory.removeRecord deletes the case_history row (intake, notes, addenda, edit
  requests, follow-ups cascade); client and bookings stay. Audit: entity case_history, client id only.
- Delete client: unpaid/failed online attempts no longer block it; only confirmed upcoming sessions do.
- Reschedule: staff can move a confirmed "upcoming" booking even after its start (missed session not yet marked);
  clients still only before the start. Booking page shows Reschedule for any confirmed upcoming booking.

## 2026-10-31 · Claude Code · 774 removed from Zoho CRM; server lead-sheet settings half done

- Aflah deleted +91 75940 00774 from Zoho CRM WhatsApp (Business Messaging > WhatsApp > MindLap); confirmed gone.
  Zoho CRM no longer receives 774 chats. Old CRM leads untouched.
- Server /opt/mindlap/app.env: LEADS_SHEET_URL added; LEADS_SHEET_KEY line is empty/missing (Aflah stopped), so
  forwarding stays off. App not restarted for it. A stray container aws-app-1 (compose run from
  src/deploy/aws without -p mindlap) was created and removed again. Restart command is
  `cd /opt/mindlap/src/deploy/aws && sudo docker compose -p mindlap up -d --force-recreate app`.
- Lightsail firewall: "Allow Lightsail browser SSH" ticked on the SSH rule.

## 2026-10-31 · Claude Code · lead sheets script deployed

- Apps Script "Mindlap lead files" set up (triggers on Master + both BDE files) and deployed as a web app
  (execute as aflahkt610@gmail.com, access Anyone, key-protected): wrong key answers {"ok":false,"error":"forbidden"}.
- Server still needs LEADS_SHEET_URL = https://script.google.com/macros/s/AKfycbz8tF5Q2ufQvnoUCzwnnNoyAqyiY3Hf1m1w6A9n7S83MXeYf_oMYh6supxncIxF7iq5bw/exec
  and LEADS_SHEET_KEY = the KEY script property (Apps Script > Project Settings > Script properties; not in this repo),
  in /opt/mindlap/app.env, then restart the app. Claude's SSH is blocked.

## 2026-10-31 · Claude Code · lead management moves to Google Sheets (Master + BDE 1 + BDE 2)

- Aflah: 774 leads go to three Google Sheets files (owner aflahkt610@gmail.com): "Leads – Master" (all leads),
  "Leads – BDE 1", "Leads – BDE 2", split 50/50 in turn. Zoho CRM's 774 WhatsApp link: Aflah disconnects it himself.
- docs/leads-sheets.gs: Apps Script for the Master file (setup, doPost web app, installable onEdit triggers): assigns
  Lead ID + next BDE, copies the row to that BDE file, syncs BDE Status/Last call/Next follow-up/Notes back to Master,
  skips a phone with an open lead. Also handles leads typed into Master by hand.
- Booking app: WhatsApp webhook also posts each incoming 774 message to the sheet (features/leads/leads-sheet.ts)
  when LEADS_SHEET_URL + LEADS_SHEET_KEY are set (not set yet). incomingMessages now carries the message text.
- Open: Aflah pastes the script and deploys the web app; set the two env vars on the server (SSH from Claude's
  machine is blocked); 774 still needs Zoho to release it and Coexistence before any webhook arrives.

## 2026-10-31 · Claude Code · client page: psychologists see Upcoming bookings only

- /admin/clients/[id] Bookings tab: non-front-desk viewers get only the Upcoming sub-tab (Past and Cancelled hidden,
  ?bookings=past|cancelled falls back to upcoming). Front desk unchanged.

## 2026-10-31 · Claude Code · Delete client now includes bookings and payments

- Aflah: admins and managers (clients.delete, unchanged) can delete a client even with bookings/payments.
  clients.repository `remove` (one transaction): credit_use on the client's packages/wallet, then their bookings
  (cascades payments, credit uses, calendar events/jobs, notifications, workflow runs; lead/note/follow-up links
  set null), then credit_purchase, then the client (cascades packages, wallet, periods, case history, notes, leads,
  follow-ups). Refused while any upcoming, unreleased session exists: cancel those first so calendar/messages are
  handled. Audit details: client number + counts of bookings and payments. `deletionCounts` replaces
  `bookingAndPaymentCounts`. Deleted payments vanish from reports.

## 2026-10-31 · Claude Code · ₹1 test service switched off

- Aflah: remove the test. "Test session (₹1)" set to not Bookable (kept, not deleted); gone from mindlap.in.
  Still ticked on Rashin's services list (harmless while not bookable). Ameen Dev keeps his test hours.

## 2026-10-31 · Claude Code · ₹1 test service on the website (Aflah asked)

- Service "Test session (₹1)" (15 min, online with Meet, ₹1) created live via the admin UI. Now offered by
  Rashin only (Aflah's choice; moved off Ameen Dev, who still has test hours 09:00-17:00 every day). It shows in the mindlap.in booking
  flow; anyone could book it for ₹1. Untick Bookable on the service (or delete it) when testing is done.
- 80fd204 (follow-up search) first failed CI on an old test expecting the bare name; fixed in b609c39, CI green.

## 2026-10-31 · Claude Code · search in the follow-up client picker

- /admin/follow-ups/new: the Client dropdown is now `ClientPicker` (src/components/ClientPicker.tsx): a search box
  (name or client ID, plus phone for roles with clients.contact) over a filtered list. clientsOf also returns `number`.
  Same clients as before (Codex's completed-sessions rule); no server-side change to who is listed.

## 2026-10-31 · Claude Code · "Concluded" now reads "Termination"

- Aflah: rename Concluded to Termination. Labels only (case histories tab, case status label, client status,
  therapist report KPI and explanations). Stored value stays `concluded`; no migration.

## 2026-10-29 - Codex - CCD checkout consent and input validation

- Preserved the normal checkout terms/privacy and therapy consent step on the new QR payment page.
  Client must tick consent before opening payment; skipping OTP does not skip consent.
- Collection UI/server API boundaries use Zod, including null/invalid JSON and signed provider fields.
  No payment/capability rules changed. PR #19 merged as a97b890; Worker hardening 3b84bfa is deployed
  as 48df288a-e819-4108-8d4f-cff4d9bc84e7. All 561 feature-suite tests passed; PR #19 full CI passed.
  The hardened route boundary and CCD/therapist screens pass all 21 focused integration tests.
- This small follow-up is not live yet; validating before release. No live client records changed.

## 2026-10-29 - Codex - CCD-assisted booking, follow-up classification and payment QR

- Aflah confirmed either condition is enough: matching an established client's normalised number OR CCD
  ticking Follow-up. Extended the existing authenticated New booking form, without client OTP. One phone
  reuses one client record; a failed-only web contact is not an established client. Migration 0043 adds
  classification/provenance for new visits; rescheduling preserves it. Old visits are not reclassified.
- The follow-up label does not mark paid/completed or loosen completed-session eligibility in Follow-ups.
- Future pending staff bookings show a locally generated downloadable QR plus Copy link/Share only to
  bookings.create users. /pay/<id> carries a payment-only token bound to booking, balance and expiry
  (24 hours or session start). No phone/contact data in the URL, account login or manage capability.
  Move/cancel/balance changes invalidate the old payment link. Paid/free/fully credited visits have no QR.
- Public payment page matches the neutral booking journey. It proxies to the existing Worker/Razorpay;
  signature/capture checks and webhook reporting update the booking automatically. The Worker validates
  tokens server-to-server and reuses one stored Razorpay order per booking/balance across tabs/refreshes.
  No new provider credentials or changes to public OTP. No live payments, messages or client records used.
- Six real-Postgres classification/token tests and all 14 therapist/CCD route/render tests pass. Worker
  compatibility/security suite passes all 22 tests. Lint/type checks passed; build/full suite finishing.
  Not live yet. Worker support committed separately in mindlap-therapy as 6b0da7b; deploy in progress.

## 2026-10-29 - Codex - Completed intake approvals and completed-session follow-ups

- Aflah approved manager approval followed by correction by the psychologist. Completed intakes now lock
  direct edits for ordinary psychologists. A request identifies one section plus an administrative reason;
  managers/admins review it in /admin/case-edit-requests. Admins see decisions too. Managers receive no clinical
  fields or previous clinical values. A psychologist sees only their own requests.
- Approval permits one save within 24 hours, bound to requester and intake revision. Reassignment invalidates
  it even if the client later returns to that psychologist. Grant consumption, private old field values,
  clinical update and audit commit atomically. Initial drafting, new session notes, signed-note addenda and
  explicit clinical-admin oversight retain existing rules. Additive migration 0042 creates requests/revisions.
- Aflah also reported failed attempts in the follow-up client picker. Eligibility now requires an explicitly
  completed, unreleased, non-failed session with the selected psychologist; merely reaching the start time
  no longer counts. Signed past notes without a booking preserve MCH legacy-session eligibility. Draft/future
  notes and booking-linked notes cannot bypass booking eligibility. Applied to picker and submission for all
  roles, including managers/CCD. Existing historical follow-up threads are retained.
- Focused real-Postgres service and route/render tests pass, including reuse, expiry, reassignment/back,
  concurrent requests/decisions/saves, rollback, role privacy and failed/incomplete follow-up attempts.
  Lint, TypeScript and production build pass locally. GitHub full test/build/audit and Docker checks passed
  on 6b3c7cc. PR #18 merged as b167e92. Main is queued for the normal CI-gated five-minute server deploy;
  live UI revision is not yet verified. Public booking health check is OK. All 554 local tests in 51 files passed.

## 2026-10-29 - Codex - Calendar paid-only for every role

- Aflah reported an unpaid attempt appearing on the calendar and requested paid clients only. Read-only live
  check confirmed BK-00019 is payment-failed; by the time of inspection it had left the calendar after release.
  Admin/manager/CCD calendar queries previously included unpaid holds while still occupying a slot.
- Calendar now queries paymentStatus=paid before the 500-row limit for every role, keeps the existing own-diary
  scope for psychologists, and excludes cancelled/released paid visits. Fully credit-covered sessions remain
  because the booking engine marks those paid. No free/not_required or partly covered pending visits are shown.
- No records deleted or payment states changed in production. Unpaid attempts remain in Bookings for recovery.
  Added real-Postgres route/render coverage for all four diary roles and payment/cancellation/release cases.
- All 11 workspace route/render tests pass, including paid-only checks for all four diary roles.
  All 543 tests in 50 files pass; lint, TypeScript and production build pass. PR #17 passed GitHub
  check and Docker CI and merged as 6c31855. Queued for the normal CI-gated five-minute server deploy;
  new paid-only subtitle/filter not yet verified live. Live precheck already showed only the paid booking
  after the failed hold expired; the new query prevents unpaid holds appearing before expiry too.

## 2026-10-29 - Codex - Availability belongs to managers and CCD

- Aflah changed the policy: psychologists no longer control availability, including their own. New
  availability.manage permission defaults to managers, CCD and admins. No database migration required.
- Sidebar availability leads to a therapist picker at /admin/availability. All five schedule actions
  require that permission: weekly hours, add/remove time off, and add/remove date overrides. A psychologist's
  direct own-profile URL no longer exposes availability. Existing booking/calendar views stay available.
- CCD can manage therapist schedules without gaining staff profile, role, price, Google connection or
  performance-report controls. Staff/profile and calendar connection permissions remain separate.
- Aflah explicitly approved the separate Google restriction after automatic review requested clarification.
  Google connect/callback/options/sync/disconnect now require staff.manage, including self-service URLs.
  Callback permission is rechecked before accepting a consent code. No stored Google connections are revoked.
- Added real-PostgreSQL route/action regressions covering therapist refusal and actual manager/CCD/admin
  schedule writes. Availability-only revision passed all 538 tests. Approved Google guards pass the focused
  10-test workspace suite. Reconciled Claude's newer confirmed-session, follow-up, reschedule and calendar-picker
  work from b0e5f07; both new permissions are retained. Fresh merged integration run: 28/28 tests passed.
- Combined lint/type checks and GitHub full test/build plus Docker CI passed on 07387c5. PR #16 merged as
  2c93661. Main is queued for the normal CI-gated five-minute server deployment; live UI revision is not yet
  verified. No stored Google connections, live schedules, bookings or client data changed.

## 2026-10-29 · Claude Code · "Change psychologist" button on the client page

- The existing Reassign link (clients.reassign: admin + manager) was easy to miss: now a "Change psychologist"
  button, with a note that already-booked sessions stay with the current psychologist (use Reschedule to move them).
  Behaviour unchanged: reason required, history kept, open follow-ups move to the new psychologist.

## 2026-10-29 · Claude Code · Calendar picker lists psychologists only

- Psychologists already see only their own diary (staffFilter = me.id, no picker). For admin/manager/CCD the
  picker now lists current psychologists (roles with casenotes.write) plus anyone with a session that week;
  "Everyone" renamed "All psychologists". No data change.

## 2026-10-29 · Claude Code · follow-ups only for clients the psychologist has actually seen

- Aflah's therapist workflow: see the booking, take the session, write the case history, send CCD the follow-up.
  follow-up-desk.repository `clientsOf` (the psychologist's client picker and the request permission check) now
  means: a booking with them that has started, not cancelled/no-show/released/failed/unpaid-online, or a session
  note they wrote (MCH history). Previously: any booking at all, or currently assigned. Coordinators unchanged.
- Test in tests/follow-up-desk.test.ts.

## 2026-10-29 · Claude Code · psychologists see only confirmed sessions

- Aflah: therapists should only see paid bookings, never failed ones. bookings.list gets `confirmedOnly`
  (rule in bookings.dto `isConfirmedSession`: not slot-released, not failed, and not pending unless the desk booked it).
  Used for non-front-desk viewers on Today, Bookings, Calendar and the client page's booking history; the booking
  detail page 404s for them on an unconfirmed booking. Desk bookings awaiting payment still show (real sessions).
- Contact details: re-checked after Codex's #15 (withoutContact); psychologists see no client phone or email.
- Test: tests/confirmed-sessions.test.ts.

## 2026-10-29 · Claude Code · Reschedule for admin, manager and CCD

- New permission `bookings.reschedule` ("Reschedule bookings"): admin, manager and CCD by default; psychologists
  and BDE not. The booking page's Reschedule button and rescheduleBookingAction use it (was bookings.create, which
  managers lack). Cancelling and payments still need bookings.create (CCD/admin). Test in tests/access.test.ts.

## 2026-10-29 - Codex - Therapist-only workspace privacy review

- Aflah requested therapists see only their own work/details. Existing direct booking/staff/client/report guards,
  diary staff-ID enforcement, clinical ownership and follow-up ownership were reviewed.
- Fixed Today fetching/displaying firm totals for therapists, staff names in diary filters, shared-client booking
  histories exposing other therapists' sessions/Meet links, and own-performance pages/CSV leaking client phones.
- Own-client directory counts only the viewer's bookings. Contact-restricted directory searches no longer match
  hidden phone/email. Credit tabs and editable package/wallet forms require packages.manage, including direct URLs.
- Verified live Roles & access: Psychologist has only clients.own, followups.own and casenotes.write enabled.
  Kept configured role permissions and admins' wider access. No live account roles, clients, bookings or data changed.
- Seven new real-PostgreSQL route/render regressions cover isolation, direct URLs/actions, hidden contacts and
  retained admin access. All 536 tests in 49 files pass; lint, typecheck and production build pass.
  PR #15 passed GitHub check and Docker CI and merged as b2ae184. Main is queued for the normal CI-gated
  five-minute server deployment; exact live UI revision is not yet verified. The wider website audit remains
  unfinished in the website repo.

## 2026-10-29 - Codex - Shared calendar warning on booking details

- Aflah reported therapists being told to connect Google despite using the admin's shared calendar.
  Booking details now resolve the therapist calendar first, then the configured firm calendar, matching
  Meet creation. Missing/disabled/error warnings describe the effective calendar, not the therapist.
- Released payment attempts say no meeting link is being prepared, rather than displaying a misleading
  calendar warning. No calendar settings, payments, bookings or client data changed.
- Lint, TypeScript and production build pass. All 529 tests in 48 files pass against isolated local
  PostgreSQL. PR #14 passed GitHub check and Docker CI and merged as 61ed3fa.
  Main is queued for its normal CI-gated five-minute server deployment; live UI revision is not yet verified.

## 2026-10-28 - Codex - All nine booking checkup bugs fixed and merged

- Aflah requested FIX THE 9 BUGS. PRs #11, #12 and #13 were created as drafts, passed their GitHub checks,
  then merged in dependency order. Functional merge revision: 50535d4; tested final repair head: 3be4c0c.
- F1/F2/F8: full positive known balance required; receipt/booking/assignment/audit settle atomically;
  retry repairs an old pending settlement without accepting an old underpaid receipt; Unix-second paidAt parsing.
- F3/F5/F9: payment deadlines and release state survive moves; receipts follow current visits and legacy
  receipts remain visible in current detail/export; original signed join links follow same-client move chains.
- F4/F7: attendance corrections reclaim returned package/wallet allocations or fail atomically when spent;
  expired unrefunded credits are not debited again. Failed/released online attempts cannot receive session notes.
- F6: ordered scheduling locks cover repeat buffer and staff/service daily-cap checks for bookings, holds,
  reschedules, recovery and late-payment slot restoration. Four real concurrent-request regressions pass.
- Local PostgreSQL: 529/529 tests in 48 files. Fixed settings leakage in test reset (daily caps/online payments);
  focused clinical/public-API rerun 28/28. Final GitHub CI (Postgres 16) passed all tests, lint, types, build, audit;
  Docker also passed. Local build and production audit pass with zero vulnerabilities. Test PostgreSQL stopped.
- Main uses its normal CI-gated five-minute deploy timer. Live health returned ok and unauthenticated bookings
  returned 401. SSH to the existing server still times out, so exact deployed revision is not directly verified.
  No live client/booking/payment/clinical records changed, no migration and no real payment/message created.
- OTP migration stays deferred; Aflah chose the existing OTP WhatsApp number as the single sender. Immediate
  confirmation/change/cancel workflows and other configuration gaps are outside this nine-bug repair.

## 2026-10-28 - Codex - Reschedules, receipts, meeting links and booking races (F3, F5, F6, F9), not live yet

- Rescheduling retains online payment/recovery deadlines and released-slot state; receipts follow the current
  visit. Existing receipts on older visits remain visible in the current detail and one CSV row. Payment retries
  addressed to an old visit resolve the current visit, with lineage/ownership checks and a stale-move retry guard.
- Original signed meeting links follow multiple moves, but refuse cross-client history and reject a child URL
  carrying only its predecessor's token. Final cancellation remains cancelled.
- Booking/hold/reschedule/reclaim/payment recovery now recheck buffers and firm/service daily caps after ordered
  advisory locks. Service caps also serialise writes for different psychologists. No schema migration required.
- Final local PostgreSQL suite: 48 files, 529/529 tests passed, including four actual concurrent-request
  regressions. Typecheck, lint, production build and production dependency audit pass (zero vulnerabilities).
  Fixed cross-suite test leakage of staff_max_per_day and online_payment; old underpaid receipts cannot be settled by retrying a larger payload.
- All nine F1-F9 repairs are implemented and committed in three focused changes. Draft PRs #11, #12 and #13 are published. #11/#12 pass GitHub CI; #13 revealed the existing online-payment
  fixture leakage and is being rerun with that reset fixed. Not live yet. No production client data or settings changed.
  OTP migration remains deferred; the single existing OTP WhatsApp sender remains the chosen configuration.

## 2026-10-28 - Codex - Attendance credits and clinical-note eligibility (F4, F7), not live yet

- Correcting a staff no-show reclaims its returned package/wallet credit inside the attendance transaction.
  Repeated corrections do not debit twice; already-spent refunded balances refuse the correction atomically.
  Expired balances that were never restored are not debited again.
- Pending/failed online checkouts and released slots cannot appear in noteable/pending-note lists or accept
  a direct linked clinical note. Staff-created unpaid appointments remain eligible.
- Focused real-Postgres regressions for packages and case history passed. Added an expired-package correction
  regression to the final full run, currently running. No production clients, balances or notes modified.

## 2026-10-28 - Codex - Payment reliability fixes (F1, F2, F8), not live yet

- Zero-value paid receipts and partial manual settlements are refused; a discount note no longer marks an underpaid
  booking fully paid. Full known balance is required. Failed attempts can still record zero without granting payment.
- Receipt, booking settlement, initial assignment and audit now share a Postgres transaction. Retried old receipts
  reconcile a pending booking instead of silently skipping settlement. Numeric paidAt values mean Unix seconds.
- Real local PostgreSQL 18 is running on loopback 55433 with synthetic test data only. Regression tests include an
  actual failing database trigger proving receipt rollback, recovery of an old receipt, and Unix-second parsing.
  Initial suite: 19/20 passed; fixed the recovered receipt's duplicate flag; full integration run currently running.
  Lint and typecheck pass. No production data touched; remaining six audit bugs are next on the same repair task.

## 2026-10-28 - Codex - Temporary Rs 1 prices removed; originals verified live

- Aflah explicitly asked to remove Rs 1 testing prices and restore the real prices. Saved through live admin UI:
  Individual therapy ec04ab46-9f5f-4d7c-b899-8e13d875c229 = Rs 1000; couple therapy
  afbe25e7-5071-4d1d-b427-6bccae8107e6 = Rs 1500; Rashin 23926164-1d05-45eb-a4d7-554b7db77ec9
  explicit Individual therapy override = Rs 1000 (not blank). His couple override remains blank/inherited.
- Public Worker catalogue independently returns 1000/1500 for both base prices and Rashin, with all six normal
  4/8/12-session package options restored. Package prices, duration and buffers unchanged; no bookings or charges.
- First individual-service save hit the app error page and did not persist. Reloaded, verified still Rs 1,
  retried from fresh page, then Saved and new paise value verified. Other saves succeeded normally.
- No functional bug fixes in this task. All nine checkup findings remain open; explained with hypothetical
  everyday examples, distinguishing reproduced defects from code-traced concurrency/reporting risks.

## 2026-10-28 · Claude Code · only admins and managers assign a client's psychologist

- Aflah: assigning or reassigning the psychologist is for admin and manager only, as its own permission.
  `clients.reassign` ("Assign and change a client's psychologist", admin + manager by default) now covers the first
  assignment too: assignTherapistAction requires it, the client page shows the Assign/Reassign box only with it
  (others see "Only admins and managers can..."), and the Register client form's Psychologist field shows and
  applies only with it. CCD can no longer pick the first psychologist. Bookings still record their own psychologist.

## 2026-10-28 · Claude Code · delete client, and "Past" staff instead of "Inactive"

- New permission `clients.delete` (admin and manager by default; editable in Roles & access).
  Client edit page has a "Delete client" box: type the client ID (ML-CL-NNNNN) to confirm.
  Deletes the client with their psychologist periods, case history, notes, leads, credits and follow-ups (cascade).
  Refused when the client has any booking or payment, because those are money/session records.
  The audit row keeps the client number only. clients.service `remove`, repository `bookingAndPaymentCounts` / `remove`.
- Staff wording: Active/Inactive is now Current/Past (staff list badge and filter, profile switch "Current staff").
  Past staff sort to the bottom. "Former" badges and filter groups on Clients and Case histories now say "Past".
  Same `active` column; admins and managers (staff.manage) could already switch it.
- Anasooya left: website updated (mindlap-therapy 28e7c5f). Her booking-app record is untouched; move her to Past
  and reassign her clients when Aflah says who takes them.
## 2026-10-28 - Codex - Full booking flow checkup; nine findings open, no production writes

- Aflah asked for a full checkup. Baseline 36f55c2 plus current website/Worker and live admin/public screens.
  Saved docs/booking-flow-checkup-2026-10-28.md, with evidence, severity, source references and limits.
- Local lint/typecheck pass; 117 tests in 12 database-independent suites and 13 Worker regressions pass;
  production dependency audit zero. Exact-head GitHub PostgreSQL tests/build, Docker and publish all passed.
- Live health/catalogue/staff/availability ok, seven therapists available, unauthenticated private bookings GET 401.
  Coordinator form reached Jasmin/29 Oct/09:00 without submission. Six reminders Active, SMTP Connected,
  shared admin Calendar connected/Meet enabled. Mobile admin profile menu/Sign out reachable; viewport reset.
- Seven synthetic negative probes reproduced F1 zero/underpayment, F2 interrupted payment retry, F3 lost payment
  clocks on reschedule, F4 returned credit retained after attendance correction, F8 seconds parsed as 1970 and
  NEW F9: original signed join link says cancelled after reschedule instead of following its replacement.
  F5 receipt continuity, F6 scheduling concurrency and F7 released-checkout clinical lists remain code-traced open.
- Live configuration: Rs 1 prices still public and normal packages consequently filtered out; only reminders
  configured, no immediate confirmation/change/cancel workflow; firm name still My firm. No settings changed.
- No clinical content read, real booking/payment, OTP or message sent. SSH unavailable; no firewall change.
  Automatic review rejected live sessions POST; omitted it and used GET-only/offline checks. Full provider journey
  and local PostgreSQL integration run not performed. Report distinguishes those limits from passed CI.
- MCH import is already complete per Claude: data is real now. Do NOT repeat the earlier reset. OTP stays paused.
  Temporary test config removed. No functional fixes deployed; prioritise payment settlement and rescheduling.

## 2026-10-28 · Claude Code · therapists no longer see "Connect Google Calendar"

- Aflah: therapists don't need their own calendar now (firm Meet calendar in Settings makes the links).
  /admin/staff/[id] shows the Google Calendar section only to admins, or when that person is already connected
  (so they can still manage or disconnect). The connect route itself is unchanged. ServiceFields hint updated.

## 2026-10-27 · Claude Code · Staff page filters

- /admin/staff: search (name or email), Role, Designation (incl. "Not set") and Status filters above the table,
  with Apply/Clear and "Showing N of M staff". Filtering is in the page (staff list is small); URL params
  q, role, designation, status.

## 2026-10-27 · Claude Code · client ID = MCH's ID (ML-CL-00042), new clients continue the series

- Aflah: the MCH client ID is the ID from now on. clientReference() now shows ML-CL-00042. Migration 0041 sets
  client.number to the MCH number for MCH clients (live: all 303, highest 306), numbers any others after them,
  and moves the counter on, so the next new client is ML-CL-00307. The MCH import sets the number itself and
  moves the counter too. The separate "MCH code" row only shows when it differs from the ID.

## 2026-10-27 · Claude Code · MCH import COMPLETE: all 303 clients, identical counts to MCH

- Second run with --keep-mch-phones (one-time; don't use again): 20 created, 283 recognised and skipped, 22 periods,
  9 case histories, 17 notes. Totals now equal MCH: 303 clients, 209 case histories, 414 session notes, 11 clients
  without a current psychologist (MCH: 11). 374 psychologist periods (MCH's other 26 assignment rows have no
  psychologist). 20 clients show MCH's phone text (phone_as_entered) with a +9100 placeholder key.
- Export files deleted from both servers. /tmp/mchtest on Lightsail is only a code copy with node_modules.

## 2026-10-27 · Claude Code · one-time: bring the 20 held-back MCH clients exactly as in MCH

- Aflah: copy the 20 exactly as MCH has them, just this once. New client.phone_as_entered (migration 0040) holds
  MCH's phone text; staff see it in Clients, the client page and search. Import option --keep-mch-phones: the oldest
  MCH client on a shared number keeps it; the others, and unreadable/empty ones, get a placeholder key +9100<mch id>
  (no real Indian number starts +91 0, so nothing is sent or logged in on it; WhatsApp opt-in stays off).
- Normal clients unaffected (phone_as_entered null). Run once on the live DB after deploy; don't use the flag again.

## 2026-10-27 · Claude Code · MCH import DONE (283 clients); 20 held back

- Live DB was already emptied (by Codex, with snapshot). Fresh MCH export: 303 clients, 400 assignment periods,
  209 case histories, 414 notes, 13 psychologists. Mapped: Rashin PK/Rashin pk -> rashin@, theresa/Theresa Thomas
  -> theresa@, anasooya -> anasooya@, nasheel kt -> nasheel@mindlaptherapy.com; 7 former psychologists created as
  switched-off staff (jasim, agnas, kaveri, Gouri Nandhana, Athira Asok, Sajitha kt, sneha k).
- Committed: 283 clients, 350 psychologist periods, 200 case histories (all in treatment), 397 signed notes,
  0 notes by fallback author. App shows Clients 283, Case histories 273 listed / 200 in treatment.
- Held back 20 (MCH codes kept off this public log): 12 share a phone with another MCH client (client phone must
  be unique here), 8 unreadable phones (2 empty, 2 with two numbers, 3-4 odd 14-digit). They hold 9 case histories
  and 17 notes. Fix the numbers in MCH, re-export, re-run: the import skips everything already copied.
- Import fix: an open MCH period is always the current psychologist (two MCH test clients had a later closed
  period); those two were corrected by hand in the app.
- Export files removed from both servers afterwards.

## 2026-10-27 - Codex - Full pre-MCH client/transaction reset completed, backups verified

- Aflah explicitly requested erasing current clients/bookings before MCH migration. Codex raised the newer
  keep-BK-00007/BK-00010 correction; Aflah explicitly replied Erase everything, including BK-00007 and BK-00010.
  This supersedes the keep instruction below. Those bookings and their linked clients/payment records are erased.
- Created Lightsail database snapshot pre-mch-erase-2026-10-27 for mindlap-db, waited until snapshotting completed
  and the snapshot appeared as a completed dated recovery entry. Also saved a fresh consistent full database dump
  with app stopped: /opt/mindlap/backups/pre-mch-erase-20261027.dump (129375 bytes, root-only mode 600).
  Complete archive decode via pg_restore passed and the .sha256 checksum was rechecked successfully.
- Temporarily stopped only the app and deployment timer during the final dump/reset; automatic exit recovery
  restarted both. The first pg_dump attempt rejected Node's sslmode=no-verify and stopped before any deletion;
  backup-only adapter used libpq sslmode=require (TLS). No production environment settings changed.
- Executed a rollback dry run, then the same explicit 22-table reset in one audited transaction with RESTRICT,
  no implicit cascade and no identity restart. Before commit checked all erased tables empty and compared full
  database-side fingerprints for every preserved configuration table. Both dry run and committed checks passed.
- Deleted: 9 clients, 12 bookings, 4 payments, 2 case histories, 2 therapist assignments, 2 workflow runs and 7 slot
  holds. Also cleared dependent calendar events/jobs, notifications, credit purchases/uses, client packages/wallet,
  leads, session notes/addenda, follow-ups/requests/messages/reads and OTP requests (all these already empty).
  Zero booking calendar mappings/jobs existed, so no external Google events needed deletion by this reset.
- Preserved unchanged: 15 staff, 2 services, 6 package products, 14 staff-service mappings, 49 working-hour rows,
  all business/pricing/permission settings, 2 API keys, calendar connection/busy copies and all 6 active reminder
  workflows. Audit history retained, plus reset audit entry containing counts and backup location, no client text.
- Independent post-reset inventory confirms every client/transaction table zero and BK-00007/BK-00010 absent.
  App running, deployment timer active, public /api/v1/health ok. Original SSH key unchanged; temporary key copy,
  operational bundles and remote reset scripts removed. No refunds or Razorpay account changes.
- MCH source data was NOT modified or imported in this task. Next: fresh MCH export, dry run, review counts, import.
  Temporary Rs 1 prices remain as configured; eight logic audit findings and paused OTP migration remain open.

## 2026-10-27 · Claude Code · MCH import checked field by field; "registered by" added

- Compared MCH's Django models and screens (local copy of the MCH source) with scripts/import-mch.ts: every client
  field, every assignment period (dates, assigned by, reason), every case-history section including the JSON keys
  (10 MSE items, 3 risks + notes, diagnosis + specifiers, goals/modality) and every session-note field are copied.
- Gap fixed: MCH clients.created_by now maps to client.registered_by (when that MCH user has an account here).
- Not copied by design: MCH audit log, psychologist licence/qualification fields.

## 2026-10-27 · Claude Code · CORRECTION to the erase entry below: KEEP the two paid bookings

Aflah changed his mind: **keep BK-00007 and BK-00010** (real paid website bookings) together with their clients,
payments, psychologist assignment, case history rows and anything else linked to them. Erase all other
client/transaction data as listed below; snapshot first, still. If the MCH import finds the same phone numbers,
merge into these clients rather than duplicating. Everything else in the entry below stands.
(This repo is public: no client names, phones or emails in this log.)

## 2026-10-27 · Claude Code · APPROVED: erase current client data, then real MCH import (for Codex)

Aflah approved, in so many words, erasing all current client data, **including the two real paid website bookings**
BK-00007 and BK-00010 (but see the correction above: keep them).
Claude cancelled test BK-00011 in the app first (removes its Meet event; no reminders). Claude can't delete data or
reach the server, so this is Codex's job:

1. **Snapshot first:** Lightsail manual snapshot of database `mindlap-db` (name it e.g. pre-mch-erase-2026-10-27)
   and a pg_dump to the server. Do not continue until the snapshot shows Available.
2. **Erase (client/transaction data only):** bookings and everything hanging off them (payments, notifications,
   workflow runs, slot holds, booking calendar events, calendar jobs), clients, client_therapist, client packages
   and credits/wallet, case histories, session notes and addenda, follow-ups (requests, messages, reads), leads,
   OTP requests. Keep audit_log unless it blocks deletes.
3. **Keep:** staff (incl. Mindlap Admin admin@mindlap.in, Ameen Dev; Nida/Nihla inactive), role permissions,
   services, packages (products), prices, working hours, time off, holidays, business settings (meet_staff_id,
   WhatsApp, email), workflows, API keys, calendar connections and busy copies.
4. Optional: restart booking and client numbering at 1 if the code allows it cleanly; otherwise leave.
5. **MCH import:** fresh export from the MCH server (`deploy/mch/export.sql`; data changed since the 25 Oct dry
   run: 283 clients / 198 case histories / 394 notes, 20 held back), dry run, give Aflah the counts, then
   `scripts/import-mch.ts --commit --create-missing-staff`. Staff now: Christine and Jasmin are Psychologist role.
6. Afterwards: check Clients, Case histories, a few notes against MCH; log counts here.

Razorpay money for BK-00007/BK-00010 is untouched by this (records only); refunds, if any, are Aflah's call.

## 2026-10-27 - Codex - SMTP relay configured; owner received test, all three email reminders active

- Read Claude's Google SMTP relay handover. Aflah explicitly approved applying the three settings, sending one
  test to aflahkt610@gmail.com and enabling three email reminder workflows only after receipt.
- Current laptop public IP changed. Added its single /32 to the existing Lightsail SSH rule, keeping both previous
  /32 sources and leaving HTTP/HTTPS and browser SSH settings unchanged. Approved key used via owner-only copy.
- Added only SMTP_HOST=smtp-relay.gmail.com, SMTP_PORT=587, EMAIL_FROM="Mindlap <support@mindlap.in>" to
  /opt/mindlap/app.env. No SMTP login/password; other settings preserved. Protected rollback backup:
  /opt/mindlap/backups/app.env.before-email-20261027T160121Z. Recreated only app container; public health ok.
- App mail status configured=true. Exactly one test was accepted by SMTP via the real sendTestEmail/email sender,
  subject Test email from Mindlap, to the owner's approved address. Initial helper import failed before sending;
  corrected helper used direct services. Exclusive test lock prevents accidental duplicate sends.
- Verified three saved Email reminder workflows: 1440/180/30 minutes before appointment_start, all services,
  recipient client, correct subjects/bodies with signed meeting_link placeholder. Aflah confirmed Received - enable email reminders. Enabled all three through the audited workflow service and
  re-read active=true for each. Subjects, bodies, timings and service scope preserved. WhatsApp reminders unchanged.
- Temporary helper bundles, remote scripts and restricted key copy removed; original key unchanged.
- No functional source changes, booking/payment edits or historical reminder replay. Existing bookings not backfilled. Shared firm Google Calendar
  is now configured by Claude (newer entries below supersede the earlier Calendar limitation).

## 2026-10-27 · Claude Code · Google SMTP relay enabled; server email settings for Codex

- Done (Aflah approved): Google Admin > Gmail > Routing > SMTP relay service rule "Booking app emails
  (book.mindlap.in server)": allowed senders = only addresses in my domains, only from IP 13.203.168.102,
  TLS required, no SMTP auth. Status Enabled.
- **Codex, please (Aflah approved):** add to /opt/mindlap/app.env: SMTP_HOST=smtp-relay.gmail.com, SMTP_PORT=587,
  EMAIL_FROM="Mindlap <support@mindlap.in>" (no SMTP_USER/SMTP_PASS). Restart. Settings > Email should show
  Connected; send "Send test email" to aflahkt610@gmail.com (Aflah's test address). If it arrives, switch on the three
  "Email reminder ..." workflows. If Google rejects with 550 "invalid credentials for relay", the server's outgoing
  IP isn't 13.203.168.102: check and update the rule.

## 2026-10-27 · Claude Code · client email reminders created (off); email server not set up

- Settings > Email shows "Not connected": SMTP_HOST / EMAIL_FROM are not in /opt/mindlap/app.env, so no email
  (workflow, password reset, test) can send yet.
- Created three email workflows to the client, all OFF, all services: "Email reminder 24 hours before",
  "... 3 hours before (join link)", "... 30 minutes before (join link)". Bodies use {{meeting_link}} and point
  changes to the CCD WhatsApp (wa.me/918590991552).
- Proposed (awaiting Aflah's OK): Google Workspace SMTP relay, no password. Admin console > Apps > Google Workspace
  > Gmail > Routing > SMTP relay service: allowed senders "Only addresses in my domains", "Only accept mail from the
  specified IP addresses" 13.203.168.102, require TLS. Then app.env: SMTP_HOST=smtp-relay.gmail.com, SMTP_PORT=587,
  EMAIL_FROM="Mindlap <support@mindlap.in>" (no SMTP_USER/PASS; the sender skips auth without SMTP_USER). Restart,
  send a test from Settings > Email, then switch the three workflows on.

## 2026-10-27 · Claude Code · firm Meet calendar switched on; Join now pinned in the bookings list

- Live: admin@mindlap.in ("Mindlap Admin", Admin, no services; already Workspace Super admin) connected Google
  Calendar and is chosen in Settings > Make Meet links from. BK-00011 (Theresa, not connected) got its Meet link from it.
- Ameen Dev (ameendev@mindlap.in) added as Psychologist; no services or hours yet. Password: he uses Forgot password
  or Continue with Google (Claude doesn't set passwords).
- BookingsTable: the Join now column is sticky on the right, so it is visible without scrolling a wide table.

## 2026-10-27 · Claude Code · desktop sidebar scrolls, so Sign out is reachable

- On a laptop-height window the admin menu was taller than the screen and the fixed sidebar didn't scroll, so
  "Roles & access" and the profile menu (Sign out) were off-screen. `.sidebar` now has md:overflow-y-auto.

## 2026-10-27 · Claude Code · Sign out on phones

- The profile menu (only place with Sign out) was desktop-only (`hidden md:block`), so phones had no way to sign
  out. Shell.tsx now shows a small profile badge beside the logo on phones with name, role and Sign out; the
  desktop menu is unchanged. Shared `SignOut` form component.

## 2026-10-27 · Claude Code · firm calendar makes Meet links for therapists without their own

- Aflah chose "one admin calendar makes every link" (none of the 7 therapists has connected Google Calendar).
- Settings > "Meet links for therapists without their own calendar": pick any staff member whose Google Calendar is
  connected (business.meet_staff_id). For a therapist with no connection, that calendar makes the event and Meet link
  and adds the therapist as a guest (no email to them; sendUpdates stays as before). Its owner hosts those meetings.
- booking_calendar_event.calendar_staff_id records whose calendar holds each event; updates/deletes go there, so a
  link never changes if the therapist connects later. A therapist's own connection always wins for new bookings.
  Choosing the calendar catches up upcoming bookings that have no event; disconnecting it clears the setting.
- Migration 0039 (two nullable columns). Tests in tests/meet.test.ts. Still to do: an admin connects their Google
  Calendar from their Staff page, picks it in Settings, then one test booking to confirm the therapist can admit the client.

## 2026-10-27 · Claude Code · Leads hidden from the menu while no sales executive is active

- Aflah: hide the BDE leads part for now (Nida and Nihla are switched off; 774 stays on Zoho). The menu now shows
  Leads only while at least one active staff member has a lead-working role (`leads.hasSalesTeam`). Switching a BDE
  back on brings it back by itself. /admin/leads still opens by URL for admins/managers; nothing deleted.
- New test in tests/leads.test.ts.

## 2026-10-27 · Claude Code · BDEs switched off for now

- Live data only: Nida and Nihla (BDE) set Inactive in Staff at Aflah's request ("we will add that later"); they
  can't sign in and nobody is on "Taking new leads". Nothing deleted. Switch "Active" back on in each profile when
  the 774 sales number moves from Zoho. Leads section itself left as it is.

## 2026-10-27 - Codex - Reminder sender configured, owner test received, all three workflows active

- Aflah asked Codex to finish Claude's reminder handover and explicitly authorised handling AWS access. Found the
  correct Lightsail mindlap-app instance. Enabled Mumbai console visibility (other three retained) and added the
  current client IPv4 /32 to the existing restricted SSH rule. No public SSH opening or web-port change.
- Used only the previously approved server key via an owner-only temporary copy; original ACLs were not altered.
  Existing OTP Meta token verified valid SYSTEM_USER, no scheduled expiry, correct sending/management access.
  Both session_reminder_day and session_reminder_join are now APPROVED, en, five POSITIONAL body values.
- Set only WHATSAPP_PHONE_NUMBER_ID=1427401513782694 and WHATSAPP_ACCESS_TOKEN in server app.env; protected
  rollback backup saved, unrelated settings preserved, app container restarted, public health ok.
- Verified all three saved workflows, including the previously unchecked 3-hour/30-minute template values. Sent
  exactly one day-template test to Aflah using his existing BK-00006 while all workflows remained off. Actual app
  renderer/sender used via an isolated one-off invocation; no test run history or booking/payment created.
- Aflah confirmed Received correctly - enable reminders. Validated all three rendered messages (including signed
  join URLs), activated via the audited app service and re-read all three as active: 1440/180/30 minutes before,
  all services. No eligible existing future bookings to enqueue; no past reminder replay or extra test messages.
- Real video calls still need Calendar/manual links: zero of seven bookable therapists are Meet-ready. The app's
  signed join URL exists without Calendar, but its page waits until a real meeting link is added. Explained to Aflah.
- Temporary tokens, payload, helper bundles and restricted key copy removed. See docs/reminder-setup.md.
  No application source changes. CCD unchanged; OTP migration paused; temporary Rs 1 prices and eight audit issues remain.

## 2026-10-27 · Claude Code · reminder workflows created (off); server step for Codex

- Settings > Workflows now has three WhatsApp workflows, all OFF, all services: "WhatsApp reminder 24 hours before"
  (session_reminder_day), "… 3 hours before (join link)" and "… 30 minutes before (join link)" (session_reminder_join),
  language `en`, values as in the entry below.
- **Codex, please (Aflah approved; Claude's SSH key search was blocked by the safety check):** in /opt/mindlap/app.env
  set WHATSAPP_PHONE_NUMBER_ID=1427401513782694 (OTP number +91 75940 00282, WABA 1421949459564180, display name
  "MindLap", quality High) and WHATSAPP_ACCESS_TOKEN = a permanent system-user token (mindlap-website) with
  whatsapp_business_messaging on that WABA (the website OTP token works if it never expires). Restart the app.
  Then, once Meta approves both templates, send one test to Aflah's own booking and only then switch the workflows on.
- No CCD number is connected in Settings > WhatsApp, so the legacy env number is what sends.

## 2026-10-27 · Claude Code · session reminders from the OTP number (templates submitted)

- Meta closed case 28735961256069110: CCD 91552 can only be fixed by deleting and re-registering (Aflah to decide;
  do NOT delete). 774 is managed by BSP Zoho, so Zoho must open the Meta ticket. So Aflah asked to send reminders
  from the OTP number (00282, WABA 1421949459564180) instead.
- Wanted: reminders 24 hours, 3 hours (with join link) and 30 minutes before each session. The workflow engine
  already skips a reminder whose time has passed (a same-day booking gets only the 3 h and 30 min ones).
- Submitted on WABA 1421949459564180, Utility, English (`en`), both "In review" at Meta:
  - `session_reminder_day` params: {{client_name}}, {{staff}}, {{date}}, {{time}}, {{booking_id}}
  - `session_reminder_join` params: {{client_name}}, {{staff}}, {{time}}, {{meeting_link}}, {{booking_id}}
  The OTP number has no phone app, so both say "Need to change your booking? Message our coordinator on WhatsApp:
  https://wa.me/918590991552" instead of "reply here".
- Still to do: (1) server env WHATSAPP_PHONE_NUMBER_ID = the 00282 phone number ID and WHATSAPP_ACCESS_TOKEN = a
  permanent system-user token with access to WABA 1421949459564180 (needs server access; Claude has no approval for
  the SSH key). (2) Three WhatsApp workflows in Settings > Workflows (before 1440 / 180 / 30 min, online services),
  inactive until one test reaches Aflah's phone. (3) Psychologists connect Google Calendar: an empty {{meeting_link}}
  would make Meta reject the join reminder.

## 2026-10-26 - Codex - Initial therapist fix published after 505 passing tests

- Code c304c37 / draft PR #7 published to main after full CI passed 505 tests in 47 files, lint, typecheck,
  production build, Docker and production audit (zero production advisories). Eight new real-Postgres regressions
  cover initial assignment, preserved current assignment, credit/free confirmation, late/cancelled payment and races.
- Local integration attempt could not start because 127.0.0.1:5433 has no Postgres; CI supplied the real database.
  Corrected the historical unpaid-checkout fixture to use a priced service; a free confirmation now rightly assigns.
- The existing test client's live assignment was separately saved to Jasmin and verified through the admin page.
  New automatic behaviour awaits the normal passing-main server rollout; do not claim a new production booking
  has exercised it. No SSH access, extra booking or charge used. No existing assignments bulk-rewritten.
- Rs 1 test prices still live pending couple test/restoration. OTP remains paused. Other eight audit issues untouched.

## 2026-10-26 - Codex - Initial therapist assignment fix prepared; test owner corrected live

- Paid BK-00006 with Jasmin did not create client_therapist, so Clients said Unassigned and normal clinical ownership
  was absent. Aflah requested the fix. Assigned the test client to Jasmin using the normal admin control and verified Saved.
- Prepared automatic initial assignment in successful booking/payment transactions: paid/free website confirmation,
  full credit settlement and paid late-booking reclaim. Pending/failed/partial-credit or released-slot attempts do not
  assign. Existing coordinator assignments stay intact; initial inserts and explicit reassignments share a client lock.
- Assignment audit commits with the confirming booking change; repeated/concurrent confirmations keep one current
  assignment. Added eight PostgreSQL regressions, including directory filtering and therapist clinical access.
  Corrected the old unpaid-checkout fixture, which had used a free service and manually relabelled it unpaid.
- Local lint/typecheck pass. PostgreSQL integration CI still pending; automatic fix is NOT live yet.
  Temporary Rs 1 prices remain for Aflah's tests. OTP migration and eight logic-audit findings remain open.

## 2026-10-26 - Codex - Aflah's Rs 1 individual test booking verified read-only

- Aflah placed the test himself. Live BK-00006 is Individual therapy with Jasmin, 26 October 14:30-15:30 IST,
  Scheduled/Paid. Booking detail shows a Rs 1 paid UPI receipt with Razorpay identifiers. Codex did not charge,
  create, cancel, move or edit this booking and did not independently query Razorpay capture state.
- Clients directory now shows one registered client (the test owner). Existing failed-attempt history remains.
- Observed follow-ups: no meeting link because Jasmin has not connected Google Calendar; Clients psychologist
  column says Unassigned despite this booking being with Jasmin. Assignment semantics need checking before a fix.
  Payment detail labels the original Rs 1 charge Amount due even though paid; this is a misleading label.
- Temporary Rs 1 service prices and Rashin override remain live for the couple test. Restore originals from the
  previous entry after Aflah finishes. Eight audit findings remain unfixed; OTP migration remains paused.

## 2026-10-26 - Codex - Temporary Rs 1 booking prices for Aflah's live test

- Aflah explicitly requested Rs 1 test prices for Individual and couple therapy and will place the bookings himself.
  Changed live service bases: Individual 1000 -> 1 rupee; couple 1500 -> 1 rupee. Durations/buffers untouched.
- Rashin has the only explicit individual-session override: temporarily changed 1000 -> 1 rupee so his checkout
  also uses the test price. Other therapist overrides were blank and remain blank. No package prices changed.
- RESTORE AFTER TEST: Individual service ec04ab46-9f5f-4d7c-b899-8e13d875c229 to 1000 rupees; couple service
  afbe25e7-5071-4d1d-b427-6bccae8107e6 to 1500 rupees; Rashin 23926164-1d05-45eb-a4d7-554b7db77ec9 individual
  override to 1000 rupees (an explicit override, do not leave blank). No automatic restoration scheduled.
- Base public Worker catalogue verified at Rs 1 for both. These are live prices available to website visitors;
  no booking or charge performed by Codex. Audit findings remain unfixed; OTP migration remains paused.

## 2026-10-26 - Codex - Booking logic review, eight findings, no fixes deployed

- Aflah requested an audit of illogical booking-app behaviour. Reviewed main da2c397 in isolated checkout and saved
  docs/booking-logic-review-2026-10-26.md on codex/booking-logic-review. No functional or live-data changes.
- Six synthetic service/repository probes confirmed manual underpayment settles bookings, interrupted settlement is
  not repaired by duplicate retry, rescheduling drops payment clocks, no-show correction leaves returned credit,
  and numeric Unix-second receipt dates parse as 1970. Payment receipt detachment, scheduling races and released
  checkout case-note tasks are code-traced; report distinguishes evidence and limits. No Postgres tests run.
- Read-only live Reports: five online attempts, all cancelled, no completed/paid sessions. No clinical content read,
  no real messages, receipts, balances or bookings changed. Eight findings remain open; no fixes claimed live.
- OTP migration remains paused at Aflah's request. Current provider retained; AWS access and final setup/test pending.

## 2026-10-26 · Claude Code · Christine and Jasmin set to Psychologist role

- Live data only, no code: Christine and Jasmin changed from role Manager to Psychologist (Aflah: they are
  therapists). Christine keeps her "Clinical admin" switch (reads every case history). Liba is now the only Manager.

## 2026-10-26 - Codex - Approved OTP deployment published; server setup pending

- Aflah explicitly approved live deployment, OTP-only key creation, the existing Lightsail SSH key and Meta setup.
  This supersedes the earlier approval block. Backend 94bc080 is published to main; production check, Docker and
  publish jobs passed. Public health returns ok. Website integration 77a13e7 is also published to its main.
- Created Cloudflare website OTP with otp scope through the admin page and uploaded it as BOOKING_OTP_API_KEY
  in Cloudflare. No key values were printed or committed; the temporary local key copy was removed after upload.
- SSH to the approved server timed out twice, including outside the sandbox. No server environment changed.
  Aflah asked Codex to configure the current-IP SSH rule. AWS saved booking account reports Mumbai restricted;
  awaiting the correct AWS account/session before firewall work. No firewall change has been made.
- OTP_PROVIDER remains meta. New booking routing is not active, Meta server settings and live send/verify test
  remain pending. Creator history, CCD account and existing website sessions are preserved.

## 2026-10-26 - Codex - Creator OTP rules reviewed; booking-app parity prepared

- Read Creator Send_OTP, Verify_OTP and Meta_WhatsApp without changes or reading OTP records. Effective expiry is five
  minutes despite Send_OTP storing ten; maximum_attempts=5 is recorded but not enforced. Old Created codes can revive.
- Booking OTP now reserves per-phone sends atomically, binds verification to the requesting key, refuses verification
  before delivery acknowledgement, and rechecks expiry when consuming a code. Meta errors omit raw provider text.
- Migration 0038 adds last_attempt_at. Five-minute lifetime, five guesses, thirty-second cooldown and five sends/hour
  retained. New regressions cover concurrent sends, key isolation, delivery state and the Meta template contract.
- Full backend CI passed 497 tests / 46 files, lint, typecheck, production build, Docker and production audit.
  Worker integration PR mindlap#5 passed 13 synthetic tests. Backend PR #6 is ready but NOT published to main.
- Automatic approval review blocked main publication as a production-impacting change without specific deployment
  approval. Aflah has been asked to approve live cutover, OTP-only key creation and the previously blocked specific
  SSH credential use for Meta settings. Do not retry blocked actions until that approval arrives.
- No website cutover, API key, server configuration or live OTP message yet. Creator remains unchanged.
  See docs/otp-migration.md for exact parity and cutover steps.

## 2026-10-26 · Claude Code · Nida added as BDE

- Live data only, no code: staff member Nida (nida@mindlap.in, Sales Executive, role BDE) added through Staff.
  She shows Online under "Taking new leads" next to Nihla, so new leads now split between the two.
- Her Google Workspace account nida@mindlap.in was set up by Aflah in Google Admin; she signs in with Google.

## 2026-10-26 · Codex · registered Clients directory fixed and verified live

- Aflah reported failed online checkouts still appearing in Clients. The prior case-history filter did not filter
  the Clients directory: contact rows are created before payment to support retries, and the directory listed all rows.
- Directory and client CSV now use the same registration predicate: paid bookings, valid free bookings, staff bookings/
  registrations, MCH imports, credits or existing clinical care. Pending/failed website-only attempts and sales-only
  contacts do not qualify. An empty case-history row from opening a page does not register a client.
- Filtering happens before search, psychologist/date filters and limits. Existing paid clients remain registered
  when a booking is cancelled or a later attempt fails. Contact/booking history is retained for retries and audit;
  no production records deleted and no payment status changed by this fix.
- Added integration regressions covering pending/failed checkout visibility, blank case records, search/filter/CSV,
  appearance after payment, paid cancellation, manual registration, credits and imports. Local lint/typecheck pass;
  PR/main CI passed 492 tests in 45 files, lint, typecheck, production build, Docker and production audit.
- Live verification: refreshed the affected Clients page and saw No clients yet / Showing 0 clients.
  The four unpaid contacts are no longer listed; all five Payment failed booking attempts remain in Bookings.
  No payment or client record was deleted/rewritten. Code 2e98bc3, PR #5. AGENTS.md records the directory rule.

## 2026-10-26 · Codex · S3 deployed; S4-S7 merged and CI passed

- S3 Worker is live, version d9d18226-56c0-44d7-8a6c-e50e9f682407; GET /api/services 200, six synthetic tests passed.
- S4/S5 and S6/S7 changes are on main at fbd368f. PRs #2/#3 merged; stacked #4 closed after its exact head was
  fast-forwarded to main. Preserved Claude's case-list change. Corrected the old manager-list test expectation and
  a missing email flag in a new regression fixture; the two earlier main CI failures are resolved.
- Final main CI passed 490 tests / 45 files, lint, typecheck, production build, Docker and production audit (zero
  production advisories). Offline network/header suite 36/36; real built login had ten matching nonced scripts.
- Live verified at 04:42 IST on 26 October: login 200 with fresh matching script nonces, nosniff, no-referrer, HSTS
  and framing DENY; /book allows Mindlap embeds without X-Frame-Options; health ok; unauthenticated search 401;
  Worker catalogue 200. This confirms the application protections are serving publicly; no authenticated attack was run.
- No server login or previously rejected SSH key used. No client records, real payments or customer messages touched.
  Meta Coexistence support remains separate; CCD account must not be deleted/re-registered. Operational hardening
  items beyond S1-S7 remain in the security review. Isolated checkout: waky-security-codex.

## 2026-10-26 · Codex · S7 browser protections prepared

- Added nosniff, no-referrer, HSTS and Permissions-Policy headers across responses. HTML uses a per-request
  cryptographic script nonce, passed to Next's renderer through Proxy; production scripts do not use unsafe-inline
  or unsafe-eval. Root rendering is dynamic so nonces cannot be cached into static HTML.
- Staff/login/clinical pages deny framing. /book embeds remain allowed from mindlap.in and www.mindlap.in.
  CSP retains Meta signup connections/frames and Google/Microsoft sign-in redirects; inline styles remain allowed
  for current UI compatibility. Eight header-policy tests passed; 36 combined offline S6/S7 tests passed.
- Not live yet: production build and CI validation pending. S4/S5 PR #2, S6 PR #3; each change is separately reviewable.
  The server must deploy a passing main revision before these protections are called live.

## 2026-10-26 · Codex · S6 webhook destinations restricted to public HTTPS

- Removed the localhost HTTP exception. Saved URLs reject credentials, fragments, loopback/private literals and
  non-HTTPS destinations. Delivery resolves all DNS answers, rejects any non-public result, then pins a validated
  address to the TLS connection while retaining hostname/certificate verification. Redirects are never followed.
- Saved legacy workflows are checked again at send time. Unsafe destinations fail delivery instead of reaching
  internal services. Ten-second budget covers DNS and the HTTPS request; errors do not include signed URLs.
- 28 offline network regression tests passed, including alternate/mapped IP forms, mixed DNS answers, address
  pinning and redirect refusal. Integration validation awaits CI. No external webhook or client data was sent.
- S4/S5 draft PR #2. Changes isolated in waky-security-codex after another actor switched waky-mch to case-list-real;
  that checkout's case-history.repository.ts edit was left untouched. No deployment yet for S4-S7.

## 2026-10-26 · Claude Code · case histories list only people in treatment

- Case histories used to list every client row (anyone who started a website booking, messaged sales or was added),
  each shown as "Intake pending". Now it lists a client only with a current psychologist, session notes, a started
  intake/diagnosis, or a non-cancelled booking that is paid, free, or made by staff (no online payment window).
  Unpaid website attempts and leads stay in Clients/Leads. Test added. The 4 test clients on live are untouched.
- NOT live: main CI fails since Codex's 86e5fea (S4/S5), so the server deploys nothing new. The two failures are in
  Codex's area, not this change: tests/case-history.test.ts "hides diagnosis..." now gets forbidden for list(manager)
  (old expectation []), and the revoke test's sendFollowUp call fails Zod (email boolean missing) instead of forbidden.
  Left for Codex (one agent per task). Once main is green, this change deploys with it.

## 2026-10-26 · Codex · S4/S5 clinical and contact permission fixes prepared

- S4: case-history reads now require current clinical permission plus assignment, unless explicitly granted
  read-all/clinical-admin access. Read-all alone cannot edit intake, notes, signatures, addenda or send follow-ups.
  Write controls and intake URLs enforce the same write policy. Clinical admins retain their explicit authority.
- S5: contact-based client search requires both clients.view and clients.contact. Denies the entire lookup without
  either permission, including searches by phone/email, so hidden contacts cannot be inferred through matching.
- Added service and real-action/session regression coverage. Test migration launcher now uses Node directly on
  Windows/Linux. Local database integration run blocked because test Postgres is unavailable; CI is required.
- Not live yet: draft PR validation pending. S6/S7 being prepared separately. No production client data accessed.

## 2026-10-25 · Claude Code · security S1-S3 fixed

- S1: only an admin can change an admin's record (email, active, role, services, password); enforced in
  StaffService (assertMayEdit) and the staff action. Managers still edit ordinary staff.
- S2: reschedule, cancel, payment status, pay-with-credit and record payment need "bookings.create" (CCD/admin by
  default) as well as seeing the booking; the booking page hides those controls otherwise. Psychologists keep
  attendance, notes and meeting-link controls on their own sessions.
- S3 (website worker, mindlap-therapy repo): a payment counts as paid only once Razorpay shows it captured; a failed
  capture is re-checked, otherwise stays pending and the webhook answers 503 so Razorpay retries.
- Tests: tests/security-actions.test.ts (S1, S2 through the real server actions); S3 offline checks 5/5.
  S4-S7 remain open.

## 2026-10-25 · Claude Code · CCD: Meta follow-up drafted, App Review pack, stuck-button fix

- Took over from Codex. Meta support case 28735961256069110 (Open; chat handed to a human specialist): Meta says CCD
  ending 91552 is eligible for Coexistence but blocked by (a) Marketing Messages enrolment on the phone number and
  (b) app Unapproved for WhatsApp, lacking Advanced Access to whatsapp_business_management and
  whatsapp_business_messaging. Meta suggested deleting and re-registering the WhatsApp account: NOT done, NOT
  recommended without Aflah's explicit decision (loses history, groups, backups).
- Follow-up comment asking for a non-destructive unenrolment route, the exact effects of deletion, and confirmation
  that App Review is the right route: typed into the case's comment box, NOT submitted (awaiting Aflah's approval).
- docs/meta-app-review.md: use-case text and screen-recording script for both permissions. Both show "Ready for
  testing" with recorded calls. Not submitted; the messaging recording needs a working CCD send or the OTP fallback.
- ConnectWhatsApp button: after Meta returns a code without the number IDs, it stops waiting after 20 s and explains
  instead of spinning forever. No server access used (the earlier SSH key use remains unapproved). No message sent.

## 2026-10-25 · Codex · CCD activation investigation and Meta support draft

- CCD is labelled WhatsApp Business app in Business Settings and remains Offline in WhatsApp Manager.
  Business Support Home lists four other platform messaging accounts without issues; CCD is absent.
  This is evidence of an onboarding gap, not proof of a policy ban or an App Review root cause.
- App Quickstart shows business verification completed and Tech Provider App Review incomplete. The provider
  enrolment flow requires Tech Provider Terms and describes messaging for client businesses. Did not accept
  those terms or enrol Mindlap as a provider for its own internal integration.
- Opened Meta Direct Support via app Resources > Review open support tickets. Prepared Dev: Onboarding /
  Onboarding Status Pending case asking for the exact template restriction reason and supported self-owned
  Coexistence activation route. Draft is filled, NOT submitted; await explicit approval to contact Meta.
- Billing remains funded; no token, server setting, template approval or test delivery completed. No app code
  changed. Preserve the support form while awaiting approval. Private review copy is outside the repository.

## 2026-10-25 · Codex · Meta refuses CCD template management; phone Offline

- Aflah supplied Meta's explicit error: WABA not allowed to manage templates; this WABA is not allowed to create
  or update templates. An enabled editor/Submit button was not proof of account eligibility. No approved CCD template
  or successful submission has been established. Do not retry unchanged template content to fix this account-level error.
- Read-only check in CCD WhatsApp Manager > Phone numbers shows ending 91552 as Offline. Settings exposes only Profile;
  profile editing controls are disabled. Phone number ID was read directly from that UI: 776524275555070.
  Account/asset ID remains 1584174005895546. These are distinct IDs; neither was written to booking settings.
- This differs from Business settings' prior Connected phone/portfolio link and funded billing. Combined with absence from
  app API Setup sender list, it supports incomplete API activation as a lead. It does not prove Meta's exact restriction
  reason or a policy violation. Next: complete/diagnose Coexistence Cloud API onboarding and account permissions, then
  resubmit templates only once Meta permits it. No test message sent, token created or server credential used.
- Explicit approval for the specific server-key use is still pending. User's error screenshot is not such approval.

## 2026-10-25 · Codex · CCD template drafts ready; API and server access still pending

- In the CCD account 1584174005895546, prepared three English Utility forms with synthetic samples:
  booking_confirmation_join, booking_reminder_join, follow_up_suggestion. All Submit for Review buttons enabled.
  These are unsaved browser drafts, NOT submitted or approved. Leave the marked browser tabs open for review.
- Confirmation and reminder use six ordered parameters: client, psychologist, date, time, join link, booking reference.
  Follow-up uses three: client, psychologist, suggested date; draft body recorded in docs/whatsapp-ccd-handover.md.
  No clinical text or real customer data used as review samples. Aflah supplied a consenting test recipient in chat;
  no message sent and no automatic workflow enabled.
- Meta app API Setup From selector currently lists 774, 955, OTP and test senders, but not CCD ending 91552.
  WhatsApp Manager exposes CCD template controls despite this. Portfolio linking/funding is not API readiness.
- Server SSH check was rejected by automatic approval review because the particular existing credential source was
  not explicitly authorised. No SSH connection occurred. Await Aflah's explicit approval before any retry.
- Next: obtain template-submission confirmation, submit and verify Meta status; resolve CCD Cloud API onboarding,
  obtain approved server access, configure the sending token securely, then send the agreed test once.

## 2026-10-25 · Codex · CCD prepaid billing funded and verified

- Aflah completed Meta's legal billing information and added funds himself after choosing UPI. Verified the billing page
  for consultation coordinator MindLap / CCD ending 91552 shows available prepaid funds and a payment marked Funded.
  Billing location is India, currency INR. No bank details, billing address, receipts or payment identifiers recorded here.
- CCD billing is now funded. Meta states messaging deducts from available funds and stops if the balance runs out.
- This is billing completion only: Cloud API connection to the booking app, sending-token setup, template approval and
  opted-in end-to-end delivery test remain open. No real-client messages or automatic workflows enabled by this work.

## 2026-10-25 · Codex · CCD number linked in Meta, billing form opened

- Aflah used Meta Business settings > WhatsApp accounts > Add > Link a WhatsApp Business account for CCD ending 91552.
  Verified its linked phone row shows Connected under consultation coordinator MindLap (selected Meta asset 1584174005895546).
  This resolves the prior missing-account blocker. It does not establish Cloud API onboarding or booking-app connectivity.
- Opened Payment settings for that exact account. No payment method and no spending. Continued the location setup with
  India, Indian Rupee, Kolkata. Aflah chose UPI; selected it and continued. Meta now requires legal business name/address
  and a business/tax declaration before payment setup. Left that form for Aflah to complete directly. No payment details entered,
  payment method saved, funds added or charges authorised. Meta says later payment-method changes require support.
- Booking app Settings > WhatsApp still shows messages number unconnected. Keep this separate from the Connected status
  of the phone's WhatsApp Business app in Meta. Do not put a Meta asset/account ID into a phone-number-ID field by guess.
- Next: Aflah completes legal billing details, then UPI setup directly in Meta; verify saved billing status, then resolve Cloud API
  signup/configuration, permanent sending token and approved templates before sending a test. Prior signup findings remain
  investigative leads; linking in Business settings worked without completing that embedded signup path.

## 2026-10-25 · Codex · CCD billing attempt blocked by Meta signup

- Aflah confirmed CCD phone ends 91552. Meta portfolio phone-number search found no matching account.
  No CCD billing account has been identified; no payment method saved, funds added or charges authorised.
- Aflah completed the Facebook login step, but its popup closed without a completed phone connection. Booking settings
  still showed unconnected and the button waited for Meta until reload. Actual phone onboarding remains unverified;
  the earlier live verification covered the settings UI and CI, not a completed Meta signup or message delivery.
- Existing config 1096432136351868 expands as WhatsApp Embedded Signup, system-user token, 60 days, WhatsApp assets and
  the two WhatsApp management/messaging permissions. The current new-config wizard offered only General login.
  Cancelled an unsaved draft named Mindlap WhatsApp v4. No new config created and no existing config saved/changed.
- Meta official v4 docs say v2/v3 retired 15 Oct 2026 and a new config with selected products is required. This is a
  compatibility lead, not proof of the exact failure. Tech Provider onboarding page failed to render, including after
  reload (Meta async error 1007); eligibility could not be verified. Template list only exposed measurement v2 and
  the existing-style 60-day WhatsApp signup template. Do not create another copy and assume it fixes onboarding.
- Next: resolve Meta signup configuration/eligibility and add a recoverable state for code-without-FINISH, then link
  CCD phone with Aflah before assigning billing. Keep OTP settings and Zoho 774 unchanged.
- Sources: https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/version-4
  and https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users

## 2026-10-25 · Codex · CCD WhatsApp continuation

- Took over Claude's interrupted ccd-number branch at Aflah's request. Separate leads and CCD connection cards,
  migration 0037 and CCD workflow sender routing; existing OTP settings unchanged. Connected CCD sender takes priority
  over the legacy environment number. CCD/OTP replies cannot create leads when sales is not connected.
- Fixed shared Meta SDK loading and signup event handling for two cards; reject a duplicate number before Meta calls,
  with a database constraint as a concurrency backstop. Added real-database signed webhook and sender regression tests.
- Validation: both PR and main CI passed lint, typecheck, 446 tests across 42 files, production build, Docker build
  and production dependency audit. Local Turbopack is blocked by the existing node_modules junction; webpack compiles
  but hits pre-existing generated route type errors. CI is the release validation (disposable Postgres).
- LIVE: c48457f published and verified in the signed-in browser: both connection cards/buttons present and enabled,
  both still unconnected. Migration applied by deployment. No real messages sent or workflows enabled. See docs/whatsapp-ccd-handover.md
  for template drafts and activation: Meta billing, CCD phone signup, permanent sending token and template approval.
- Still open: coordinated Meta app-secret rotation, 774/Zoho cutover with Aflah, staff Calendar connections,
  MCH real import (approval pending), and the security-review findings. Do not import clinical data before S1-S3 fixes.

## 2026-10-25 · Claude Code · Meta app live, webhook verified

- Meta app "Mindlap Messaging" (1528505165963496) published (live). App domain mindlap.in, privacy/terms/data
  deletion = mindlap.in/privacy and /terms, category Business and pages.
- Webhook https://book.mindlap.in/api/whatsapp/webhook verified; subscribed fields: messages, smb_message_echoes.
  Server env now has WHATSAPP_APP_SECRET and WHATSAPP_WEBHOOK_VERIFY_TOKEN (app recreated, health ok).
- Open: Meta billing (Aflah), app secret reset later (it was shared in chat), then the 774 switch night.

## 2026-10-25 · Claude Code · Settings > WhatsApp (Coexistence connect) live

- New page Settings > WhatsApp: "Connect WhatsApp Business app" runs Meta embedded sign-up (featureType
  whatsapp_business_app_onboarding), swaps the code, subscribes our app to the WABA and stores waba/phone number id
  in business (migration 0036). Webhook takes leads from that number (env WHATSAPP_LEADS_PHONE_NUMBER_ID still wins).
- Server env: META_APP_ID=1528505165963496, META_ES_CONFIG_ID=1096432136351868 set (app not restarted for it yet,
  the deploy recreated the container). Still missing: WHATSAPP_APP_SECRET (Mindlap Messaging app secret) and
  WHATSAPP_WEBHOOK_VERIFY_TOKEN, plus the webhook URL https://book.mindlap.in/api/whatsapp/webhook subscribed to
  "messages" in the Meta app. Then the switch night: Zoho deactivate, register 774 in WhatsApp Business app, connect.

## 2026-10-25 · Claude Code · leads: filters, closed deals, sales summary

- Leads page: tabs Open / Follow up today / Closed deals / Lost / All; filters for status, source, BDE and the day
  a lead came in (or closed). Managers see a sales summary per BDE (today / 7 / 30 days: new, contacted,
  converted, conversion %, deal total).
- A lost lead needs a reason; when that person writes again the same lead reopens (no second lead), kept by the
  same BDE if they are still online. Converting by a booking fills in the deal (package price, else session
  price, and what was bought); staff can record a phone/cash deal with an amount. Migration 0035_lead_deals.
- Meta prep for moving +91 75940 00774 off Zoho (Coexistence): system user mindlap-website has 774's WABA
  (27997481349919392); app "Mindlap Messaging" (1528505165963496, was "final testy", OTP uses it) has an
  Embedded Signup configuration 1096432136351868 and allows book.mindlap.in. Open: the Connect WhatsApp button
  in Settings, permanent token, Meta billing, then the switch night with Aflah. Do NOT deactivate Zoho before.

## 2026-10-25 · Claude Code · staff on @mindlap.in, Google sign-in on

- Live data: staff Ansha (psychologist, both services, Theresa's hours), Avanthika + Akhila (ccd), Nihla (bde),
  Liba (manager) added with @mindlap.in emails. Existing staff were already on @mindlap.in. Shefin (marketing)
  and Jasim (accounts) deliberately NOT staff in the booking app.
- Server: AUTH_GOOGLE_ID/SECRET = same OAuth client as Calendar (redirect /api/auth/callback/google), so
  "Sign in with Google" shows on /login. Health ok.
- Open: Christine and Jasmin are access_role manager though Aflah lists them as psychologist/therapist; Ansha is
  not mapped on the website's online-therapist list (worker/book.js ONLINE_THERAPISTS).

## 2026-10-25 · Claude Code · Google Calendar + Meet switched on

- Google Cloud project `mindlap-booking` (owner admin@mindlap.in): Calendar API on, consent screen Internal
  (only @mindlap.in accounts), OAuth web client "Mindlap booking app" with redirects
  `/api/calendar/google/callback` and `/api/auth/callback/google` on book.mindlap.in.
- Server `/opt/mindlap/app.env`: GOOGLE_CALENDAR_CLIENT_ID/SECRET and CALENDAR_ENCRYPTION_KEY added (backup
  `app.env.bak-*`), app recreated, health ok. AUTH_GOOGLE_* (Google sign-in) NOT set.
- Live data: business.meet_enabled = true; both services meeting_type = google_meet.
- Open: each psychologist connects Google Calendar (Staff > their page > Connect) with their @mindlap.in account.
  Staff login emails are still the old Gmail addresses (not changed). MCH dry run done (283 clients / 198 case
  histories / 394 notes would copy, 20 clients held back for shared/invalid phones); real copy waits for Aflah.
  Neon and Catalyst deleted. Workspace: 16 users, support@mindlap.in group with send-as.

## 2026-10-25 · Codex · cross-project security review

- Added `docs/SECURITY-REVIEW-2026-10-25.md` in both projects. Three high-priority
  findings: manager can edit an existing admin login email, booking mutations
  bypass booking permission, and Worker capture failures still confirm paid status.
- Four medium findings cover clinical permission revocation, contact lookup,
  workflow internal destinations and missing booking-app browser security headers.
- Six offline synthetic probes confirmed the paths; script is in the website repo
  at `tools/security/review-checks.cjs`. No production data or real payments touched.
- Live sampled private routes denied unauthenticated access; production npm audit
  reported no known advisories, full audit found four moderate affected dev packages
  in one esbuild chain. AWS/network/backups and legacy services need separate verification.
- All findings open. No live behaviour changed. Prioritise S1-S3 before further import.

## 2026-10-25 · Codex · shared system overview

- Added `docs/OVERVIEW.md` with Aflah's ecosystem summary, completed work, pending
  migrations, owner decisions and handover guidance; linked it from `AGENTS.md`.
- Identical overview saved in the website repo. Documentation only; live behaviour unchanged.
- Open: MCH export, dry run and Aflah's count review remain next. No migration run.

## 2026-10-25 · Claude Code · state at handover

Live (main `1d37586`):
- Case history in MCH's six steps and fields, Severe risk level, MCH session note fields, MCH client code.
- Reassigning a client's psychologist moves their open follow-up thread too.
- "Most sessions per psychologist per day" setting (set to 7), counted across services.
- Couple therapy 90 min; 30-minute gap after both services; couple packages 4/8/12.

Open:
- **MCH data import:** code ready (`scripts/import-mch.ts`, `deploy/mch/export.sql`). Next: export from the
  MCH server, dry run, show Aflah the counts, then `--commit` with `--create-missing-staff`. MCH has 303
  clients, 207 case histories, 411 session notes, 13 psychologists. Match by phone and staff name.
- Upcoming bookings stay with the old psychologist on reassignment (Aflah may want them moved).
- WhatsApp OTP via Meta (needs billing and a permanent token), Callyzer purchase on hold, Zoho CRM shutdown.
