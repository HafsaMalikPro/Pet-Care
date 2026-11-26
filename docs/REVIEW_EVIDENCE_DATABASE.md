# Review evidence database

_Collected 26 November 2026. Rules: nothing here is invented. Entries marked **V** were read on the source page itself, with quotes copied verbatim. Entries marked **S** come only from search-engine summaries of pages that could not be opened directly; treat them as leads, not evidence._

## Collection limits (read this first)
| Source | What happened |
|---|---|
| Apple App Store (apps.apple.com) | **Opened** (HTTP 200) for 11pets, PetDesk and VitusVet. The pages show about 10 recent reviews each. Individual star ratings were **not in the extracted text**, so they are reported as "not visible", not guessed. |
| Capterra (PetDesk, ezyVet, Provet, Shepherd) | **Blocked** (HTTP 403 to automated access). Clinic-software findings are therefore **S** only. |
| Reddit, Quora, Google Play | Searches returned **no matching threads or reviews**. Nothing is attributed to them. |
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
