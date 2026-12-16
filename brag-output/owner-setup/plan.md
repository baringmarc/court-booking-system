# Video #18: Set up your venue (owner walkthrough)

Idea #18 in `../video-ideas.md`, started 2026-11-26. A narrated tutorial for an owner Plotline has just invited: from the invite email to a published venue, then a tour of Settings and the day-to-day pages.

## Decisions (the user's calls, 2026-11-26)

- **One 16:9 video with YouTube chapters** (`chapters.txt`): 4:53 as built (draft v1, 2026-11-26); **6:17 as re-recorded (v2, 2026-12-16)**. Short clips can be cut from the chapters later.
- **Desktop admin only** (1280 × 800 browser window), since owners usually set up on a laptop.
- **Scope:** setup, all five Settings sections, and a quick tour of the daily pages (Dashboard with a receipt approval, Bookings, Open Play, Reports).
- **v2 (the user's calls, 2026-12-16):** re-recorded from `develop` (not `origin/master`), so it shows the branch's changes ahead of release (T51.1's default payment instructions, among others), in the new look, and adds what v1 left out: the dashboard's Today tab (Needs attention, Courts now, the timeline, Today at a glance) and Insights, walk-ins, and Rentals & Extras. The old "Day to day" chapter became five: Open play and extras, Approve a payment, Your dashboard, Walk-ins, Insights and reports.
- **Voice:** Kokoro `af_heart`, the AI voice of #17, run locally (`~/.local/share/plotline-tts/`, see `../what-is-plotline/plan.md`). The narrator speaks for Plotline and never claims to be a person; the outro says "Narrated with an AI voice · Example venue and data".
- **Venue: Dinkhaus Pickleball** (fictional, as in #2, #4, #13 and #17), owner "Rina Dizon" (`rina.dizon@example.com`).

## What is real and what is staged

- **Real:** the app (served from a worktree of `develop`, `ab011bc` at the v2 recording, with its own `npm ci`; v1 was `origin/master` at `dba035b`; `OWNER_SETUP_REF` picks the ref), the invite email's text (built by `ownerEmail` from `supabase/functions/_shared/ownerInvite.ts` in that worktree), the invite link (a real `generateLink` invite for the owner), and every click after it. The draft starts as the console leaves it: `create_venue` (name, subdomain, timezone) and the owner's membership, with no courts, hours or payment details.
- **Staged:** the mail app around the email (a generic inbox at `mail.example.com`, no provider's look); the invite link's verify step happens off camera (the local auth server only redirects to its allow list, so its tokens are moved onto `https://dinkhaus.plotline.fit/admin`, where production sends them); the recording browser maps `dinkhaus.plotline.fit` to the local server; the uploaded images are drawn (court photos, a banner, the logo, and a QR pattern that encodes nothing); the bookings in the last chapters are example data inserted after the owner publishes (at their real times, straight into `bookings`: since T37.1 a service-role move of a booking's time hits an extras trigger it may not run), with "Example receipt for a demo" on the receipt; walk-ins are turned on off camera, as Plotline's console does for a venue that asks (`enableWalkIns`), and the narration says so. Every app frame carries an "Example data" tag.
- **No reload any more:** v1 reloaded right after **Publish venue** because master's dashboard kept the draft's availability; T35.1 fixed that, so v2 films it straight through.

## Rules this video follows (from `../video-ideas.md`)

- Fees: "Venues pay no setup or monthly fee: players add a ₱10 booking fee to each online booking, and Plotline invoices you monthly for the fees you collected" (`docs/facts.json`).
- Payments: "GCash, Maya or bank". PayMongo is never mentioned (the Payment Setup page's "Online payments: Off" line is on screen but not narrated).
- Confirmation isn't automatic: the receipt is opened, checked and approved (**Approve and confirm**).
- Only what's deployed: master at recording time (v1). v2 films `develop` at the user's request, so it runs ahead of production until the next release. Re-record (step 2 below) after any change to these screens.

## Chapters and script

`narration.json` holds every line (caption and spoken spelling). The chapters: 1 Your invite email · 2 Choose a password · 3 Your setup checklist · 4 Add your courts · 5 Opening hours · 6 Payment details · 7 Publish your venue · 8 Your settings · 9 Open play and extras · 10 Approve a payment · 11 Your dashboard · 12 Walk-ins · 13 Insights and reports, between a title card (with the chapter list) and an outro card ("Questions? Reply to your invite email, or message us on Facebook.").

## Storyboard as built (v2, 6:17)

| Time | Chapter | On screen |
|---|---|---|
| 0:00 | Title card | "Set up your venue.", "From your invite email to a live booking page, in about 6 minutes.", the 13 chapters listed |
| 0:15 | 1 Your invite email | The generic inbox, the real email's subject, the attached owner guide, the one-use note, the click on **Set up your account** |
| 0:37 | 2 Choose a password | **Set your password**: both fields typed, the "/admin/login" hint, **Set password** |
| 0:54 | 3 Your setup checklist | The dashboard's "Set up your venue" (0 of 4 done), "Players can't book until the venue is published.", the Fix buttons, Fix on courts |
| 1:12 | 4 Add your courts | Court 1 (Pickleball, ₱400, a description), **Create court**, two photos uploaded; Courts 2 and 3 tagged "Sped up ×4" |
| 1:36 | 5 Opening hours | Fix → Schedule, Monday 7 AM–11 PM, **Copy to every day**, Add a break, **Review & save** → **Save changes**, then the Prices, Promos and Closures tabs |
| 2:17 | 6 Payment details | Settings → Payment Setup: GCash, Dinkhaus Pickleball, 0917 555 0188, the QR uploaded, **Add account**; Plotline's default payment instructions already filled in |
| 2:44 | 7 Publish your venue | The completed checklist, **Publish venue**, the sidebar's "Share your booking site" card with **Download QR code**, then the live home page |
| 3:06 | 8 Your settings | The five cards; Venue Profile (city and address saved), Booking Rules, Website Appearance (Court Green, a banner, the logo, four amenities), Policies & Waivers |
| 3:53 | 9 Open play and extras | Open Play's New session form; Rentals & Extras: Paddle rental, ₱50 per hour, 8 of them, **Add extra** |
| 4:21 | 10 Approve a payment | Today tab with example bookings, Needs attention's **Review** → the receipt → **Approve and confirm** → confirmed, the Bookings search and filters |
| 4:48 | 11 Your dashboard | Courts now (Paolo Cruz on Court 3), the timeline with its now line, Today at a glance |
| 5:10 | 12 Walk-ins | **+ Walk-in**, three hours tapped on Courts 1 and 2 (the hour in progress marked "now"), Carlo Mendoza, Cash, **Record walk-in** → "recorded and confirmed: 2 courts" |
| 5:32 | 13 Insights and reports | Insights: the earnings receipt, the chart against last month, booked hours and courts ranked; Reports' Statement tab (this month's fees) |
| 6:00 | Outro | "You're ready for bookings.", "Questions? Reply to your invite email, or message us on Facebook.", plotline.fit, the AI-voice note |

Every line is a burned-in caption except the outro's last one, whose words are on the card itself.

## How it is made

| File | What |
|---|---|
| `owner-setup-16x9.mp4`, `poster-16x9.jpg` | The video, and its poster (the title card during the second intro line: `stills.mjs <dir> intro2`, saved as JPEG) |
| `chapters.txt` | YouTube chapter timestamps (written by `render.mjs`) |
| `narration.json` | The script, by chapter |
| `voice.py` | Voices the script with Kokoro into `rec/voice/` (a WAV per line, `durations.json`, `preview.wav`) |
| `stage.mjs` | The `develop` worktree (`OWNER_SETUP_REF`), the HTTPS dev server and the recording browser; makes the draft and always cleans up |
| `demo-venue.mjs` | The draft and invite (`createDraft`), the uploaded images, the example bookings (`addExampleBookings`), walk-ins on (`enableWalkIns`), and the checked cleanup (`removeVenue`) |
| `inbox.mjs` | The generic inbox around the real invite email |
| `recorder.mjs` | Chrome screencast frames, marks, each frame's address, camera focus points and click times |
| `record.mjs` | The owner's actions, one take per chapter, each line paced to its voice |
| `timeline.mjs` | Scenes, footage segments (each line's footage fitted to its voice), the camera, captions |
| `index.html` | The composition; `renderAt(t)` draws a frame |
| `audio.mjs` | The voice, levelled and limited, over a quiet F major bed that ducks under it, with chapter chimes and click ticks |
| `render.mjs`, `stills.mjs`, `sheet.mjs` | Frame capture and mux (about −16 LUFS), still checks, contact sheets of a take |
| `app.css`, `logo.svg` | From `../what-is-plotline/` |
| `rec/` (not committed) | Recordings, voice, soundtrack, the drawn images, the TLS certificate |

## Rebuild

```bash
# 1. Voice (only when narration.json changes)
~/.local/share/plotline-tts/venv/bin/python brag-output/owner-setup/voice.py

# 2. Footage (local stack running; about 7 minutes, the first run longer for npm ci)
node scripts/with-lock.mjs node brag-output/owner-setup/record.mjs

# 3. Sound and pictures
python3 -m http.server 8765 --bind 127.0.0.1        # from the repo root
node brag-output/owner-setup/audio.mjs
node brag-output/owner-setup/render.mjs
```
