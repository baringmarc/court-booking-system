# Onboarding a venue (assisted)

The runbook for setting up a new Plotline venue (M41, `docs/SAAS-PLAN.md` launch checklist). Plotline builds the venue's first booking page and hands it over; the owner checks it before anyone else sees it, then we launch together.

```
1. Owner sends details  →  2. We build it (soft launch)  →  3. Owner reviews  →  4. Launch together
```

Names in **bold** are the app's own labels. Console = `https://app.plotline.fit` (platform admin sign-in). A venue's admin = `https://<subdomain>.plotline.fit/admin`.

## 1. Intake checklist (send to the owner)

Send this over Messenger or email. A message with photos is fine; we type it in.

1. **Venue name** and the **subdomain** they want (`<subdomain>.plotline.fit`: lowercase letters, numbers, hyphens).
2. **Courts:** each court's name and sport.
3. **Opening hours** for each day, and any breaks or closed days.
4. **Rates** per court, with peak and off-peak hours and prices if they differ.
5. **Booking rules** (the three fields under Settings → Booking Rules):
   - **Booking window**: how many days ahead players can book.
   - **Payment hold**: how many minutes a player has to pay and upload proof.
   - **Proof rejections allowed**: how many times a proof can be rejected before the booking is released.
6. **Where players pay:** each payment account's label (GCash, Maya, BPI…), account name, account or mobile number, and the QR image if they have one; plus anything the venue wants added to the **payment instructions** players see after booking (every venue starts with Plotline’s default, T51.1).
7. **Owner email**, and the email of each staff member who needs their own admin account.
8. Optional: **logo**, **home page banner** and **court photos**.

Chase anything missing now and note it in the log (section 5). **Item 6 can't wait:** a venue can't be published without a payment account, and the owner review (section 3) needs the published page, so don't start the build until the payment details are in (the user's call, 2026-12-04).

## 2. Build steps (Plotline, hands-on)

Start the stopwatch; log minutes per stage.

1. **Lead:** in the console's **Leads**, open the lead. Leads come only from the contact form on `plotline.fit`; the console can't add one. If the owner reached us by message, ask them to send that form (or send it for them with their details) so the venue has a lead. Set its status to **Talking** while you collect details.
2. **Create venue:** in the lead's panel, **Create venue**. Fill **Venue name**, **Subdomain**, **Timezone**, then **Create venue**. The lead becomes **Won**. The venue starts as a draft and no owner is invited yet.
3. **Open admin:** on the success line, **Open admin** (`https://<subdomain>.plotline.fit/admin`). Signed in as a platform admin you see the venue's admin pages with a **Plotline support** badge in the top bar.
4. **Enter the details**, following the dashboard's **Set up your venue** checklist (each missing item has a **Fix** link):
   - **Courts** → **Add court**: **Name**, **Sport**, **Default hourly rate**.
   - **Schedule** → **Opening hours**, then **Prices** for peak and off-peak rates.
   - **Settings** → **Payment Setup** → **Add an account** (**Label**, **Account name**, **Account or mobile number**, **QR code**); the **Payment instructions** start as Plotline’s default, so edit them only if the venue asked for changes.
   - **Settings** → **Booking Rules**: the three fields from the intake.
   - **Settings** → **Venue Profile** for the name, location and contact details; **Website Appearance** for the **Venue logo** and **Home page banner**; court **Photos** on each court's page.
5. **Publish:** when the checklist shows every required item done, **Publish venue**.
6. **Keep it private:** don't share the link. In the console's venue panel, **Showcase** stays **Not approved** (don't press **Approve showcase**). Players can book once the venue is published, so the link stays between us and the owner until the launch.
7. Open the public page (`https://<subdomain>.plotline.fit/book`) yourself and do one check: rates, hours, payment instructions.

## 3. Owner review

1. In the console's venue panel, **Owner** → **Send invite** → check the **Owner email** (seeded from the lead) → **Send invite**. The email says: set up your account, check your booking page, we launch together.
2. Ask the owner to open their booking page and check, above all:
   - the **rates** for every court and hour,
   - the **payment instructions** and account details players see,
   - court names, opening hours and photos.
3. Changes come back by message. Make them in the venue's admin (section 2, step 4), reply "done", and log each one under *details chased*.
4. Note any step the owner found confusing (the log, section 5).
5. If the owner (or a staff member) can't sign in because they forgot the password, or never set one, they press **Forgot your password?** under the admin log in (a draft page shows it under **Staff sign in**). It emails a reset link to the address on their account; the link opens a page where they press **Continue to reset your password** and choose a new one, and works once. The page says the same thing whether or not the address has an account, so check the address in the console's venue panel before asking them to try again. Supabase limits how often one address can be sent a reset (60 seconds unless the project's setting says otherwise), so a second try inside a minute sends nothing new. A link that was already used or has expired says so on its own page, with a link back to **Forgot your password?**.

## 4. Launch walkthrough (with the owner's team)

A 20–30 minute call or visit. Staff invites first: in the console's venue panel, **Staff** → **Invite staff** → **Staff email** → **Send staff invite**, one per person. Then, on the owner's own admin:

1. **Approve a payment proof.** Make a test booking on the public page and upload a proof. In **Bookings**, open it and **Approve and confirm** (or **Reject proof** to show the other path).
2. **Change a rate.** **Schedule** → **Prices**, change one hour's price, save, then check the booking page shows it.
3. **Block a court.** **Schedule** → **Closures** → pick the days, court and reason → **Add closure**; show it can be removed with **Remove closure**.

Then:

1. Cancel the test booking in **Bookings** (players can cancel online only while a booking is unpaid, so a confirmed one is cancelled by staff).
2. Announce the booking link with the owner (their page, and the booking QR card in the admin sidebar).
3. If the owner wants to appear on Plotline's public site, **Approve showcase** in the console's venue panel (only active, approved venues are listed).

## 5. The log

One row per venue, filled in as you go. Keep it in a spreadsheet the team shares.

| Date | Venue | Build min | Review min | Launch min | Details chased | Steps the owner found confusing | Notes |
|---|---|---|---|---|---|---|---|

- *Build/Review/Launch min* are hands-on minutes (sections 2, 3, 4), not elapsed days.
- *Details chased* lists each intake item we had to ask for twice.
- **Review the log after every five venues, or when two venues repeat the same chase or confusion.** The question is whether the process is predictable enough to turn into a guided self-serve flow. Assisted onboarding stays either way.
