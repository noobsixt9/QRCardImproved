# Feature Contract: Privacy, Where-We-Met, Business, Student, Nepali, Event Mode, Outdated Card

Shared agreement between backend and frontend. The database fields already exist
(see `Backend/prisma/schema.prisma`: Profile, Contact, PrintingOrder, AccessRequest) and are pushed locally.
All responses use the existing envelope `{ success, data, message }`.

## Field shapes (JSON columns on Profile)

- `profile_type`: `"PERSONAL" | "BUSINESS" | "STUDENT"` (default PERSONAL)
- `privacy`: `{ phone: "public"|"request"|"hidden", public_email: "public"|"hidden", website: "public"|"hidden", address: "public"|"hidden" }`
  Missing object or missing key means "public".
- `business`: `{ hours: [{ day: 0..6 (0 = Sunday), closed: boolean, open: "HH:MM", close: "HH:MM" }], map_url: string, items_title: "Menu"|"Price List"|"Services", items: [{ name, price, note }] (max 40), payment_label: string }`
- `payment_qr_url`: string | null (uploaded image of the owner's Fonepay/eSewa/Khalti QR)
- `student`: `{ institution, program, graduation_year, skills: string[] (max 20), projects: [{ title, url, description }] (max 8) }`
- `cv_url`: string | null (uploaded PDF)
- `event_mode`: `{ name: string (required, max 80), label: string (button text, max 40), url: string (optional link), ends_at: ISO datetime (required) } | null`
  "Active" means the object exists and `ends_at` is in the future.
- `full_name_ne`, `job_title_ne`, `company_ne`: string | null (Devanagari)
- `follow_up_days`: integer 0..30, default 3 (0 = reminders off)

## Profile endpoints

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/api/profile` | yes | Returns the profile row including all new fields. |
| PUT | `/api/profile` | yes | Also accepts every field above. Empty strings for the `_ne` fields are stored as null. `event_mode: null` clears it. |
| POST | `/api/profile/payment-qr` | yes | multipart, field name `file`, JPEG/PNG/WebP up to 2 MB. Returns the profile. |
| DELETE | `/api/profile/payment-qr` | yes | Returns the profile. |
| POST | `/api/profile/cv` | yes | multipart, field name `file`, PDF up to 5 MB. Returns the profile. |
| DELETE | `/api/profile/cv` | yes | Returns the profile. |
| GET | `/api/profile/printed-card` | yes | See "Outdated card". |
| GET | `/api/profile/access-requests` | yes | `[{ id, name, contact, message, status, created_at, decided_at }]`, newest first. |
| PATCH | `/api/profile/access-requests/:id` | yes | Body `{ status: "APPROVED" | "DENIED" }`. Returns the updated request. |
| DELETE | `/api/profile/access-requests/:id` | yes | |
| GET | `/api/profile/public/:username?access=<token>` | no | See "Public profile". |
| POST | `/api/profile/public/:username/access-request` | no | Body `{ name (required), contact (required: visitor's phone or email), message? }`. 201 `{ token, status: "PENDING" }`. 400 unless the owner's phone privacy is "request". Rate limited. |
| GET | `/api/profile/public/:username/access-request/:token` | no | `{ status, phone }` where `phone` is only present when APPROVED. |

### Public profile response additions

`GET /api/profile/public/:username` keeps its current fields and adds:

- `full_name_ne`, `job_title_ne`, `company_ne`
- `profile_type`
- `phone_access`: `"public" | "request" | "hidden" | "granted"`. `phone` is null unless public, or the `access` token belongs to an APPROVED request (then `"granted"`).
- `public_email`, `website`, `address` are null when hidden.
- `business` and `payment_qr_url`: only when `profile_type` is BUSINESS, otherwise null.
- `student` and `cv_url`: only when `profile_type` is STUDENT, otherwise null.
- `event`: `{ name, label, url, ends_at }` when event mode is active, otherwise null.

Hidden values must never be sent to the browser.

### Outdated card

`GET /api/profile/printed-card` compares the newest non-cancelled order that has a `profile_snapshot`
with the current profile:

```
{ has_order: boolean, order_id, ordered_at, status,
  outdated: boolean,
  changed: [{ field: "phone", label: "Phone", printed: "old value", current: "new value" }] }
```

Compared fields: full_name, job_title, company, phone, public_email, website, full_name_ne, job_title_ne, company_ne.
`has_order` is false (and `changed` empty) when no order carries a snapshot.
New orders store `profile_snapshot` automatically at creation.

## Contacts

Serialized contact gains: `metAt` (string, "" when unset), `metOn` (ISO string | null),
`followUpAt` (ISO string | null), `followUpDone` (boolean), `followUpDue` (boolean: has a date, it has passed, not done).

- `POST /api/contacts` and `PATCH /api/contacts/:id` accept `metAt`, `metOn` (ISO | null), `followUpAt` (ISO | null), `followUpDone`.
- On create, when `followUpAt` is not sent and the owner's `follow_up_days` > 0, it defaults to now + that many days; `metOn` defaults to now.
- The public exchange form (`POST /api/contacts/public/:username`) stamps `met_at` with the active event name (if any),
  `met_on` with now, and the default follow-up date.
- `POST /api/contacts/bulk` gains the action `follow_up_done`.

## Drafts

Profile edits are saved to a draft and only reach the public page when the owner publishes.
The draft lives on the profile row: `draft` (JSON, only the fields that differ from live, or null)
and `draft_updated_at`. Nothing in it is ever returned by a public route.

**Drafted fields (the profile's content):** `full_name`, `job_title`, `company`, `bio`, `phone`, `public_email`,
`website`, `address`, `social_links`, `full_name_ne`, `job_title_ne`, `company_ne`, `profile_type`, `privacy`,
`business`, `student`, `appearance`.

**Saved live, never drafted:** uploads (`avatar_url`, `payment_qr_url`, `cv_url`), `event_mode`, `is_public`,
`lead_capture_enabled`, `follow_up_days`, and Links (their own table).

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/api/profile` | yes | Live profile as before, plus `draft` (object or null), `draft_updated_at` (ISO or null) and `has_draft` (boolean). Every other owner route that returns the profile row (PUT, avatar, payment QR, CV) carries the same three fields. |
| PUT | `/api/profile/draft` | yes | Body: any subset of the drafted fields, validated by the same rules as `PUT /api/profile`. Merged into the stored draft. Returns the profile with the draft fields above. |
| POST | `/api/profile/publish` | yes | Applies the draft through the normal update path (same normalisation, completeness rescored), clears it, and returns the profile plus `published_fields: string[]`. 400 when there is no draft. |
| DELETE | `/api/profile/draft` | yes | Discards the draft. Returns the profile. |
| GET | `/api/profile/preview` | yes | The owner's own page in the exact public response shape, with the draft applied on top of live, plus `preview: true` and `has_draft`. |
| PUT | `/api/profile` | yes | Unchanged: saves live at once. Used for the fields that are never drafted, and still accepts the drafted ones for older clients. It does not touch the draft. |

Rules:

- **Only what differs is kept.** After each merge, any drafted value equal to the live value is dropped
  (deep comparison; `null`, `""` and a missing key are the same), so setting a field back to its live value
  removes it from the draft. When nothing is left, `draft` is null and `has_draft` is false. The same check
  runs on read, so a draft that live has since caught up with is not reported.
- **Same normalisation as live.** A drafted website or social link gains `https://`, and empty strings become
  null, before the comparison and before storing.
- **Privacy** in a draft is always the full four-key object: the sent keys merged over the live privacy and
  any privacy already drafted.
- **Fields that cannot be drafted** are refused with 400 and named in `message`
  (`These fields cannot be saved to a draft: is_public. They are saved live with PUT /api/profile.`);
  `errors` lists them as `{ field, message }`. Invalid values get the usual 400 `Validation failed` with `errors`.
- **Public routes serve live data only.** `GET /api/profile/public/:username` never reads the draft,
  whatever query string or token is sent with it.
- **Preview** is reachable only with the owner's token and always returns that token's own profile.
  It applies the same privacy rules as the public route (the drafted privacy, when there is one): hidden values
  are null and a phone number kept on request is not sent. It records no scan event and does not change scan counts.

Frontend: `/u/<username>?preview=1` asks for the preview. It is shown (with a "Preview — Only You Can See This"
banner, and with Exchange Contact, number requests and click tracking switched off) only when the signed-in
account owns that username; anyone else gets the normal live page with a short notice.
