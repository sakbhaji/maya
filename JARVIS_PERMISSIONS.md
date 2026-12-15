# Guruji Travel JARVIS / MAYA — Authorized Permissions & Capabilities Manifest

This manifest defines all integrations, data access permissions, and mandatory approval gates granted to JARVIS / MAYA for Guruji Travel.

## 1. Authorized Google Services (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, Multi-Account OAuth 2.0)
- **Gmail (`gmail.modify`, `gmail.send`)**:
  - Read inbox, unread counts, important emails, customer enquiries, and promotional/spam counts.
  - **Calm Display Rule**: Surface only important emails requiring attention on screen. For non-important/promotional/unnecessary emails, report the count (e.g. "You have 35 promotional emails — can I delete them?") and wait for explicit approval before deleting.
  - Actions: Read, summarize, draft, reply, archive, and delete/bulk-cleanup (requires explicit approval).
- **Google Calendar (`calendar`)**:
  - Read today's meetings, upcoming appointments, reminders, available time slots, and next meeting countdown.
  - Actions: Schedule, reschedule, and cancel meetings.
- **Google Contacts (`contacts`)**:
  - Read total contacts, new customer contacts, recently added contacts, and detect duplicates.
  - Actions: Search, add, edit, and merge contacts (merge requires approval).
- **Google Drive (`drive`)**:
  - Read total files/folders, recent & important business documents, storage quota, and large/duplicate files.
  - Actions: Search, summarize, organize, and manage files (deletion requires approval).
- **Google Sheets (`spreadsheets`, `drive.readonly`)**:
  - List connected spreadsheets, read/append lead and business report snapshots, track last sync time and failures.
- **Google Tasks (`tasks`)**:
  - Read today's, upcoming, completed, and overdue tasks; create and complete tasks; suggest AI priorities.
- **Google Ads (`adwords` + `GOOGLE_ADS_DEVELOPER_TOKEN`)**:
  - Read active campaigns, budget, spend, clicks, impressions, CTR, CPC, conversions, cost per conversion, and generate AI recommendations.
  - Any budget change or campaign activation requires explicit client approval.
- **Google Analytics GA4 (`analytics.readonly` + `GA4_PROPERTY_ID`)**:
  - Read website visitors, active users, traffic sources, popular pages, conversions, engagement rate, and daily/weekly/monthly trends.

## 2. Meta Ads & Social Auto-Reply (Preserved)
- Facebook & Instagram Comments, Ad Comments, and DMs via Graph API `v27.0`.
- Meta Ads live metrics, audience demographics (regions, age/gender, platforms), and AI Campaign creation directly inside MAYA AI Chat (uploading JPG/PNG posters → Creator → Critic → Policy Validation → mandatory Client Approval → `PAUSED` Meta draft).

## 3. Multi-File Workspace inside MAYA AI Chat
- Clients can attach **Images** (JPG/PNG/WEBP), **Documents** (PDF/DOC/DOCX/TXT), and **Spreadsheets** (XLSX/XLS/CSV) directly in MAYA chat to draft campaigns, analyze itineraries/leads, or supply invoice templates.

## 4. PDF Invoice Generation & Delivery Skill
- Generate professional PDF invoices from natural-language instructions (uses Guruji Travel's clean basic invoice template by default; supports custom client templates when provided).
- Deliver PDF invoices via **Email (Gmail with PDF attachment)** and/or **WhatsApp** (WhatsApp Cloud API or direct pre-filled WhatsApp link with hosted PDF URL).

## 5. Mandatory Approval Gates (Never Bypass)
1. Destructive actions & bulk deletion (e.g., deleting promotional emails or Drive files).
2. Advertising expenditure, budget changes, or publishing/activating Meta or Google Ads.
3. Permanent CRM record deletion.
4. External payment execution (never authorized).
