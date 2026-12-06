# Review evidence database

_Collected 26 November 2026. Rules: nothing here is invented. Entries marked **V** were read on the source page itself, with quotes copied verbatim. Entries marked **S** come only from search-engine summaries of pages that could not be opened directly; treat them as leads, not evidence._

## Collection limits (read this first)
| Source | What happened |
|---|---|
| Apple App Store (apps.apple.com) | **Opened** (HTTP 200) for 11pets, PetDesk and VitusVet. The pages show about 10 recent reviews each. Individual star ratings were **not in the extracted text**, so they are reported as "not visible", not guessed. |
| Capterra (PetDesk, ezyVet, Provet, Shepherd) | **Blocked** (HTTP 403 to automated access). Clinic-software findings are therefore **S** only. |
| Google Play | **Read by rendering the listings in Chrome** (section G below). PetDesk's owner app was not found in the US store |
| Reddit, Quora | Searches returned **no matching threads**. Nothing is attributed to them. |
| Trustpilot (Pawp) | Search results were for similarly named companies (Pawfy, PawChamp, Pawtag); **none is attributed to Pawp**. |
| Aggregators (justuseapp, kimola) | Automated NLP scores. Not used as evidence. |

Recurrence below means independent reviews **within the pages read**, not across the whole market.

## Verified entries (V)
| ID | Competitor | Source | Review (date, reviewer) | Rating | Verbatim complaint | Version | Developer response | Resolved? | PetCare opportunity |
|---|---|---|---|---|---|---|---|---|---|
| V-01 | 11pets | [App Store](https://apps.apple.com/us/app/11pets-pet-care/id1232470530?see-all=reviews) | 10/10/2023, mendesrj, "The "new" version is totally bugged out!" | not visible | "Most of the data was not migrated." … "the data that was migrated was scrambled!" | the 2023 update | none shown | unknown | Data preservation across releases: forward-only migrations, drift check, restore drill |
| V-02 | 11pets | same | 10/10/2023, SilvaBlue98, "Update ruined my love for this app" | not visible | "they want my money to access more than one of my animals" … "I was essentially locked out of adding my data as well as retrieving my data" | the 2023 update | none shown | unknown | Never gate existing records behind a plan; multi-pet without a paywall |
| V-03 | 11pets | same | 10/26/2023, Sarah ROSENCRANS, "Was Great, Until the Update" | not visible | "Locked out of opening/viewing countless records and images." … "Sadly I’ll likely still lose years worth of history." Also: "the loss of ability to generate reports for various contexts (pet sitter, vet, etc)" | the 2023 update | 07/05/2024: "We have a new version that takes care of the issues reported and is worth another chance." | the developer says yes; unverified | Records always readable and exportable; reports for vets and sitters |
| V-04 | 11pets | same | 11/15/2023, Llaerec, "Doesn't work after upgrade" | not visible | "After the upgrade I'm unable to track her hygiene and can't even access old records easily" … "Nobody wants to pay for premium and it's too expensive!" | the 2023 update | 07/05/2024: asks them to contact support | unknown | Same as V-02 and V-03 |
| V-05 | 11pets | same | Feb 1 (year not shown), jinks4229, "Love it but…" | not visible | "the file upload does not work at all." … "I can’t upload a single thing" | not shown | Feb 6: asks them to contact support | unknown | Reliable uploads with integrity checks and clear errors |
| V-06 | PetDesk | [App Store](https://apps.apple.com/us/app/petdesk/id631377773?see-all=reviews) | 04/20/2018, RagenS1, "Nice, but needs a bit of coding help." | not visible | "There is a fairly annoying bug in that you cannot delete old messages and continue to get reminders" … "there’s no way for either myself or the practice to delete the message with reminder out of PetDesk." … "You also cannot add OTC medicines to the pet’s medicine list from the user’s side, creating an incomplete record." | not shown | none | unknown | Reminders that follow the source record; owner-entered medications |
| V-07 | PetDesk | same | 01/12/2024, Toasted1, "Good app but not without bugs." | not visible | "this app doesn’t seem to update dates if you miss a dose or off by a couple of days." … "it seems to not register that you checked the box off in a completely different date" … "Too many holes in this app to actually make it worth using, better off using reminders." | not shown | none | unknown | Record the actual date a dose was given; derive the next due date from it |
| V-08 | PetDesk | same | "Jul 22" (year not shown), Barbmac528, "Why 5 stars?" | not visible | "It’s telling me my dog should have had certain immunizations on dates that were before he was even born" … "I get the red alert saying he’s past due and it stays there indefinitely." … "There’s no way for me to make the necessary corrections." … "There’s no way for me to update his weight." | not shown | none | unknown | Owners can correct their own entries; overdue clears when recorded; weight logging |
| V-09 | PetDesk | same | 10/14/2022, DogMommaCharli, "Good but not great - Suggestion." | not visible | "I’d like to be able to “archive” a pet’s profile when they pass on rather than delete it." (also asks for plain-language lab results and weight tracking) | not shown | none | n/a (request) | Archive instead of delete; lab result explanations |
| V-10 | PetDesk | same | 05/04/2022, ER_Nurse/mom | not visible | "there isn’t a species option for “goat” “cow” “chicken” “pig” or “duck”." … "there is a glitch which will not let you advance through the rest of the pet profile" | not shown | none | unknown | Species catalog breadth; "other" must never block |
| V-11 | PetDesk | same | 09/06/2024, Jaryko, "One request." | not visible | "it would be more convenient if there was an end date was an option." | not shown | none | n/a (request) | End dates on recurring treatments |
| V-12 | PetDesk | same | 11/09/2020, JacyBates | not visible | "There isn’t an option to message my veterinarian through the app." | not shown | none | n/a | Owner–clinic messaging |
| V-13 | VitusVet | [App Store](https://apps.apple.com/us/app/vitusvet-pet-medical-records/id955252538?see-all=reviews) | 03/09/2024, AttUsrr568953, "Love it mostly" | not visible | "The one area that it seems to fall a little short is sharing medical records." … "I have tried to do this 3 times now with Vets other than my primary ones and it has never worked as I expected." | not shown | none | unknown | Sharing with any vet, including clinics not on the platform |
| V-14 | VitusVet | same | 05/08/2018, GraniteGamerBro | not visible | "the process for getting the records from the vet and into the system has been extremely frustrating" | not shown | 05/09/2018: apologises, escalates to support | unknown | Records that do not depend on a clinic integration (owner uploads, passport) |
| V-15 | VitusVet | same | 12/13/2017, Brbarlow | not visible | "I don't think a bunch of vets automatically communicate with the app yet to upload records." | not shown | offers help with records | unknown | Same as V-14 |
| V-16 | VitusVet | same | 12/27/2017, Kylie55 | not visible | "My info didn’t seem to carry across phones (I have two on the same account)." | not shown | 01/10/2018: says data is accessible across devices on the same account | unknown | Server-side source of truth, no device-local data |
| V-17 | VitusVet | same | 09/27/2018, Cjvigg | not visible | "Now if I could just get my vet to sign up with them, my appointments would sync" | not shown | none | n/a | Booking not tied to a clinic integration |

Store-level facts on the same pages:
- **11pets:** 3.3/5 from 77 ratings; in-app purchases $1.99 and $17.99.
- **PetDesk:** 4.9/5 from 514K ratings.
- **VitusVet:** 4.9/5 from 11K ratings. The latest release is labelled as the VitusVet-to-VetHero transition.

PetDesk's and VitusVet's high averages mean the complaints above are a minority of their reviews.

## Verified Google Play reviews (G)
Read on 26 November 2026 by rendering the public listings in Google Chrome (the review list is built by JavaScript, so a plain fetch shows nothing). Star ratings are from each review's "Rated N stars" label. 60 reviews were loaded per app (20 unique); listed here are the 1–3 star ones that matter for PetCare. **PetDesk's owner app was not found** in the US Play Store: the likely package ids answer 404, and search shows only "PetDesk Scribe".

| ID | App | Date | Reviewer | Stars | Verbatim (excerpt) | Developer reply | PetCare relevance |
|---|---|---|---|---|---|---|---|
| G-01 | VitusVet ([Play](https://play.google.com/store/apps/details?id=com.vitusvet.android&hl=en_US)) | November 18, 2026 | Mike Smith | 1 | "It recently changed to "The Vet Hero" and I lost everything. All of their medical records, their weight history, even the photos of each pet - all gone now." | none shown | Data survives releases (R1) |
| G-02 | VitusVet | November 14, 2026 | B | 2 | "now all of a sudden I have to log in and I have no email address associated?! what's vet hero?" | none shown | Account continuity across releases |
| G-03 | VitusVet | September 18, 2026 | Kirk Ott | 2 | "I can no longer upload or save or pics for vaccinations records under Attachments -- the 'Take Photo' and 'Choose Existing' buttons do not work at all." | none shown | Uploads that work, or fail visibly (U1) |
| G-04 | VitusVet | August 13, 2026 | S Sellers | 1 | "Adding pics to medical records for each pet has not worked for at least two years. Just shows a blank square and when sharing records several years old pics show but newer ones do not." | none shown | **Blank images** (U1); sharing includes all records (U6) |
| G-05 | VitusVet | August 5, 2023 | Outlook Outlook | 2 | "the app won't let me add pictures to the medical records. Neither the take a picture or upload a picture button works." | asks them to contact support | U1 |
| G-06 | VitusVet | September 8, 2023 | Angie Jordan Jones | 3 | "why can't I upload or take her photo to add to her account? Also, I clicked the Help button and received this error message..."Sorry, no app found to email."" | asks them to contact support | U1 |
| G-07 | VitusVet | September 22, 2019 | A Google user | 1 | "I hit Save several times - nothing happened. I hit my phone's back button and the screen shows no pets." | none shown | Failed saves must show an error (A) |
| G-08 | 11pets ([Play](https://play.google.com/store/apps/details?id=com.m11pets.elevenpets&hl=en_US)) | July 5, 2026 | Alexandra Asencio | 1 | ""There was an error! Try again later." If you like seeing these words over and over, this is the app for you. It used to be good, but now it just gives errors and locks up and is nearly unusable" | "Our team is working on it and will soon update the app." | **Errors and freezes** (A) |
| G-09 | 11pets | July 21, 2026 | Rajesh Simiyon | 1 | "App is not opening after the recent release.Its saying "unexpected error occurred"" | "the issue has been resolved" | Updates must not break the app (A) |
| G-10 | 11pets | July 18, 2026 | Abby J | 1 | "I can't access the app at all anymore. It just keeps coming up with an error message." | asks them to contact support | A |
| G-11 | 11pets | November 27, 2023 | Greg | 1 | "it keeps logging me out, and many of my reminders disappeared. Even when I do put them back in, they fail to remind me of tasks" … "the app update changed my dog's birthday and measurement preferences" | apologises; cites the urgent update | **Reminders lost or not firing**; data changed by an update (C, R1) |
| G-12 | 11pets | October 12, 2023 | Binaya Dangol | 1 | "Tasks still do not work correctly, it keeps showing me next year's tasks instead of today's or tomorrow's" | says a new version fixes it | Recurring schedules (C) |
| G-13 | 11pets | January 6, 2026 | Tory Travis | 1 | "locking me out of literally years worth of info isn't cool" | "We don’t lock users out of their data, but login issues can happen…" | Records never plan-gated (R1) |
| G-14 | 11pets | January 12, 2024 | Jonika Oh | 2 | "Free version only can access one pet record." | apologises; cites the update | **Multi-pet paywall** (E) |
| G-15 | 11pets | December 19, 2022; October 22, 2022; October 9, 2022 | Harley Davidson-Jones; M Rai; Patrick Ciuch | 1 each | "Introducing such a high premium subscription…"; "$80 annual subscription paid upfront!?"; "before they get me to pay 50€ per year to make it still accessible!!" | apologies citing a misunderstanding | Subscription frustration (PetCare has no payments) |
| G-16 | 11pets | March 5, 2025 | Alejandra Arnott | 1 | "I paid a "lifetime subscription" but only for a newer v…" (text cut off in the listing) | apologises; cites the update | Advertised features not kept |

**Recurrence (verified, Play and App Store together):**
- Blank or failed image and attachment uploads: G-03 to G-06, V-05.
- Data lost after updates: G-01, G-11, V-01 to V-04.
- Errors and freezes: G-08 to G-10.
- Paywalls on existing data or multiple pets: G-13 to G-15, V-02.
- Reminders disappearing or wrong: G-11, G-12, V-06 to V-08.

## Secondary leads (S): search summaries only, not opened
| ID | Competitor | Where (per search) | Summary as reported by the search tool | Status |
|---|---|---|---|---|
| S-01 | ezyVet | [Capterra](https://www.capterra.com/p/99977/ezyVet-Cloud-Vet-Software/reviews/) (403) | Recurring cons about slow loading at busy times and a steep learning curve; ~278 reviews, mostly positive | Unverified |
| S-02 | Provet Cloud | [Capterra](https://www.capterra.com/p/137569/Provet-Cloud/reviews) (403) | 4.1 from 88 reviews; Ease of use 3.8 (its weakest sub-score) | Unverified |
| S-03 | Shepherd | [Capterra](https://www.capterra.com/p/172485/Shepherd-App/reviews/) (403) | A mobile vet says it is hard to use on a phone; reporting could be better; 4.7 from 87 reviews | Unverified |
| S-04 | PetDesk (clinic side) | [G2](https://www.g2.com/products/petdesk/reviews) / Capterra | Clinics want to fix duplicate client accounts and wrong phone numbers themselves; reminders for already-completed items reported to support | Unverified |
| S-05 | Pawp | [BBB](https://prod.bbb.org/us/ny/brooklyn/profile/pet-insurance/pawp-inc-0121-87151121/complaints?page=6) | One 2023 complaint of a $99 charge after cancelling; the company says no app error was found | Unverified, isolated |
| S-06 | Tractive | Trustpilot (several country pages) | Subscription value disputes after device failures; also praise for refunds | Unverified; hardware, out of scope |
| S-07 | Airvet | justuseapp | One user reports no vet available, with no wait estimate, at night | Unverified, isolated |
| S-08 | General | [PetPlace vet Q&A](https://www.petplace.com/article/dogs/vet-qa-parent/vet-qa/how-do-you-get-a-copy-of-your-dogs-medical-records), [VCA](https://vcahospitals.com/know-your-pet/the-importance-of-sharing-medical-records) | Records are held per clinic; transfers mean requesting copies and waiting | Context, not a complaint |

## Hypotheses (not supported by evidence collected here)
- "Medication reminders not arriving" for the named competitors: the only sources found were app-vendor marketing pages. **Not evidenced.**
- "Duplicate notifications", "timezone problems" and "slow dashboards" for the named owner apps: **not found** in the pages read.
- Rover: not researched. It is a sitter marketplace, outside PetCare's scope.
