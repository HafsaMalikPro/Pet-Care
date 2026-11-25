# PetCare — Project Documentation

> **Product requirements, software architecture and implementation reference**
> Web platform only · Next.js + NestJS + PostgreSQL · Modular monolith

| Field | Value |
|---|---|
| Product | PetCare |
| Category | Pet HealthTech + Veterinary Practice Management + Pet Lifestyle Management |
| Platform | Responsive web application (desktop, tablet, mobile browser). **No native Android or iOS app.** |
| Launch strategy | Worldwide-ready architecture |
| Source of truth | `Pet care.pdf` (69 pages), "PetCare – Complete Product & Development Specification / Claude Code implementation brief" |
| Document type | PRD + Software Architecture Specification + Implementation Brief (consolidated) |
| Audience | Developers, AI coding agents, product owners, QA, DevOps |

---

## How to read this document

- **Source traceability.** Requirements cite their origin in the source PDF as `(Src: Part N)`. The PDF has an introductory research section (§1–§5) followed by the formal spec (Parts 1–36). Citations like `(Src: Intro §4)` refer to the introductory section.
- **Requirement keywords.** **MUST** = mandatory per the source; **SHOULD** = recommended/suggested in the source; **MAY** = optional per the source.
- **Requirement IDs.** Functional requirements use `FR-<MODULE>-<NN>`, non-functional requirements use `NFR-<AREA>-<NN>`. Use these IDs in tickets, commits and tests.
- **Annotations.** Anything that is **not** stated in the source is explicitly marked:
  - `[GAP]`: information the source omits that implementation needs.
  - `[AMBIGUITY]`: source text that allows more than one interpretation.
  - `[SUGGESTION]`: a recommendation from this document's author, **not** a requirement. Confirm it with the product owner before building.
- Every gap and ambiguity is consolidated in **[§24 Gaps, Ambiguities & Recommendations](#24-gaps-ambiguities--recommendations)**.

---

## Table of Contents

1. [Project Overview & Objectives](#1-project-overview--objectives)
2. [Problem Statement & Proposed Solution](#2-problem-statement--proposed-solution)
3. [Market & Competitive Context](#3-market--competitive-context)
4. [User Roles & Permissions](#4-user-roles--permissions)
5. [Core User Workflows](#5-core-user-workflows)
6. [Functional Requirements by Module](#6-functional-requirements-by-module)
7. [State Machines](#7-state-machines)
8. [Non-Functional Requirements](#8-non-functional-requirements)
9. [Technical Architecture](#9-technical-architecture)
10. [Frontend Specification](#10-frontend-specification)
11. [Backend Specification](#11-backend-specification)
12. [Database Design](#12-database-design)
13. [API Specification](#13-api-specification)
14. [Integrations](#14-integrations)
15. [Background Jobs & Reminder Engine](#15-background-jobs--reminder-engine)
16. [Security Requirements](#16-security-requirements)
17. [Scalability & Performance](#17-scalability--performance)
18. [Testing Strategy](#18-testing-strategy)
19. [Seed Data & Clinical Content Rules](#19-seed-data--clinical-content-rules)
20. [Observability, Deployment & Operations](#20-observability-deployment--operations)
21. [Development Roadmap](#21-development-roadmap)
22. [Acceptance Criteria & Definition of Done](#22-acceptance-criteria--definition-of-done)
23. [Future Enhancements](#23-future-enhancements)
24. [Gaps, Ambiguities & Recommendations](#24-gaps-ambiguities--recommendations)
25. [Appendix A: Source Coverage Matrix](#appendix-a-source-coverage-matrix)
26. [Appendix B: Glossary](#appendix-b-glossary)

---

## 1. Project Overview & Objectives

### 1.1 What is PetCare?

PetCare is a **complete, worldwide, web-based pet health and veterinary management ecosystem**. Pet owners use it to manage their pets' entire lives, and veterinary clinics use it to run their complete operations. It connects pet owners, veterinary professionals and clinics through a **shared, permission-controlled platform** and a **single secure backend**. (Src: Intro §1, Part 1.1)

**Central product promise:**

> *"Everything your pet needs, in one place — from everyday care to professional veterinary treatment."* (Src: Part 1.1)

**One connected platform where** (Src: Intro §1):

- Pet owners manage their pets' complete lives.
- Owners discover veterinary clinics and book appointments.
- Veterinarians manage consultations and electronic medical records.
- Clinics manage staff, appointments, billing, laboratory work and inventory.
- Owners and clinics share authorized medical information.
- Caregivers coordinate feeding, medication, exercise and appointments.

### 1.2 What PetCare is NOT

PetCare must **not** be reduced to any one of these (Src: Part 1.1):

- A pet vaccination reminder website.
- A pet weight tracker.
- A pet GPS tracker.
- A veterinary appointment booking website.
- A basic veterinary clinic CRM.

It must combine the most valuable capabilities of these products into one connected ecosystem.

### 1.3 Two connected product experiences

```mermaid
flowchart LR
    subgraph B2C["A. Pet Owner Platform (B2C)"]
        O1[Pet profiles & multi-pet]
        O2[Health & medical history]
        O3[Clinic & vet discovery]
        O4[Booking]
        O5[Medication / vaccination tracking]
        O6[Nutrition, weight, activity, grooming]
        O7[Caregivers & household]
        O8[Reports & reminders]
    end
    subgraph B2B["B. Veterinary Clinic Platform (B2B)"]
        C1[Registration & verification]
        C2[Branches, doctors, staff]
        C3[Scheduling & calendar]
        C4[EMR & consultations]
        C5[Prescriptions, lab, pharmacy]
        C6[Inventory, billing, payments]
        C7[Follow-ups & client communication]
        C8[Analytics & reporting]
    end
    API[(Single secure backend<br/>NestJS API + PostgreSQL)]
    B2C <--> API
    B2B <--> API
    Admin[Platform Admin Dashboard] <--> API
```

**A. Pet Owner Platform (B2C).** Owners MUST be able to (Src: Part 1.2A):

| # | Capability |
|---|---|
| 1 | Create and manage pet profiles |
| 2 | Manage multiple pets |
| 3 | Track health and medical history |
| 4 | Store medical documents |
| 5 | Track medications and vaccinations |
| 6 | Find veterinary clinics |
| 7 | Discover veterinarians |
| 8 | Check available appointments |
| 9 | Book, cancel and reschedule appointments |
| 10 | Communicate with clinics |
| 11 | Access prescriptions and laboratory results |
| 12 | Manage feeding and nutrition |
| 13 | Track weight, activity and grooming |
| 14 | Manage multiple caregivers |
| 15 | Generate downloadable medical reports |
| 16 | Receive personalized care reminders |

**B. Veterinary Clinic Platform (B2B).** Clinics get a separate professional dashboard for (Src: Part 1.2B):

| # | Capability | # | Capability |
|---|---|---|---|
| 1 | Clinic registration and verification | 11 | Prescriptions |
| 2 | Multiple branches | 12 | Laboratory orders and results |
| 3 | Doctor and staff management | 13 | Pharmacy management |
| 4 | Appointment scheduling | 14 | Inventory |
| 5 | Patient registration | 15 | Billing and invoices |
| 6 | Electronic medical records (EMR) | 16 | Payments |
| 7 | Consultations | 17 | Follow-up management |
| 8 | Clinical examination records | 18 | Client communication |
| 9 | Diagnoses | 19 | Analytics and reporting |
| 10 | Treatment plans | | |

**Cross-cutting rules** (Src: Part 1.2):

- Both platforms MUST communicate through the **same secure backend**.
- A pet owner MUST NOT need a separate pet profile for every clinic. One pet identity serves all clinics.

### 1.4 Objectives

Drawn from the source's strategy statements (Src: Intro §4, Part 36 final instruction):

1. **Solve real workflow problems rather than piling on features.**
2. Make **health, appointment and clinic systems exceptionally reliable** in the first release.
3. Deliver **medical-record portability**: the owner-controlled, clinic-independent Universal Pet Medical Passport.
4. Guarantee **appointment accuracy**: no double booking, no ambiguous statuses, no stale reminders.
5. Build **security** into the architecture.
6. Provide a **beautiful, modern user experience**.
7. Build a **real veterinary and pet-care SaaS ecosystem, not a demo application**. Every step persists real data.

### 1.5 Primary users

Pet owners, veterinary clinics, veterinarians, clinic staff, caregivers and platform administrators (Src: Part 0 header). The 13 formal roles are in [§4](#4-user-roles--permissions).

---

## 2. Problem Statement & Proposed Solution

### 2.1 Problem statement

The pet-care software market is **fragmented across specialist products** (Src: Intro §1):

| Segment | Example products |
|---|---|
| Clinic-connected pet care | PetDesk, VitusVet |
| GPS & activity tracking | Tractive |
| Online veterinary access | Pawp, Airvet |
| Health & care records | 11pets |
| Pet-care services marketplace | Rover, Wag! |
| Products, pharmacy & services | Chewy |
| Dog training | Dogo, Puppr |
| Veterinary practice management (PIMS) | ezyVet, Provet, Shepherd |

As a result:

- An owner's pet records are **scattered across clinics** and are often **dependent on one clinic's system**.
- Owners **re-enter the same medical details** repeatedly, and clinic staff do duplicate data entry.
- Reminders **go stale**: completed appointments keep sending reminders.
- Medical documents and lab results get **lost or display incorrectly**.
- Apps are **unreliable** (freezing, failure to save).
- Subscriptions involve **hidden renewals and hard cancellation**.
- Core features are tied to **expensive hardware** (GPS).
- Care advice is **generic** rather than pet-specific.
- Pet care is **single-user**, with no household collaboration.

### 2.2 Proposed solution

Connect these separate experiences through **a single pet identity, a portable medical history, an owner dashboard and a clinic-management platform** (Src: Intro §1), all on one secure, permission-controlled backend.

### 2.3 Competitor weakness → PetCare solution → success criteria

These success criteria are the measurable acceptance targets for each differentiator (Src: Intro §4).

| # | Competitor weakness / market gap | PetCare solution | Measurable success criterion |
|---|---|---|---|
| 1 | Clinic-dependent records | Independent medical passport | Owner can export all records |
| 2 | Missing lab results | Permanent document history | Verified files remain retrievable |
| 3 | Broken image uploads | Reliable document service | Upload and download integrity tests pass |
| 4 | Repeated reminders | Event-driven reminder engine | Completed events stop obsolete reminders |
| 5 | Confusing appointments | Clear booking states and times | No ambiguous appointment confirmations |
| 6 | Poor synchronization | Centralized event processing | No duplicate or lost critical events |
| 7 | Expensive GPS subscriptions | Hardware-independent core product | Core care features work without hardware |
| 8 | Generic care advice | Species and life-stage personalization | Recommendations use validated data |
| 9 | Fragmented clinic software | Connected PIMS | Complete consultation-to-invoice workflow |
| 10 | Manual medication tracking | Prescription-linked dose tracking | Every dose has an auditable status |
| 11 | Difficult data sharing | Time-limited, permission-based sharing | Owners can revoke access |
| 12 | Unclear subscriptions | Transparent pricing and cancellation | Self-service cancellation works |
| 13 | Repeated data entry | Reusable pet and medical profiles | Less duplicate information |
| 14 | Single-user limitations | Household collaboration | Multiple caregivers share one pet profile |

> `[AMBIGUITY]` Row 8, "Recommendations use validated data", has no defined validation process or data source list. See GAP-21.

### 2.4 The 10 signature features

(Src: Intro §4)

| # | Feature | Definition |
|---|---|---|
| 1 | **Universal Pet Medical Passport** | Every pet gets a portable, downloadable medical history. |
| 2 | **Complete Veterinary Booking** | Discover clinics, doctors, services and available appointments. |
| 3 | **Full Clinic Management** | Scheduling, EMR, consultations, lab orders, pharmacy, billing and inventory. |
| 4 | **Smart Reminder Synchronization** | Reminders automatically follow appointment, vaccine and prescription changes. |
| 5 | **Verified Medical Documents** | Every document has an author, timestamp, status and version history. |
| 6 | **Household Care Collaboration** | Owners and authorized caregivers share responsibilities. |
| 7 | **Pet Life-Stage Engine** | Care workflows adjust for species, breed, age and life stage. |
| 8 | **Veterinary Teleconsultations** | Optional consultations with appropriately licensed professionals. |
| 9 | **Health Analytics** | Weight, medication, laboratory and health-history trends. |
| 10 | **Transparent Subscription System** | Useful free functionality, no hidden renewal, easy cancellation. |

### 2.5 First-class product modules (differentiators)

These 15 capabilities MUST be built as **first-class modules** (Src: Part 3.1):

1. Universal Pet Medical Passport
2. Independent Medical Records
3. Complete Veterinary Appointment Booking
4. Veterinary Clinic Management
5. Electronic Medical Records
6. Medication and Prescription Management
7. Laboratory Management
8. Pet Health Timeline
9. Household Collaboration
10. Pet Life-Stage Management
11. Nutrition and Feeding
12. Weight and Activity Analytics
13. Grooming and Dental Care
14. Veterinary Teleconsultation
15. Transparent Billing and Subscription Management

> `[GAP]` Items 10 (Pet Life-Stage Management) and 14 (Veterinary Teleconsultation) are first-class modules, but the source gives them no module folder, tables, routes or API endpoints. See GAP-01 and GAP-03.

### 2.6 Explicit first-release exclusions

The first release MUST NOT build (Src: Intro §4):

- GPS hardware
- A pet marketplace
- Insurance underwriting
- An AI diagnosis engine

These can be future integrations. *"First make the health, appointment and clinic systems exceptionally reliable."*

---

## 3. Market & Competitive Context

This section gives developers product context. None of it is a functional requirement, except the research rules in §3.6.

### 3.1 Market indicators

(Src: Intro §3, Part 2.1)

| Indicator | Value | Source |
|---|---|---|
| U.S. pet-owning households (2025) | 95 million | APPA: https://americanpetproducts.org/industry-trends-and-stats |
| U.S. pet-industry expenditure (2025) | $158 billion | APPA |
| U.S. pet-industry forecast (2026) | $165 billion | APPA |
| U.S. dog-owning households | 58.9 million | AVMA 2026 sourcebook: https://www.avma.org/resources-tools/reports-statistics/us-pet-ownership-statistics |
| U.S. cat-owning households | 46 million | AVMA 2026 sourcebook |
| European pet-owning households | 140 million (49% of covered region) | FEDIAF: https://europeanpetfood.org/about/statistics/ |
| Practices using client communication tools | 76% | 2026 veterinary practice report (Instinct Science) |
| Practices using cloud-based PIMS/EMR | 44% | 2026 veterinary practice report (Instinct Science) |

> The source states these are **market indicators, not a forecast of PetCare's revenue or adoption**. Adoption and willingness to pay **must be validated**.

### 3.2 Target customer segments

(Src: Part 2.2, Intro §3)

| Target audience | Their problem | PetCare opportunity |
|---|---|---|
| Multi-pet households | Separate records and reminders | One dashboard for every pet |
| Chronic-condition pet owners | Frequent tests, medicines and appointments | Longitudinal medical records |
| First-time pet owners | Lack of organized care guidance | Guided onboarding and care plans |
| Senior-pet owners | Multiple medications and follow-ups | Senior-care tracking |
| Owners managing recurring medications | Manual tracking | Prescription-linked dose tracking |
| Busy professionals | Forgetting daily care tasks | Shared reminders and automation |
| Families sharing pet responsibilities | Coordination | Household collaboration |
| Pet parents with multiple vets | Records scattered across clinics | Portable medical passport |
| Independent veterinary clinics | Manual scheduling and recordkeeping | Complete clinic software |
| Veterinary hospitals | Complex workflows | Advanced PIMS |
| Pet sitters and caregivers / pet-care businesses | Incomplete care instructions | Permission-based care sharing |
| Breeders and rescues | Multiple animals and ownership transfers | Organization and pet-transfer workflows |

> `[GAP]` "Organization and pet-transfer workflows" for breeders and rescues appears only in the market section. The functional spec has no ownership-transfer requirement. See GAP-10.

### 3.3 Initial niche (priority)

**Multi-pet owners + chronic-condition pet owners + independent veterinary clinics.** (Src: Intro §3, Part 2.2)

Rationale:

1. Usage is repeated rather than occasional.
2. They have real reasons to store medical history.
3. They need reminders, reports and follow-up appointments.
4. Clinics can create recurring B2B revenue.
5. The clinic–owner connection gives PetCare a stronger reason to exist than a simple pet tracker.

### 3.4 Top-10 competitor landscape

The ranking reflects **relevance to PetCare**, not download counts. Ratings are **point-in-time platform snapshots** from the source. They are not fixed statistics. (Src: Intro §2, Part 2.3)

| # | Competitor | Position | Snapshot ratings (per source) | Strengths | Reported negatives | PetCare improvement |
|---|---|---|---|---|---|---|
| 1 | **PetDesk** | Clinic–owner connection | GP ≈4.8/5, 31.7K reviews, 1M+ downloads; AS ≈4.9/5, 507K ratings | Appointment requests, reminders, prescription requests, provider management, calendar sync, clinic communication | Completed appointments left repeated reminders active (review, 19 Mar 2025); functionality relies on participating clinics; reminder sync frustration | Event-linked reminders, appointment status sync, independent records, clinic-independent booking discovery, full appointment lifecycle, better status visibility |
| 2 | **VitusVet** | Medical records | GP ≈4.6/5, 8.26K reviews, 100K+; AS ≈4.9/5, 11K | Medical records, vaccination history, weight, medications, microchip, insurance, document access, clinic connection | Lost access to lab results for 3 cats with kidney disease (28 Mar 2026); record photos blank, newer images not sharing (13 Aug 2026); clinic-connected limits | Persistent document storage, lab-result version history, downloadable reports, passport exports, file versioning, verified record ownership, tested secure file-sharing |
| 3 | **11pets** | Pet health management | GP ≈2.2/5, 5.69K reviews, 500K+ | Medication reminders, appointments, measurements, profiles, multi-pet, care-business functions | Repeated errors, freezing, problems saving (5 Jul 2026); low overall rating suggests reliability opportunity | Offline-safe drafts, retryable sync, autosave, error monitoring/recovery, background sync, tested migrations, automated backup and restore testing |
| 4 | **ezyVet** | Cloud veterinary PIMS | N/A (business software) | Structured records, diagnostics, scheduling, billing, inventory, client communication, online booking, 100+ integrations | Focus is clinic operations, not an owner-controlled ecosystem | Combine clinic ops with independent pet records, owner + clinic dashboards, multi-pet households, portable passports |
| 5 | **Provet** | Veterinary PIMS | N/A; 3,000+ practices, 150+ integrations per its site | Scheduling, records, invoicing, payments, online booking, diagnostics, analytics, AI-assisted workflows | n/a | Accessible owner experience, shared household care, portable records, clinic discovery, unified lifestyle + medical |
| 6 | **Shepherd** | Veterinary PIMS | N/A | SOAP records, patient status dashboard, AI-assisted documentation, treatment workflow | n/a | Connect clinical documentation to the owner's full pet profile, independent records, family collaboration, owner-facing booking and follow-up |
| 7 | **Tractive** | GPS & activity | GP ≈4.7/5, 133K reviews, 1M+; Trustpilot ≈5% 1★ / 2% 2★ (company-level) | GPS, virtual fences, escape alerts, location history, activity/health monitoring | Inaccurate GPS, false alerts, connectivity, subscription cost, support delays | Core works without GPS; optional GPS later; show hardware connection and accuracy status; never advertise guaranteed GPS accuracy |
| 8 | **Pawp** | Online vet care | GP ≈4.7/5, 6.05K, 100K+; AS ≈4.9/5, 15K | 24/7 vets and nurses via video/text | Unclear visit timing, vague UI (13 Jan 2025); generic questions, excessive reminders (8 Mar 2025); renewal charge, cancellation/refund (20 Oct 2023) | Pet-specific check-up questions, configurable reminder frequency, clear appointment times, transparent renewals, optional telehealth tied to history |
| 9 | **Airvet** | Virtual vet care | GP ≈4.9/5, 1.18K, 100K+ | 24/7 virtual access, video and chat, on-demand | Virtual-only proposition | Virtual consultations as one part of a permanent care journey, with follow-up records and clinic integration |
| 10 | **Rover** | Pet-services marketplace | GP ≈4.5/5, 47.4K, 5M+; AS ≈4.9/5, 520K | Sitter/walker discovery, booking, boarding, drop-ins | Customer support, pricing/fees, communication | Verified caregiver access to routines, authorized medical info, medication and feeding instructions, care logs, care handover, ownership-controlled access |

GP = Google Play, AS = Apple App Store.

**Competitor reference URLs** (Src: Part 2.3):

| Competitor | Link(s) |
|---|---|
| PetDesk | https://play.google.com/store/apps/details?id=com.locai.petpartner · https://apps.apple.com/us/app/petdesk/id631377773 |
| VitusVet | https://play.google.com/store/apps/details?id=com.vitusvet.android · https://apps.apple.com/us/app/vitusvet-pet-medical-records/id955252538 |
| 11pets | https://play.google.com/store/apps/details?id=com.m11pets.elevenpets |
| ezyVet | https://www.ezyvet.com/ |
| Provet | https://www.provet.com/ |
| Shepherd | https://www.shepherd.vet/features/ |
| Tractive | https://play.google.com/store/apps/details?id=com.tractive.android.gps |
| Pawp | https://play.google.com/store/apps/details?id=com.pawp.android |
| Airvet | https://play.google.com/store/apps/details?id=com.myairvet.android.parent |
| Rover | https://play.google.com/store/apps/details?id=com.rover.android |

### 3.5 Unverified research hypotheses (to validate)

The source found **insufficient attributable Reddit/Quora evidence**. Treat these as **hypotheses to validate through interviews and structured review collection, not verified findings** (Src: Intro §3):

- Owners want records that remain accessible after changing vets.
- Families want a shared medication and feeding checklist.
- Owners dislike entering the same medical details repeatedly.
- Clinic staff want less duplicate data entry.
- Owners want transparent appointment pricing and availability.
- Users want reliable document uploads and easy medical-history exports.

Suggested validation sources: Reddit r/Dogs, r/Cats, r/AskVet, r/Veterinary; Quora.

### 3.6 Research integrity rules (binding)

(Src: Intro, Part 2.4)

- Do not fabricate individual star ratings.
- Do not label a review 1-star or 2-star unless its actual rating is visible.
- Do not read an app's overall rating (e.g. 2.2) as the rating of an individual review.
- Do not combine Google Play, App Store and Trustpilot rating distributions.
- Do not invent Reddit or Quora quotations.
- Do not present hypothetical user needs as verified findings.
- Business software (ezyVet, Provet, Shepherd) has no consumer app-store ratings; never fabricate them.
- Before making quantitative claims, build an evidence-backed competitor review dataset capturing: review text, star rating, review date, platform, country, app version, developer response, complaint category, whether resolved.

---

## 4. User Roles & Permissions

### 4.1 Role catalog

PetCare uses **role-based access control (RBAC)**. Each role MUST have **configurable permissions**. (Src: Part 4.3)

| # | Role code | Side | Description (per source examples) |
|---|---|---|---|
| 1 | `SUPER_ADMIN` | Platform | Highest-privilege platform operator. `[GAP]` Exact distinction from PLATFORM_ADMIN not defined (GAP-05). |
| 2 | `PLATFORM_ADMIN` | Platform | Manages the platform: users, clinics, verification, catalogs, subscriptions, moderation, content, settings. |
| 3 | `PET_OWNER` | Owner | Manages their own pets. |
| 4 | `HOUSEHOLD_MEMBER` | Owner | Accesses **only explicitly shared** pet information. |
| 5 | `VETERINARIAN` | Clinic | Accesses **authorized** patient records; conducts consultations, writes EMR, prescriptions, lab orders. |
| 6 | `CLINIC_ADMIN` | Clinic | Manages their clinic (profile, branches, staff, services, pricing, rules, settings). |
| 7 | `RECEPTIONIST` | Clinic | Manages appointments **without access to unnecessary clinical information**. |
| 8 | `VETERINARY_NURSE` | Clinic | Clinical support staff. `[GAP]` Permissions not specified (GAP-05). |
| 9 | `LAB_TECHNICIAN` | Clinic | Manages **assigned** laboratory work. |
| 10 | `PHARMACIST` | Clinic | Pharmacy operations. `[GAP]` Permissions not specified. |
| 11 | `CAREGIVER` | Owner-delegated | Authorized person coordinating feeding, medication, exercise and appointments. |
| 12 | `GROOMER` | Owner-delegated / service | `[GAP]` No workflow defined (GAP-04). |
| 13 | `PET_SITTER` | Owner-delegated / service | `[GAP]` No workflow defined (GAP-04). |

### 4.2 Authorization principles

- **NFR-AUTHZ-01**: **Never rely on frontend role checks alone.** Every protected backend endpoint MUST enforce authorization. (Src: Part 4.3)
- **NFR-AUTHZ-02**: Authorization is the combination of **role** (RBAC), **tenant** (clinic membership and branch), and **resource-level grants** (pet access permissions, medical record access). (Src: Parts 4.3, 14, 24)
- **NFR-AUTHZ-03**: A clinic MUST NOT access a pet's unrelated private records without authorization. (Src: Part 8.4)
- **NFR-AUTHZ-04**: A clinic MUST never access another clinic's private data. (Src: Part 24)
- **NFR-AUTHZ-05**: Sensitive administrative actions MUST be logged. (Src: Part 19)

### 4.3 Capability matrix (stated in source)

✅ = explicitly granted by source; ◐ = only with explicit sharing/authorization; — = not granted / not stated.

| Capability | Owner | Household member | Caregiver | Vet | Clinic admin | Receptionist | Lab tech | Platform admin |
|---|---|---|---|---|---|---|---|---|
| Manage own pets | ✅ | — | — | — | — | — | — | — |
| View pet profile | ✅ | ◐ | ◐ | ◐ | ◐ | ◐ | ◐ | ✅ (admin scope) |
| View medical records | ✅ | ◐ | ◐ | ◐ | ◐ | — (no unnecessary clinical info) | ◐ (assigned work) | `[GAP]` |
| Edit care logs | ✅ | ◐ | ◐ | — | — | — | — | — |
| Manage medication logs | ✅ | ◐ | ◐ | — | — | — | — | — |
| Book appointments | ✅ | ◐ | ◐ | — | ✅ (staff create) | ✅ | — | — |
| Manage appointments / calendar | — | — | — | ✅ (own) | ✅ | ✅ | — | — |
| Create clinical records / prescriptions / lab orders | — | — | — | ✅ | — | — | — | — |
| Manage lab work | — | — | — | ✅ | — | — | ✅ (assigned) | — |
| Manage clinic configuration | — | — | — | — | ✅ | — | — | — |
| Approve clinic verification | — | — | — | — | — | — | — | ✅ (authorized admins only) |
| Invite caregivers | ✅ | ◐ | ◐ | — | — | — | — | — |
| View billing | ✅ | ◐ | ◐ | — | ✅ | `[GAP]` | — | ✅ |

> `[GAP]` The source gives role *examples*, not a complete permission matrix. Nurse, pharmacist, groomer, pet sitter and super-admin permissions must be defined before Phase 1 RBAC seeding (GAP-05). `[SUGGESTION]` Seed permissions as `resource:action` codes (e.g. `appointment:create`, `medical_record:read`) and map roles to permissions via `role_permissions`.

### 4.4 Household / pet-access permission codes

Permissions an owner can grant per pet to household members and caregivers (Src: Part 14):

| Code | Grants |
|---|---|
| `VIEW_PET_PROFILE` | Read the pet profile |
| `VIEW_MEDICAL_RECORDS` | Read medical history and records |
| `EDIT_CARE_LOGS` | Create/edit feeding, activity, grooming and other care logs |
| `MANAGE_MEDICATION_LOGS` | Record administered/missed doses |
| `BOOK_APPOINTMENTS` | Book appointments for the pet |
| `VIEW_BILLING` | View invoices and payments |
| `INVITE_CAREGIVERS` | Invite further caregivers |

Rules:

- Owners MUST be able to **revoke access** at any time.
- **Do not share passwords** between family members; each person has their own account.
- Sharing is **pet-specific**.
- Sharing SHOULD be **time-limited** where configured (Src: Intro §4, "Time-limited permission-based sharing"). `[GAP]` Expiry semantics unspecified (GAP-11).

---

## 5. Core User Workflows

### 5.1 The most important initial journey (critical path)

The source names this as **the** primary journey. Every step MUST communicate with the backend and persist real data. (Src: Part 36)

```mermaid
flowchart LR
    A[Pet Registration] --> B[Clinic Discovery] --> C[Doctor Selection] --> D[Appointment Booking]
    D --> E[Clinic Confirmation] --> F[Veterinary Consultation] --> G[Medical Record]
    G --> H[Prescription] --> I[Invoice] --> J[Medication Tracking] --> K[Follow-up Reminder]
```

### 5.2 Appointment booking workflow (15 steps)

(Src: Part 7.1)

```mermaid
sequenceDiagram
    autonumber
    actor Owner
    participant Web as Next.js Web
    participant API as NestJS API
    participant DB as PostgreSQL
    participant Q as BullMQ
    actor Clinic as Clinic Staff

    Owner->>Web: Select pet
    Owner->>Web: Select clinic
    Owner->>Web: Select branch
    Owner->>Web: Select service
    Owner->>Web: Select veterinarian or "any available doctor"
    Web->>API: GET /clinics/:id/availability
    API->>DB: Compute free slots (schedules, holidays, existing bookings)
    API-->>Web: Available slots
    Owner->>Web: Select date & time
    Owner->>Web: Enter reason for visit
    Owner->>Web: Attach optional documents
    Owner->>Web: Confirm booking
    Web->>API: POST /appointments (Idempotency-Key)
    API->>DB: TX: validate slot, reserve (constraint), insert appointment PENDING, outbox event
    API-->>Web: Booking PENDING
    Q-->>Clinic: Clinic receives booking (notification)
    Clinic->>API: Confirm OR request reschedule
    API->>DB: Status change + history + outbox
    Q-->>Owner: Confirmation notification
    Note over Web,Clinic: Appointment appears in both owner and clinic dashboards
```

### 5.3 Clinic onboarding and verification

(Src: Parts 6.2, 19)

```mermaid
flowchart TD
    R[Clinic registers: legal name, registration details, country,<br/>address, contacts, license info, responsible vet, documents] --> P[PENDING]
    P --> UR[UNDER_REVIEW: authorized admin reviews]
    UR -->|approve| V[VERIFIED: verified badge shown]
    UR -->|reject| RJ[REJECTED]
    V -->|policy breach| S[SUSPENDED]
```

### 5.4 Consultation → record → prescription → invoice

(Src: Parts 7–10, 12, 15)

```mermaid
flowchart TD
    CI[Appointment CHECKED_IN] --> IP[IN_PROGRESS: consultation opened]
    IP --> SOAP[Record SOAP note, vitals, exam, diagnosis,<br/>differential, treatment plan, follow-up]
    SOAP --> RX[Create prescriptions]
    SOAP --> LAB[Create lab orders]
    SOAP --> MR[Medical records created/signed]
    RX --> SCH[Medication schedules → owner reminders]
    LAB --> LR[Results → owner notified]
    IP --> DONE[Appointment COMPLETED]
    DONE --> INV[Invoice generated: consultation, procedure,<br/>medication, lab charges, taxes, discounts]
    INV --> PAY[Payment via provider abstraction]
    DONE --> FU[Follow-up reminder scheduled]
    MR --> TL[Pet medical timeline + passport]
```

### 5.5 Household invitation and revocation

(Src: Part 14)

```mermaid
sequenceDiagram
    actor Owner
    participant API
    actor Invitee
    Owner->>API: Create household
    Owner->>API: Invite member (email) + select pets + permission codes
    API-->>Invitee: Invitation (household_invitations)
    Invitee->>API: Accept (own account, no shared passwords)
    API->>API: Create household_members + pet_access_permissions
    Owner->>API: Assign responsibilities (feeding / medication / walking / appointments)
    Note over Owner,Invitee: Shared care calendar + activity history
    Owner->>API: Revoke access
    API->>API: Remove/disable permissions immediately
```

### 5.6 Event-driven reminder recalculation

When an appointment changes (Src: Part 28):

```mermaid
flowchart LR
    E[Appointment change] --> S1[1. Update appointment status]
    S1 --> S2[2. Record status history]
    S2 --> S3[3. Recalculate pending reminders]
    S3 --> S4[4. Cancel obsolete jobs]
    S4 --> S5[5. Schedule new jobs where required]
    S5 --> S6[6. Notify affected users]
```

Steps 1–2 plus an outbox event commit in **one DB transaction** (transactional outbox). Steps 3–6 are processed by idempotent workers.

### 5.7 Medication lifecycle

(Src: Part 10)

```mermaid
flowchart TD
    P[Vet creates prescription] --> A[ACTIVE: medication schedules generated]
    A --> R[Dose reminders per schedule]
    R --> L{Owner/caregiver logs dose}
    L -->|given| G[Administered log]
    L -->|missed| M[Missed log]
    A -->|changed| C[New schedule replaces old, no duplicate notifications, change recorded]
    A -->|discontinued| D[Future reminders stop]
    A -->|end date reached| E[Completed]
```

---

## 6. Functional Requirements by Module

Every module MUST have a working frontend, backend, database persistence, validation, authorization and tests (Src: Part 35).

### 6.1 Public Website (Marketing)

(Src: Part 4.1)

**Pages:**

| ID | Page | ID | Page |
|---|---|---|---|
| FR-WEB-01 | Home | FR-WEB-08 | Blog |
| FR-WEB-02 | About | FR-WEB-09 | Pet Care Library |
| FR-WEB-03 | Features | FR-WEB-10 | Contact |
| FR-WEB-04 | Pet Health | FR-WEB-11 | Help Center |
| FR-WEB-05 | Veterinary Clinics | FR-WEB-12 | Privacy Policy |
| FR-WEB-06 | How It Works | FR-WEB-13 | Terms of Service |
| FR-WEB-07 | Pricing | | |

**Requirements:** SEO-friendly pages · responsive design · fast page loading · accessibility · sitemap · metadata · structured data where appropriate (FR-WEB-14 … FR-WEB-20).

- **FR-WEB-21**: Clinics and services MUST be browsable publicly **without authentication** (Src: Part 4.2).

> `[AMBIGUITY]` The marketing route tree in Part 20 lists only `about, features, clinics, pricing, blog, contact`. It omits Pet Health, How It Works, Pet Care Library, Help Center, Privacy and Terms. All 13 pages from Part 4.1 are authoritative; add the missing routes (GAP-17).

### 6.2 Authentication

(Src: Part 4.2, Part 27)

| ID | Requirement |
|---|---|
| FR-AUTH-01 | Email registration |
| FR-AUTH-02 | Email verification |
| FR-AUTH-03 | Login |
| FR-AUTH-04 | Google OAuth |
| FR-AUTH-05 | Forgot password |
| FR-AUTH-06 | Password reset |
| FR-AUTH-07 | Session management |
| FR-AUTH-08 | Refresh-token rotation |
| FR-AUTH-09 | Refresh-token **reuse detection** (Src: Part 27) |
| FR-AUTH-10 | Logout from all devices |
| FR-AUTH-11 | Optional passkeys |
| FR-AUTH-12 | Optional MFA (Src: Part 27) |
| FR-AUTH-13 | Account deletion |
| FR-AUTH-14 | Login history |
| FR-AUTH-15 | Account (data) export workflow (Src: Part 27) |

**Session rules:**

- Users MUST NOT be forced to log in repeatedly. Use **secure, persistent sessions** with refresh-token rotation, **configurable session expiration** and **secure cookie handling**.
- Login is required **only** for actions involving personal information, bookings, medical records or payments. Public browsing of clinics and services needs no login.
- Passwords are hashed with **Argon2id**.

> `[GAP]` Session/refresh-token lifetimes, MFA method (TOTP, email, SMS), and account-deletion behavior for medical records are unspecified (GAP-12, GAP-14).

### 6.3 Pet Owner Dashboard

(Src: Part 5.1)

Build a modern dashboard. **Each pet gets an independent dashboard.** Widgets:

| ID | Widget | ID | Widget |
|---|---|---|---|
| FR-ODB-01 | Personalized greeting | FR-ODB-08 | Feeding schedule |
| FR-ODB-02 | Pet profile cards | FR-ODB-09 | Recent health activities |
| FR-ODB-03 | Pet health overview | FR-ODB-10 | Pending laboratory results |
| FR-ODB-04 | Upcoming appointments | FR-ODB-11 | Recent medical records |
| FR-ODB-05 | Medication reminders | FR-ODB-12 | Weight overview |
| FR-ODB-06 | Vaccination status | FR-ODB-13 | Quick actions |
| FR-ODB-07 | Upcoming vaccinations | FR-ODB-14 | Notifications |

Rules: no cluttered dashboard; no hardcoded statistics pretending to be live data (Src: Parts 3.2, 35).

### 6.4 Pet Registration & Profiles

(Src: Part 5.2)

- **FR-PET-01**: Users can create **multiple** pet profiles.
- **FR-PET-02**: Pet attributes:

| Field | Notes |
|---|---|
| Name | required `[SUGGESTION]` |
| Profile image | stored privately in object storage (`pet_photos`) |
| Species | FK → admin-managed `species` |
| Breed | FK → admin-managed `breeds` |
| Gender | |
| Date of birth | |
| Estimated age | when DOB unknown |
| Weight | also tracked historically in `weight_logs` |
| Height | |
| Color | |
| Microchip number | `pet_identifiers` |
| Adoption date | |
| Neutering status | |
| Allergies | `pet_allergies` |
| Existing medical conditions | `pet_conditions` |
| Emergency contact | `pet_emergency_contacts` |
| Insurance details | `pet_insurance` |
| Previous veterinarian | |
| Special care instructions | |

- **FR-PET-03**: Supported species: Dogs, Cats, Birds, Rabbits, Fish, Reptiles, Small mammals, Other supported species.
- **FR-PET-04**: Use an **extensible species and breed database**. Do **not** hardcode breed information inside frontend components.
- **FR-PET-05**: Provide an **admin-managed species and breed catalog**.
- **FR-PET-06**: Deleting a pet profile MUST NOT cascade-delete important medical history (Src: Part 23.2). `[SUGGESTION]` Implement as archive/soft-delete (GAP-13).

### 6.5 Complete Pet Health Profile

(Src: Part 5.3)

Each pet MUST have these separate sections (FR-PHP-01 … FR-PHP-20):

| # | Section | # | Section |
|---|---|---|---|
| 1 | Overview | 11 | Appointments |
| 2 | Medical history | 12 | Weight tracking |
| 3 | Vaccinations | 13 | Nutrition |
| 4 | Medications | 14 | Feeding |
| 5 | Prescriptions | 15 | Grooming |
| 6 | Laboratory results | 16 | Exercise |
| 7 | Diagnoses | 17 | Dental care |
| 8 | Treatments | 18 | Insurance |
| 9 | Allergies | 19 | Emergency information |
| 10 | Documents | 20 | Activity timeline |

### 6.6 Medical Timeline

(Src: Part 5.4)

- **FR-TL-01**: A chronological timeline per pet containing: veterinary consultations, vaccinations, diagnoses, prescriptions, medication changes, laboratory tests, laboratory results, treatments, surgeries, allergies, weight measurements, uploaded documents.
- **FR-TL-02**: Every entry shows: **event title, date and time, source, author, clinic (if applicable), verification status, attachments, edit history (where authorized)**.
- **FR-TL-03**: The UI MUST clearly **distinguish owner-entered information from clinic-verified medical records**.
- API: `GET /pets/:petId/timeline`.

> `[GAP]` "Surgeries" appears in the timeline but has no dedicated table. `[SUGGESTION]` Model surgeries as a `treatments` or `medical_records` record type (GAP-18).

### 6.7 Universal Pet Medical Passport

(Src: Intro §4, Parts 3.1, 25, 35)

- **FR-PASS-01**: Every pet has a portable, downloadable medical history, independent of any single clinic.
- **FR-PASS-02**: `GET /pets/:petId/medical-passport` returns the passport view, and `POST /pets/:petId/medical-passport/export` creates an export (PDF generation runs in the background via `report.worker`).
- **FR-PASS-03**: Owners can export **all** records (success criterion), including **after subscription expiration** (Src: Part 15.3).
- **FR-PASS-04**: Essential medical records MUST never be paywalled.

> `[GAP]` Export format(s) (PDF only? JSON/FHIR-like machine-readable?) and passport contents/layout are unspecified (GAP-19).

### 6.8 Veterinary Clinic Directory (Discovery)

(Src: Part 6.1)

- **FR-DIR-01**: Owners can discover clinics **worldwide**.
- **FR-DIR-02**: Search filters: country, city, location, distance, clinic name, veterinary specialty, services, available appointments, emergency availability, opening hours, rating, price range, supported species.
- **FR-DIR-03**: Clinic profile fields: name, logo, cover image, description, verified status, address, map location, phone, email, website, opening hours, services, doctors, branches, available appointments, consultation charges, reviews, facilities, emergency services.
- **FR-DIR-04**: Use a **maps/geocoding provider abstraction** so Google Maps or another provider can be integrated without changing core business logic.
- **FR-DIR-05**: Verified clinics MUST be clearly distinguished from unverified listings.

> `[GAP]` Geo-search implementation (e.g. PostGIS vs. lat/lng bounding box) and how "price range" is derived are unspecified (GAP-20). "Facilities" has no table (GAP-06).

### 6.9 Clinic Verification

(Src: Part 6.2)

- **FR-CVER-01**: Required information: legal business name, registration details, country, address, contact details, veterinary license information (where applicable), responsible veterinarian, supporting documents.
- **FR-CVER-02**: Statuses: `PENDING`, `UNDER_REVIEW`, `VERIFIED`, `REJECTED`, `SUSPENDED` (see §7.3).
- **FR-CVER-03**: Only **authorized administrators** can approve verification.
- **FR-CVER-04**: Clearly distinguish verified clinics from unverified listings.

### 6.10 Doctor Discovery

(Src: Part 6.3)

- **FR-DOC-01**: Doctor profile: name, photograph, qualifications, license information, specialization, experience, languages, clinic affiliation, available schedule, consultation types, reviews.
- **FR-DOC-02**: Do **not** automatically claim a doctor is licensed. Verify credentials **according to the relevant country's rules** (`doctor_credentials`).

> `[GAP]` The credential verification workflow (who verifies, statuses, evidence) is undefined (GAP-15).

### 6.11 Appointment Booking

(Src: Parts 7.1–7.3)

- **FR-APPT-01**: Implement the 15-step booking journey in §5.2.
- **FR-APPT-02**: Owner can choose a specific veterinarian **or "any available doctor"**.
- **FR-APPT-03**: Owner provides a reason for visit and can attach optional documents.
- **FR-APPT-04**: Clinic can **confirm** or **request rescheduling**.
- **FR-APPT-05**: Appointment appears in both owner and clinic dashboards.
- **FR-APPT-06**: Maintain **appointment status history** (`appointment_status_history`).
- **FR-APPT-07**: Owners can **book, cancel and reschedule** (Src: Part 1.2A).

**Reliability (critical requirement)**. Implement all of the following (Src: Part 7.3):

| ID | Mechanism |
|---|---|
| FR-APPT-R01 | Transactional booking |
| FR-APPT-R02 | Slot availability validation (server-side) |
| FR-APPT-R03 | Database-level conflict prevention |
| FR-APPT-R04 | Idempotency keys |
| FR-APPT-R05 | Appointment locking |
| FR-APPT-R06 | Timezone-safe scheduling |
| FR-APPT-R07 | Duplicate booking prevention |
| FR-APPT-R08 | Automatic expiration of abandoned temporary reservations (`appointment_reservations`) |
| FR-APPT-R09 | Cancellation policies |
| FR-APPT-R10 | Rescheduling rules |
| FR-APPT-R11 | Audit logs |

> **Invariant:** Two owners must never both reserve the same exclusive doctor slot. Enforce with **database constraints and transactions**, never only frontend availability checks.

`[SUGGESTION]` Use a PostgreSQL exclusion constraint on `(doctor_id, tstzrange(start_at, end_at))` with `WHERE status IN (active statuses)`, store all times in UTC (`timestamptz`) and keep the clinic branch's IANA timezone. A reservation TTL (e.g. a few minutes) is implementation-defined. `[GAP]` The TTL value, cancellation-policy content and rescheduling rules are unspecified (GAP-16).

### 6.12 Appointment Calendar (Clinic)

(Src: Part 7.4)

- **FR-CAL-01**: Views: **Day, Week, Month, Doctor-wise, Branch-wise, Service-wise** (FullCalendar).
- **FR-CAL-02**: Authorized staff can: create appointments, reschedule, cancel, confirm, check in patients, mark appointments completed, add internal notes (`appointment_notes`).

### 6.13 Appointment Reminders & Notifications

(Src: Part 7.5)

- **FR-AREM-01**: Notifications for: booking confirmation, appointment approval, cancellation, rescheduling, upcoming appointment, follow-up, missed appointment.
- **FR-AREM-02**: A completed or cancelled appointment MUST NOT generate outdated reminders.
- **FR-AREM-03**: Reminders MUST reference their source event; rescheduled appointments update reminders; cancelled appointments cancel associated reminders; duplicate delivery is prevented (Src: Part 3.2).

### 6.14 Clinic Dashboard

(Src: Part 8.1)

Widgets (FR-CDB-01 … 15): today's appointments, pending appointments, confirmed appointments, checked-in patients, active consultations, completed consultations, cancelled appointments, revenue overview, pending invoices, outstanding payments, doctor availability, inventory alerts, low-stock medicines, upcoming follow-ups, recent patients.

### 6.15 Clinic Administration

(Src: Part 8.2)

Clinic admins manage (FR-CADM-01 … 15): clinic profile, branches, departments, doctors, receptionists, nurses, lab technicians, pharmacists, services, consultation prices, operating hours, holidays, appointment rules, payment settings, clinic policies.

> `[GAP]` Departments have no table; "appointment rules" and "clinic policies" have no schema (GAP-06, GAP-16).

### 6.16 Doctor Management

(Src: Part 8.3)

Features (FR-DMGT-01 … 10): doctor profiles, qualifications, specializations, license information, working schedules, break times, leave management, appointment assignments, consultation history, performance analytics.

> `[GAP]` Leave/break storage isn't in the table list (only `doctor_schedules`). "Performance analytics" metrics are undefined (GAP-22).

### 6.17 Patient Management (Clinic)

(Src: Part 8.4)

- **FR-PAT-01**: The clinic patient directory shows: pet profile, owner details, medical history **available to the clinic**, previous appointments, diagnoses, prescriptions, laboratory reports, allergies, active treatments, outstanding invoices.
- **FR-PAT-02**: Patient registration is supported (Src: Part 1.2B). The clinic links to the **existing** pet identity; no duplicate pet profile per clinic.
- **FR-PAT-03**: A clinic MUST NOT access a pet's unrelated private records without authorization.

> `[GAP]` How a clinic registers a walk-in patient whose owner isn't yet on PetCare, and how it then links or claims that pet, is unspecified (GAP-11).

### 6.18 Electronic Medical Records (EMR) and Consultations

(Src: Part 9.1)

- **FR-EMR-01**: During a consultation, vets record: chief complaint, history of present illness, previous medical history, physical examination, **temperature, heart rate, respiratory rate, weight**, clinical observations, diagnosis, differential diagnosis, treatment plan, prescriptions, follow-up instructions.
- **FR-EMR-02**: Support **SOAP notes**: Subjective, Objective, Assessment, Plan.

### 6.19 Medical Record Management & Amendments

(Src: Part 9.2, Part 3.2)

- **FR-MR-01**: Each medical record has: pet ID, clinic ID, veterinarian ID, consultation ID, record type, record content, creation timestamp, update timestamp, verification status, attachments, version information.
- **FR-MR-02**: Use **append-only audit history** for important clinical changes (`medical_record_versions`).
- **FR-MR-03**: **Do not silently overwrite signed clinical records.** A correction preserves the original and creates an **amendment** with author, reason and timestamp (`clinical_amendments`).
- **FR-MR-04**: Track who created and changed every professional record.
- **FR-MR-05**: Owners retain access to their own records, and medical history does not depend on one clinic.
- **FR-MR-06**: Support PDF and image uploads, laboratory values and attachments, and record exports. Preserve record history.
- **FR-MR-07**: Access to records is governed by `medical_record_access` grants.

> `[GAP]` The record-signing workflow (draft → signed), the verification-status enum, and the "record type" values are undefined (GAP-23).

### 6.20 Verified Medical Documents

(Src: Intro §4, Parts 3.2, 29)

- **FR-DOC-UP-01**: Every document has an **author, timestamp, status and version history** (`medical_documents`, `document_versions`).
- **FR-DOC-UP-02**: Uploads use integrity checks: store a **checksum and upload status** for important medical documents.
- **FR-DOC-UP-03**: Verified files remain retrievable; upload and download integrity tests MUST exist.

### 6.21 Prescriptions

(Src: Part 10.1)

- **FR-RX-01**: **Authorized veterinarians** create prescriptions containing: pet, medication, active ingredient, strength, dosage, route, frequency, duration, start date, end date, quantity, instructions, refills (**where legally permitted**), prescribing veterinarian, clinic, prescription status.
- **FR-RX-02**: A prescription can contain multiple medication items (`prescription_items`).
- **FR-RX-03**: **Do not generate medication dosages using unsupported AI guesses.** Validate medication information against appropriate professional sources and local regulations.
- **FR-RX-04**: Prescriptions can be discontinued (`POST /prescriptions/:id/discontinue`).
- **FR-RX-05**: Owner receives the prescription (E2E journey step 9).

> `[GAP]` The prescription status enum is undefined. `[SUGGESTION]` `DRAFT, ACTIVE, COMPLETED, DISCONTINUED, CANCELLED` (GAP-23). Prescription requests/refill requests from owners (a PetDesk strength) aren't specified.

### 6.22 Medication Tracking (Owner)

(Src: Part 10.2)

Owners can (FR-MED-01 … 08): view prescriptions, track active medications, record administered doses, mark missed doses, view dosage instructions, receive medication reminders, record side effects for discussion with a veterinarian, view medication history.

- **FR-MED-09**: Every dose has an **auditable status** (`medication_logs`).

### 6.23 Medication Reminder Synchronization

(Src: Part 10.3)

- **FR-MSYNC-01**: Medication changes update related reminders.
- **FR-MSYNC-02**: If a prescription is **discontinued**, future dose reminders stop.
- **FR-MSYNC-03**: If a prescription is **changed**, the new schedule replaces the old one **without duplicate notifications**.
- **FR-MSYNC-04**: Maintain a history of changes (`medication_changes`).
- **FR-MSYNC-05**: Medication reminders follow **active** prescription schedules (Src: Part 3.2).

### 6.24 Vaccination Management

(Src: Part 11)

- **FR-VAC-01**: Vaccination records with: vaccine (from **vaccine catalog**), administration date, next due date, manufacturer, batch number, administering veterinarian, clinic, supporting document, verification status.
- **FR-VAC-02**: Upcoming vaccination dashboard.
- **FR-VAC-03**: Overdue vaccination alerts.
- **FR-VAC-04**: Vaccination history.
- **FR-VAC-05**: **Downloadable vaccination certificate.**
- **FR-VAC-06**: Vaccination schedules MUST be **configurable by species, age, location and veterinary guidance**. Do not assume one universal schedule.

> `[GAP]` No `vaccination_schedules`/protocol table exists in Part 23. Storage for configurable schedules is needed (GAP-24).

### 6.25 Laboratory Management

(Src: Part 12)

- **FR-LAB-01**: Vets create orders for: blood tests, urine tests, stool tests, imaging requests, other diagnostic requests.
- **FR-LAB-02**: Each order contains: pet, ordering veterinarian, clinic, test type, request date, priority, laboratory, status, notes. Orders can contain multiple items (`lab_order_items`).
- **FR-LAB-03**: Statuses: `REQUESTED, SCHEDULED, SAMPLE_COLLECTED, PROCESSING, RESULT_READY, REVIEWED, CANCELLED` (§7.2).
- **FR-LAB-04**: Results support: structured test values, units, reference ranges, abnormal flags, result date, laboratory details, PDF reports, images, veterinarian comments.
- **FR-LAB-05**: **Do not silently interpret abnormal laboratory values as a diagnosis.** Provide clear data-source and reference-range information.
- **FR-LAB-06**: Owners are **notified when results are available**.
- **FR-LAB-07**: Lab technicians manage **assigned** laboratory work.
- **FR-LAB-08**: Lab results keep version history (Src: Intro §2 VitusVet improvement).

> `[GAP]` External laboratory integrations (e.g. IDEXX-style) aren't mentioned. "Laboratory" seems to be free text or an internal entity (GAP-25).

### 6.26 Pharmacy & Inventory

(Src: Parts 1.2B, 8.1, 22.2, 23.1)

- **FR-PHAR-01**: Pharmacy management (`pharmacy_orders`; module `pharmacy/`).
- **FR-INV-01**: Inventory (`inventory_items`, `inventory_batches`, `inventory_movements`; module `inventory/`).
- **FR-INV-02**: Dashboard shows inventory alerts and low-stock medicines.

> `[GAP]` Pharmacy and inventory workflows (dispensing against prescriptions, batch/expiry tracking, reorder thresholds, stock movements on invoice) aren't specified beyond table names (GAP-07, GAP-08).

### 6.27 Nutrition & Feeding

(Src: Part 13.1)

- **FR-NUT-01**: Food preferences, food type, feeding schedule, portion tracking, food allergies, dietary restrictions, nutrition history, feeding reminders, food consumption logs.
- **FR-NUT-02**: Nutrition recommendations MUST use **reliable veterinary or nutritional data**.
- **FR-NUT-03**: Do **not** generate exact dietary or calorie recommendations without adequate species, age, weight, health and activity context.

### 6.28 Weight Tracking

(Src: Part 13.2)

- **FR-WT-01**: Weight logs, height measurements, historical graphs, trend analysis, goal tracking (where appropriate), veterinary notes.
- **FR-WT-02**: Display **metric and imperial** units.

### 6.29 Exercise & Activity

(Src: Part 13.3)

- **FR-ACT-01**: Walk tracking, activity duration, distance, exercise logs, daily activity goals, activity history.
- **FR-ACT-02**: GPS tracking is **optional** and MUST NOT be required for the core platform.

### 6.30 Grooming & Dental Care

(Src: Part 13.4)

- **FR-GRM-01**: Grooming schedules, bath records, nail trimming, ear cleaning, dental hygiene, professional grooming appointments, care history.

### 6.31 Household & Caregiver Management

(Src: Part 14)

- **FR-HH-01**: Household creation.
- **FR-HH-02**: Member invitations.
- **FR-HH-03**: Pet-specific sharing.
- **FR-HH-04**: Permission management (codes in §4.4).
- **FR-HH-05**: Feeding responsibilities.
- **FR-HH-06**: Medication responsibilities.
- **FR-HH-07**: Walking assignments.
- **FR-HH-08**: Appointment responsibilities.
- **FR-HH-09**: Shared care calendar.
- **FR-HH-10**: Activity history.
- **FR-HH-11**: Owners can revoke access.
- **FR-HH-12**: No password sharing.
- **FR-HH-13**: Caregivers receive feeding instructions, medication instructions, care logs and care handover (Src: Part 2.3 Rover).

> `[GAP]` No table for responsibility/assignment records exists (GAP-26).

### 6.32 Pet Life-Stage Engine

(Src: Intro §4, Part 3.1, Part 34 Phase 8)

- **FR-LS-01**: Care workflows adjust for **species, breed, age and life stage**.
- **FR-LS-02**: Pet life-stage plans (Phase 8).
- **FR-LS-03**: Uses validated data only (success criterion).

> `[GAP]` No data model, life-stage definitions, rule source or UI is specified (GAP-03).

### 6.33 Health Analytics

(Src: Intro §4, Part 34 Phase 8)

- **FR-HA-01**: Trends for weight, medication, laboratory values and health history (Recharts).
- **FR-HA-02**: No fake charts or invented statistics.

### 6.34 Veterinary Teleconsultation (optional)

(Src: Intro §4, Part 3.1)

- **FR-TELE-01**: Optional consultations with **appropriately licensed professionals**.
- **FR-TELE-02**: Virtual consultations are part of the pet's permanent care journey, with follow-up records and clinic integration (Src: Part 2.3 Airvet).

> `[GAP]` No module, tables, routes, video provider or roadmap phase is specified. Teleconsultation is listed as first-class but appears in no roadmap phase (GAP-01).

### 6.35 Clinic Billing

(Src: Part 15.1)

- **FR-BILL-01**: Invoice generation; invoice items; consultation, procedure, medication and laboratory charges; taxes; discounts; payment status; refunds; downloadable invoices.
- **FR-BILL-02**: Owners can view invoices and payments (E2E step 12).

### 6.36 Payments

(Src: Part 15.2)

- **FR-PAY-01**: A **payment-provider abstraction**. Possible integrations: Stripe, PayPal, local payment providers, country-specific gateways.
- **FR-PAY-02**: **Never store raw card information.**
- **FR-PAY-03**: Use **verified provider webhooks, idempotency and reconciliation** (`webhook_events`, `payment_transactions`, `payment.worker`).
- **FR-PAY-04**: A working payment, or at least a working **sandbox integration**, is acceptable for acceptance (Src: Part 35).

> `[GAP]` Whether owners pay clinic invoices online through PetCare, and whether PetCare takes a fee or uses connected accounts, is not specified (GAP-09).

### 6.37 PetCare Subscriptions

(Src: Part 15.3)

| Plan | Audience | Included (per source) |
|---|---|---|
| **FREE** | Owners | Limited number of pet profiles; basic medical records; appointment history; basic reminders; medical document storage with a reasonable free allowance |
| **PREMIUM** | Owners | Multiple pets; advanced health analytics; extended document storage; family collaboration; advanced reporting; enhanced reminder customization |
| **CLINIC STARTER** | Clinics | Clinic profile; appointment management; patient directory; basic EMR; staff management |
| **CLINIC PROFESSIONAL** | Clinics | Multi-doctor management; billing; inventory; advanced reporting; automated reminders; multiple branches |
| **CLINIC ENTERPRISE** | Clinics | Multiple branches; advanced roles; API integrations; audit and compliance features; advanced analytics |

**Pricing principles (binding):**

1. Never lock essential medical records behind a paywall.
2. Show pricing before purchase.
3. Clearly disclose renewals.
4. Provide easy (self-service) cancellation.
5. Never silently charge users.
6. Provide an export option even after a subscription expires.
7. No misleading premium locks (Src: Part 3.2).

> `[AMBIGUITY]` Plans are "suggested". Prices, the free pet limit, the storage allowance and what "basic" vs "advanced" means are undefined. "Multiple branches" appears in both Professional and Enterprise. Household collaboration is a signature feature but is Premium-only here. Enforce via `feature_flags`/plan entitlements (GAP-02).

### 6.38 Notifications & Communication

(Src: Part 16)

- **FR-NOTIF-01**: Channels: **in-app; email; browser push; SMS through an optional provider; WhatsApp through approved integrations where available**.
- **FR-NOTIF-02**: Categories: appointment updates, vaccination reminders, medication reminders, laboratory results, prescription updates, payment notifications, caregiver assignments, follow-up reminders.
- **FR-NOTIF-03**: Users control notification preferences (`notification_preferences`), including configurable reminder frequency (Src: Part 2.3 Pawp).
- **FR-NOTIF-04**: Implement **deduplication, delivery status, retry policies, quiet hours, local-timezone scheduling, failure logging** (`notification_deliveries`).
- **FR-COMM-01**: Owners can communicate with clinics; clinics have client communication (Src: Part 1.2).

> `[GAP]` `conversations`, `conversation_members` and `messages` tables exist, but there is no messaging module, route, API or real-time spec (GAP-27). Socket.IO in the stack suggests real-time chat or notifications.

### 6.39 Reviews & Ratings

(Src: Part 17)

- **FR-REV-01**: Clinic reviews, doctor reviews, service reviews.
- **FR-REV-02**: Appointment-based review eligibility, with a **verified appointment** indicator.
- **FR-REV-03**: Rating moderation, review reporting (`review_reports`), admin moderation.
- **FR-REV-04**: Only eligible users can leave verified appointment reviews.
- **FR-REV-05**: Prevent duplicate reviews and abusive review manipulation.
- **FR-REV-06**: Clinics MUST NOT delete legitimate negative feedback without moderation review.

> `[GAP]` Clinic responses to reviews, edit windows and rating scale are unspecified (GAP-28).

### 6.40 AI Pet Care Assistant (optional)

(Src: Part 18)

An **optional assistant, not a replacement for veterinarians**.

**Capabilities:** explain pet-care terminology; summarize medical history; explain recorded vaccination history; summarize prescriptions; help prepare questions for a vet; organize owner-reported symptoms; explain uploaded reports in accessible language (with appropriate limitations); identify when professional veterinary help may be needed.

**Safety requirements (binding):**

| ID | Rule |
|---|---|
| FR-AI-S01 | No unsupported diagnosis |
| FR-AI-S02 | No invented prescriptions |
| FR-AI-S03 | No medication dosage guessing |
| FR-AI-S04 | No emergency reassurance |
| FR-AI-S05 | Clear distinction between AI-generated explanations and verified medical records |
| FR-AI-S06 | Escalation guidance for urgent or potentially life-threatening symptoms |
| FR-AI-S07 | Use vetted veterinary information sources |
| FR-AI-S08 | Store AI conversations only according to user consent and retention settings |
| FR-AI-S09 | AI output must **never** automatically become a verified clinical record |

> `[GAP]` AI provider/model, retrieval sources, consent UI and retention durations are unspecified (GAP-29).

### 6.41 Platform Admin Dashboard

(Src: Part 19)

**Manage:** users, clinics, clinic verification, veterinarians, pet categories, species, breeds, services, medical catalogs, subscriptions, payments, reviews, reports, support tickets, blog content, help articles, feature flags, platform settings, audit logs.

**Analytics:** total registered users, active pet profiles, registered clinics, verified clinics, appointment volume, completed appointments, cancellation rates, subscription revenue, platform usage, failed notifications.

- **FR-ADM-01**: Sensitive administrative actions MUST be logged (`audit_logs`).

> `[GAP]` Support-ticket workflow and the blog/help CMS are listed but not specified. The admin route tree lacks `species/breeds/catalogs`, `support`, `feature-flags` and `audit-logs` routes (GAP-17).

### 6.42 Reports

(Src: Parts 1.2, 8, 22.2)

- Owners: downloadable medical reports (`reports/` route, `report.worker`).
- Clinics: analytics and reporting; clinic reporting is an acceptance criterion.
- Admin: reports.

> `[GAP]` Specific report definitions aren't given (GAP-22).

### 6.43 File Storage

(Src: Part 29). See §16.4 for security controls.

Stored file types: medical documents, laboratory reports, prescriptions, vaccination certificates, pet images, clinic documents, invoices.

---

## 7. State Machines

The source defines the status sets. It does **not** define the allowed transitions, so the transitions below are `[SUGGESTION]`s derived from the workflow descriptions (GAP-34). Every transition MUST be validated server-side and written to the history table.

### 7.1 Appointment status

Statuses (Src: Part 7.2): `DRAFT`, `PENDING`, `CONFIRMED`, `CHECKED_IN`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED_BY_OWNER`, `CANCELLED_BY_CLINIC`, `RESCHEDULE_REQUESTED`, `NO_SHOW`.

```mermaid
stateDiagram-v2
    [*] --> DRAFT: owner starts booking / temp reservation
    DRAFT --> PENDING: owner confirms (slot reserved)
    DRAFT --> [*]: reservation expires (abandoned)
    PENDING --> CONFIRMED: clinic confirms
    PENDING --> RESCHEDULE_REQUESTED: clinic requests reschedule
    PENDING --> CANCELLED_BY_OWNER
    PENDING --> CANCELLED_BY_CLINIC
    RESCHEDULE_REQUESTED --> PENDING: new time proposed/accepted
    RESCHEDULE_REQUESTED --> CANCELLED_BY_OWNER
    RESCHEDULE_REQUESTED --> CANCELLED_BY_CLINIC
    CONFIRMED --> RESCHEDULE_REQUESTED: owner or clinic reschedules
    CONFIRMED --> CHECKED_IN: staff check-in
    CONFIRMED --> CANCELLED_BY_OWNER
    CONFIRMED --> CANCELLED_BY_CLINIC
    CONFIRMED --> NO_SHOW
    CHECKED_IN --> IN_PROGRESS: consultation starts
    IN_PROGRESS --> COMPLETED
    COMPLETED --> [*]
    CANCELLED_BY_OWNER --> [*]
    CANCELLED_BY_CLINIC --> [*]
    NO_SHOW --> [*]
```

Reminder side effects:

| Transition into | Reminder effect |
|---|---|
| `PENDING` | Booking-confirmation notification (owner); new-booking notification (clinic) |
| `CONFIRMED` | Approval notification; schedule upcoming-appointment reminders |
| `RESCHEDULE_REQUESTED` / time change | Cancel existing reminder jobs; schedule new ones; notify |
| `CANCELLED_*` | Cancel all pending reminders; cancellation notification |
| `COMPLETED` | Cancel any remaining appointment reminders; schedule follow-up reminder if follow-up instructions exist |
| `NO_SHOW` | Missed-appointment notification; cancel remaining reminders |

### 7.2 Laboratory order status

Statuses (Src: Part 12.2): `REQUESTED`, `SCHEDULED`, `SAMPLE_COLLECTED`, `PROCESSING`, `RESULT_READY`, `REVIEWED`, `CANCELLED`.

```mermaid
stateDiagram-v2
    [*] --> REQUESTED
    REQUESTED --> SCHEDULED
    REQUESTED --> SAMPLE_COLLECTED
    SCHEDULED --> SAMPLE_COLLECTED
    SAMPLE_COLLECTED --> PROCESSING
    PROCESSING --> RESULT_READY: result uploaded
    RESULT_READY --> REVIEWED: vet reviews / comments
    REQUESTED --> CANCELLED
    SCHEDULED --> CANCELLED
    SAMPLE_COLLECTED --> CANCELLED
    REVIEWED --> [*]
    CANCELLED --> [*]
```

> `[AMBIGUITY]` Owners are "notified when results are available". It's unclear whether that happens at `RESULT_READY` or only after `REVIEWED` by a vet. `[SUGGESTION]` Make it a clinic-configurable setting (GAP-34).

### 7.3 Clinic verification status

Statuses (Src: Part 6.2): `PENDING`, `UNDER_REVIEW`, `VERIFIED`, `REJECTED`, `SUSPENDED`.

```mermaid
stateDiagram-v2
    [*] --> PENDING: clinic submits
    PENDING --> UNDER_REVIEW: admin picks up
    UNDER_REVIEW --> VERIFIED: admin approves
    UNDER_REVIEW --> REJECTED: admin rejects
    REJECTED --> PENDING: resubmission
    VERIFIED --> SUSPENDED: admin suspends
    SUSPENDED --> UNDER_REVIEW: reinstatement review
```

### 7.4 Other statuses referenced but not enumerated

`[GAP]` (GAP-23): prescription status, medical-record verification status, document upload status, vaccination verification status, invoice/payment status, refund status, subscription status, notification delivery status, review moderation status, household invitation status, support ticket status, reservation status. Define these enums in Phase 1 alongside `seed.ts`.

---

## 8. Non-Functional Requirements

### 8.1 Reliability

Derived from competitor complaints (Src: Part 3.2, Intro §2):

| ID | Requirement |
|---|---|
| NFR-REL-01 | No silent failure when saving health data |
| NFR-REL-02 | Every important form shows save status |
| NFR-REL-03 | Uploads have integrity checks (checksum + upload status) |
| NFR-REL-04 | Failed network operations retry safely (idempotent) |
| NFR-REL-05 | Recovery options maintained |
| NFR-REL-06 | Clear error messages |
| NFR-REL-07 | Automated database backups |
| NFR-REL-08 | Autosave and offline-safe drafts; retryable/background synchronization (Src: Part 2.3 11pets) |
| NFR-REL-09 | Error monitoring and data recovery; tested migrations; automated backup **and restoration** testing |
| NFR-REL-10 | No duplicate or lost critical events (transactional outbox) |
| NFR-REL-11 | Tested disaster recovery (Src: Part 27) |

> `[GAP]` "Offline-safe drafts" for a web-only product needs a defined mechanism (e.g. IndexedDB draft store + service worker) and scope (GAP-32).

### 8.2 Reminder synchronization

(Src: Part 3.2)

| ID | Requirement |
|---|---|
| NFR-RSYNC-01 | Reminders reference their source event |
| NFR-RSYNC-02 | Completed appointments generate no obsolete reminders |
| NFR-RSYNC-03 | Rescheduled appointments update reminders |
| NFR-RSYNC-04 | Cancelled appointments cancel associated reminders |
| NFR-RSYNC-05 | Medication reminders follow active prescription schedules |
| NFR-RSYNC-06 | Duplicate delivery prevented |

### 8.3 Medical records integrity

(Src: Part 3.2): owners retain access; history doesn't depend on one clinic; PDF and image uploads; lab values and attachments; exports; history preserved; author and changes tracked for every professional record.

### 8.4 User experience

(Src: Part 3.2, Part 21)

| ID | Rule |
|---|---|
| NFR-UX-01 | No unnecessary login on every visit |
| NFR-UX-02 | No excessive onboarding questions |
| NFR-UX-03 | No cluttered dashboard |
| NFR-UX-04 | No misleading premium locks |
| NFR-UX-05 | No confusing appointment statuses |
| NFR-UX-06 | No hidden renewals |
| NFR-UX-07 | No difficult cancellation |
| NFR-UX-08 | No forced GPS hardware |
| NFR-UX-09 | No unnecessary manual logging |
| NFR-UX-10 | Every page has realistic **loading, empty, error and success** states |
| NFR-UX-11 | No horizontal overflow on mobile; responsive across desktop, tablet, mobile |
| NFR-UX-12 | Accessible contrast and readable form labels; no inaccessible color combinations |
| NFR-UX-13 | Pet-specific check-up questions rather than generic ones (Src: Part 2.3 Pawp) |
| NFR-UX-14 | Clear appointment times (timezone shown) |

### 8.5 Data honesty

(Src: Parts 21, 31, 35)

- No fake charts or invented live statistics.
- No hardcoded dashboard statistics pretending to be live data.
- Realistic sample data MUST carry clear **DEMO** labels; demo clinics/users/pets are marked as demo records with realistic but fictional identities.
- No mock APIs in production mode.
- Never build on invented clinical facts.

### 8.6 Data retention & deletion

(Src: Part 23.2, Part 29)

- Implement correct deletion rules and historical data retention.
- **Never cascade-delete important medical history** because a user removes a pet profile or a clinic account.
- File retention rules and secure deletion policies.

> `[GAP]` Retention durations and how account deletion interacts with clinic-owned clinical records are not specified (GAP-14).

### 8.7 Performance, accessibility, SEO

- Fast page loading; SEO-friendly pages, sitemap, metadata, structured data (Src: Part 4.1).
- Avoid N+1 queries; index frequently queried columns; proper pagination (Src: Part 36).
- Performance testing and accessibility testing before launch (Src: Part 34 Phase 9).

> `[GAP]` No numeric SLOs (latency, uptime, Core Web Vitals) or WCAG level target (GAP-31). `[SUGGESTION]` WCAG 2.2 AA.

### 8.8 Privacy & compliance

- Follow applicable privacy laws according to launch jurisdictions (Src: Part 27).
- Account export and deletion workflows.
- Encryption in transit and appropriate encryption at rest.
- Don't log passwords, tokens, card data or unnecessary sensitive medical details (Src: Part 32).

### 8.9 Internationalization

The product is "worldwide-ready". Timezone-safe scheduling and local-timezone notification scheduling are explicit; metric and imperial units are explicit.

> `[GAP]` Languages/locales, multi-currency, tax rules per country, date/number formats and RTL support are unspecified (GAP-30).

---

## 9. Technical Architecture

### 9.1 Architectural style

(Src: Part 22.3)

- **Modular monolith.** Do not create unnecessary microservices.
- Clear module boundaries, dependency injection, and background workers for expensive/async work.
- Extract services **only** when there is a real scaling or operational requirement.
- Versioned REST API (`/api/v1`) documented with Swagger/OpenAPI.

### 9.2 System context & deployment

(Src: Part 33)

```mermaid
flowchart TD
    U[Users: owners, caregivers, clinic staff, admins] --> CDN[CloudFront / CDN]
    CDN --> WEB[Next.js Web Application]
    WEB --> LB[Load Balancer / WAF]
    LB --> API[NestJS API]
    API --> PG[(PostgreSQL, managed)]
    API --> RD[(Redis, managed)]
    API --> W[BullMQ Workers]
    W --> RD
    W --> PG
    API --> S3[(Private S3-compatible storage)]
    W --> S3
    W --> MSG[Email / SMS / Push / WhatsApp providers]
    API --> PAY[Payment providers]
    PAY -- webhooks --> API
    API -. OpenTelemetry .-> OBS[Logging / Tracing / Error monitoring]
    W -. OpenTelemetry .-> OBS
```

### 9.3 Technology stack

(Src: Part 22.1, Part 30)

| Layer | Technology | Purpose |
|---|---|---|
| **Frontend** | Next.js (App Router) | Web app, SSR/SSG for SEO pages |
| | React + TypeScript (strict) | UI |
| | Tailwind CSS | Styling |
| | shadcn/ui | Component primitives |
| | TanStack Query | Server-state fetching/caching |
| | React Hook Form + Zod | Forms and validation |
| | Recharts | Health/analytics charts |
| | FullCalendar | Clinic calendar |
| | Socket.IO client | Real-time updates |
| **Backend** | NestJS + TypeScript | API and workers |
| | PostgreSQL | Primary database |
| | Prisma ORM | Schema, migrations, queries |
| | Redis | Cache and queue backend |
| | BullMQ | Job queues |
| | Passport | Auth strategies (local, Google OAuth, JWT/cookie) |
| | Socket.IO | Real-time gateway |
| | Swagger / OpenAPI | API docs |
| | Jest + Supertest | Unit/integration tests |
| **E2E** | Playwright | End-to-end tests |
| **Infrastructure** | Docker / Docker Compose | Local and production packaging |
| | AWS ECS or equivalent | Container platform |
| | Managed PostgreSQL, managed Redis | Data services |
| | S3-compatible object storage | Private file storage |
| | CDN, WAF | Edge delivery and protection |
| | Centralized logging, OpenTelemetry, error monitoring | Observability |

### 9.4 Environments

Local, development, staging, production (Src: Part 33).

### 9.5 Request & event flow

```mermaid
sequenceDiagram
    participant C as Client (Next.js)
    participant G as Guards (Auth / RBAC / Tenant / Policy)
    participant Ctl as Controller
    participant S as Service (business logic)
    participant DB as Prisma / PostgreSQL
    participant OB as Outbox table
    participant Rel as Outbox relay
    participant Q as BullMQ
    participant Wk as Worker
    C->>G: HTTPS /api/v1/... (cookie/bearer, Idempotency-Key)
    G->>Ctl: authorized + validated DTO
    Ctl->>S: call
    S->>DB: BEGIN; domain writes
    S->>OB: insert event (same TX)
    S->>DB: COMMIT
    S-->>C: standardized response
    Rel->>OB: poll unprocessed events
    Rel->>Q: enqueue job (dedupe key)
    Q->>Wk: process (idempotent, retry with backoff, DLQ)
```

> `[GAP]` An `outbox_events` table is not in the Part 23 list, though the transactional outbox pattern is required (Part 28). Add it (GAP-35).

### 9.6 Repository layout

The source defines `frontend/` and `backend/` trees (Parts 20, 22.2). Required repo docs: `README.md`, `ARCHITECTURE.md`, `DATABASE.md`, `API.md`, `SECURITY.md`, `IMPLEMENTATION_STATUS.md`, `CHANGELOG.md` (Src: Part 36).

```text
personal-project/
├── frontend/          # Next.js app (Part 20)
├── backend/           # NestJS app (Part 22.2)
├── README.md
├── ARCHITECTURE.md
├── DATABASE.md
├── API.md
├── SECURITY.md
├── IMPLEMENTATION_STATUS.md
└── CHANGELOG.md
```

> `[GAP]` Whether this is a single repo with workspaces (pnpm/turbo) and whether frontend/backend share types (e.g. an OpenAPI-generated client) is not specified. `[SUGGESTION]` Generate a typed API client from `/api/docs-json`. The API port is `4000` (Src: Part 26); the frontend port is unspecified.

---

## 10. Frontend Specification

### 10.1 Route structure (Next.js App Router)

Exactly as specified (Src: Part 20):

```text
frontend/
└── src/
    ├── app/
    │   ├── (marketing)/
    │   │   ├── page.tsx
    │   │   ├── about/
    │   │   ├── features/
    │   │   ├── clinics/
    │   │   ├── pricing/
    │   │   ├── blog/
    │   │   └── contact/
    │   │
    │   ├── (auth)/
    │   │   ├── login/
    │   │   ├── register/
    │   │   ├── verify-email/
    │   │   ├── forgot-password/
    │   │   └── reset-password/
    │   │
    │   ├── (owner)/
    │   │   ├── dashboard/
    │   │   ├── pets/
    │   │   ├── pets/[petId]/
    │   │   ├── medical-records/
    │   │   ├── vaccinations/
    │   │   ├── medications/
    │   │   ├── prescriptions/
    │   │   ├── laboratory/
    │   │   ├── appointments/
    │   │   ├── clinics/
    │   │   ├── doctors/
    │   │   ├── nutrition/
    │   │   ├── activity/
    │   │   ├── grooming/
    │   │   ├── caregivers/
    │   │   ├── reports/
    │   │   ├── notifications/
    │   │   └── settings/
    │   │
    │   ├── (clinic)/
    │   │   └── clinic/
    │   │       ├── dashboard/
    │   │       ├── appointments/
    │   │       ├── calendar/
    │   │       ├── patients/
    │   │       ├── consultations/
    │   │       ├── medical-records/
    │   │       ├── prescriptions/
    │   │       ├── laboratory/
    │   │       ├── pharmacy/
    │   │       ├── inventory/
    │   │       ├── billing/
    │   │       ├── doctors/
    │   │       ├── staff/
    │   │       ├── branches/
    │   │       ├── reports/
    │   │       └── settings/
    │   │
    │   └── (admin)/
    │       └── admin/
    │           ├── dashboard/
    │           ├── users/
    │           ├── clinics/
    │           ├── verification/
    │           ├── doctors/
    │           ├── subscriptions/
    │           ├── payments/
    │           ├── reviews/
    │           ├── content/
    │           ├── reports/
    │           └── settings/
    │
    ├── components/
    │   ├── ui/
    │   ├── layout/
    │   ├── dashboard/
    │   ├── pets/
    │   ├── medical/
    │   ├── appointments/
    │   ├── clinics/
    │   ├── calendar/
    │   ├── charts/
    │   └── forms/
    │
    ├── features/
    ├── hooks/
    ├── lib/
    ├── services/
    ├── types/
    ├── schemas/
    └── styles/
```

> `[AMBIGUITY]` Route conflicts: `(marketing)/clinics/` and `(owner)/clinics/` both resolve to `/clinics` in the App Router, because route groups don't add a path segment. Likewise `(owner)/dashboard` vs. `clinic/dashboard` is fine, but owner routes have no prefix. `[SUGGESTION]` Make `/clinics` the single public directory (it works without auth per Part 4.2) and put owner-only views under the owner group with distinct paths. Alternatively, prefix owner routes (e.g. `/app/...`). Decide before Phase 1 (GAP-17).

**Routes missing from the tree but implied by requirements** (GAP-17): marketing (`pet-health`, `how-it-works`, `library`, `help`, `privacy`, `terms`), owner (`household`, `billing`/invoices, `subscription`, `messages`, `ai-assistant`, `weight`, `dental`, `passport`), clinic (`follow-ups`, `messages`, `services`), admin (`species`/`breeds`/`catalogs`, `support`, `feature-flags`, `audit-logs`).

### 10.2 Frontend layering

| Folder | Responsibility |
|---|---|
| `app/` | Routes, layouts, route-level loading/error boundaries |
| `components/ui` | shadcn/ui primitives |
| `components/<domain>` | Reusable domain components |
| `features/` | Feature slices (queries, mutations, composed views) |
| `hooks/` | Shared hooks |
| `lib/` | Utilities, API client, auth helpers |
| `services/` | API service wrappers per backend module |
| `types/` | Shared TypeScript types |
| `schemas/` | Zod schemas (mirroring backend DTO validation) |
| `styles/` | Global styles, Tailwind tokens |

Rules: strict TypeScript, avoid `any`, reusable components, handle loading and error states, validate all inputs (Src: Part 36). Frontend role checks are for UX only; the backend enforces authorization.

### 10.3 UI/UX design system

(Src: Part 21)

**Goal:** a polished, modern, international SaaS product.

**References (inspiration only; do not copy):** Linear (clean layouts), Stripe (professional dashboards), Notion (information organization), modern healthcare dashboards (clinical readability).

**Brand personality:** trustworthy, caring, modern, friendly, professional, calm.

**Color tokens:**

| Token | Value (per source) |
|---|---|
| Primary | Deep teal |
| Secondary | Soft mint |
| Accent | Warm coral |
| Background | Off-white |
| Surface | White |
| Text | Deep charcoal |
| Success | Green |
| Warning | Amber |
| Danger | Red |

> `[GAP]` Exact hex values, dark mode, and the spacing/radius scale are unspecified.

**Typography:** Inter or Geist; clear hierarchy; accessible contrast; readable form labels.

**Required UI components:** sidebar navigation, responsive header, pet profile cards, clinic cards, doctor cards, appointment calendar, status badges, medical timeline, health charts, data tables, search and filtering, dialogs, drawers, toast notifications, loading skeletons, empty states, error states, confirmation dialogs, pagination, file upload, multi-step forms.

**Design rules:** no generic template-looking dashboards; no excessive gradients; no cluttered screens; no oversized empty cards; no inconsistent spacing; no unnecessary animations; no inaccessible color combinations; no horizontal overflow on mobile; no fake charts or invented live statistics.

**Every page** includes realistic loading, empty, error and success states. Sample data carries clear **DEMO** labels.

**Status badges** must give each status in §7 a distinct, accessible label and color, plus a visual distinction between *owner-entered* and *clinic-verified* records.

---

## 11. Backend Specification

### 11.1 NestJS folder structure

(Src: Part 22.2)

```text
backend/
├── src/
│   ├── main.ts
│   ├── app.module.ts
│   │
│   ├── common/
│   │   ├── decorators/
│   │   ├── guards/
│   │   ├── filters/
│   │   ├── interceptors/
│   │   ├── pipes/
│   │   ├── middleware/
│   │   └── pagination/
│   │
│   ├── config/
│   │   ├── database.config.ts
│   │   ├── auth.config.ts
│   │   ├── redis.config.ts
│   │   ├── storage.config.ts
│   │   └── app.config.ts
│   │
│   ├── infrastructure/
│   │   ├── database/
│   │   ├── redis/
│   │   ├── queues/
│   │   ├── storage/
│   │   ├── email/
│   │   ├── payments/
│   │   └── monitoring/
│   │
│   ├── modules/
│   │   ├── auth/            ├── users/            ├── roles/
│   │   ├── permissions/     ├── households/       ├── pets/
│   │   ├── species/         ├── breeds/           ├── clinics/
│   │   ├── clinic-branches/ ├── clinic-staff/     ├── doctors/
│   │   ├── doctor-schedules/├── services/         ├── appointments/
│   │   ├── consultations/   ├── medical-records/  ├── diagnoses/
│   │   ├── treatments/      ├── prescriptions/    ├── medications/
│   │   ├── vaccinations/    ├── laboratory/       ├── medical-documents/
│   │   ├── nutrition/       ├── feeding/          ├── weight/
│   │   ├── activity/        ├── grooming/         ├── caregivers/
│   │   ├── notifications/   ├── reminders/        ├── billing/
│   │   ├── payments/        ├── refunds/          ├── inventory/
│   │   ├── pharmacy/        ├── subscriptions/    ├── reviews/
│   │   ├── reports/         ├── ai-assistant/     ├── integrations/
│   │   └── admin/
│   │
│   ├── workers/
│   │   ├── appointment.worker.ts
│   │   ├── reminder.worker.ts
│   │   ├── notification.worker.ts
│   │   ├── report.worker.ts
│   │   ├── payment.worker.ts
│   │   └── document.worker.ts
│   │
│   └── prisma/
│       ├── schema.prisma
│       ├── migrations/
│       └── seed.ts
│
├── test/
├── Dockerfile
├── docker-compose.yml
├── .env.example
└── README.md
```

That is 43 business modules. `[GAP]` There are no modules for `messaging/conversations`, `teleconsultation`, `life-stage`, `dental` (possibly inside `grooming`), `support-tickets`, `content/blog`, `feature-flags` or `audit-logs` (possibly inside `admin`). Decide placement (GAP-01, GAP-03, GAP-27).

### 11.2 Module anatomy

Each business module contains (Src: Part 22.3):

| Element | Rule |
|---|---|
| Controller | HTTP only. **No business logic, no database access.** |
| Service | Business logic, transactions |
| Repository (where needed) | Data access via Prisma |
| DTOs | `class-validator` / OpenAPI-decorated input/output |
| Entities / domain types | Domain model |
| Guards & policies | Role, tenant and resource authorization |
| Module definition | NestJS module, DI wiring |
| Tests | Unit + integration |

### 11.3 Cross-cutting backend components (`common/`)

| Component | Responsibility (derived from Parts 25–27, 32) |
|---|---|
| Guards | Authentication, RBAC permissions, tenant membership, branch scope, pet-access grants |
| Decorators | `@Permissions()`, `@CurrentUser()`, `@TenantScoped()`, `@Idempotent()` `[SUGGESTION]` |
| Filters | Standardized error responses |
| Interceptors | Consistent response envelope, request ID, logging, audit |
| Pipes | Global `ValidationPipe` (whitelist, forbid non-whitelisted) |
| Middleware | Request ID, secure headers, CSRF |
| Pagination | Shared pagination/filter/sort DTOs |

### 11.4 Workers

| Worker | Queues served (Src: Part 28) |
|---|---|
| `appointment.worker.ts` | Reservation expiry, appointment event processing |
| `reminder.worker.ts` | Appointment, vaccination, medication and follow-up reminders |
| `notification.worker.ts` | Email delivery, SMS delivery, push/in-app/WhatsApp fan-out |
| `report.worker.ts` | PDF generation, medical report and passport exports |
| `payment.worker.ts` | Payment reconciliation, webhook processing |
| `document.worker.ts` | Document processing (MIME check, malware scan, checksum) |

### 11.5 Implementation rules

(Src: Part 36): strict TypeScript; avoid `any`; clean code; independent modules; validate all inputs; DB transactions where required; indexes on frequently queried columns; proper pagination; no N+1 queries; background jobs for async work; meaningful tests; document architectural decisions.

---

## 12. Database Design

### 12.1 Global conventions

(Src: Part 23)

- **PostgreSQL** is the primary database. **Prisma ORM** handles schema and migrations.
- Every relevant table includes: **primary key, `created_at`, `updated_at`, appropriate foreign keys, appropriate unique constraints, indexes.**
- **UUID identifiers** for externally exposed resources.
- Clinic-owned records carry a **clinic/tenant identifier** (Part 24).
- **Never cascade-delete important medical history**; use `ON DELETE RESTRICT`/`SET NULL` plus soft-delete/archive (`[SUGGESTION]` `deleted_at`/`archived_at`).
- Append-only history for clinical changes (`*_versions`, `clinical_amendments`, `*_status_history`, `audit_logs`).
- Timestamps as `timestamptz` (UTC). `[SUGGESTION]` Store an IANA timezone on branches and users for timezone-safe scheduling.
- Seeded lookup data for species, breeds, services, statuses, roles, permissions, notification types, measurement units and record categories (Part 31).

### 12.2 Table catalog

All tables named in the source (Src: Part 23.1), with purposes. Purposes are inferred from table names and the related functional sections.

#### Authentication & users

| Table | Purpose |
|---|---|
| `users` | Account identity (email, password hash (Argon2id), status, email-verified flag) |
| `user_profiles` | Name, phone, avatar, locale/timezone, preferences |
| `user_sessions` | Active sessions per device; supports logout-all and login history |
| `refresh_tokens` | Rotating refresh tokens with family/reuse detection |
| `oauth_accounts` | Linked Google OAuth identities |
| `email_verifications` | Email verification tokens |
| `password_resets` | Password reset tokens |
| `roles` | Role catalog (13 roles) |
| `permissions` | Permission catalog |
| `role_permissions` | Role ↔ permission mapping (configurable) |
| `user_roles` | User ↔ role assignments (scoped, e.g. to a clinic or branch) |

#### Households

| Table | Purpose |
|---|---|
| `households` | A household grouping owners/members and pets |
| `household_members` | Membership of users in households |
| `household_invitations` | Pending/accepted/revoked invitations |
| `pet_access_permissions` | Per-pet, per-user grants (permission codes in §4.4), revocable, optionally time-limited |

#### Pet management

| Table | Purpose |
|---|---|
| `pets` | Core pet identity (one profile across all clinics) |
| `species` | Admin-managed species catalog |
| `breeds` | Admin-managed breed catalog (FK species) |
| `pet_photos` | Profile and other images (private storage keys) |
| `pet_identifiers` | Microchip and other identifiers |
| `pet_insurance` | Insurance details |
| `pet_emergency_contacts` | Emergency contacts |
| `pet_allergies` | Allergies |
| `pet_conditions` | Existing medical conditions |

#### Medical records

| Table | Purpose |
|---|---|
| `medical_records` | Clinical/owner records (pet, clinic, vet, consultation, type, content, verification status, version) |
| `medical_record_versions` | Append-only versions |
| `medical_record_access` | Who may access which records (sharing grants with clinics/users) |
| `medical_documents` | Uploaded documents (author, status, checksum, upload status) |
| `document_versions` | File versions |
| `diagnoses` | Diagnoses (incl. differential) |
| `treatments` | Treatments/treatment plans (and procedures/surgeries `[SUGGESTION]`) |
| `consultations` | Consultation (SOAP, chief complaint, history, exam, follow-up) linked to appointment |
| `clinical_observations` | Vitals: temperature, heart rate, respiratory rate, weight, observations |
| `clinical_amendments` | Corrections to signed records (original preserved; author, reason, timestamp) |

#### Veterinary clinics

| Table | Purpose |
|---|---|
| `clinics` | Clinic tenant: profile, verification status, legal details |
| `clinic_branches` | Branches (address, geo-location, timezone, contact) |
| `clinic_members` | Staff membership (user ↔ clinic/branch ↔ role) |
| `doctors` | Veterinarian profiles |
| `doctor_credentials` | Qualifications and license info + verification state |
| `doctor_specializations` | Specializations |
| `doctor_schedules` | Working schedules (and breaks/leave `[GAP]`) |
| `clinic_services` | Services, prices, durations, supported species |
| `clinic_opening_hours` | Opening hours per branch |
| `clinic_holidays` | Holidays/closures |

#### Appointments

| Table | Purpose |
|---|---|
| `appointments` | Appointment (pet, clinic, branch, doctor, time range, status, reason) |
| `appointment_services` | Services attached to an appointment |
| `appointment_status_history` | Every status change (who, when, from → to, reason) |
| `appointment_notes` | Internal staff notes |
| `appointment_reservations` | Temporary slot holds with expiry |
| `appointment_reminders` | Reminders linked to source appointment |

#### Medication & prescriptions

| Table | Purpose |
|---|---|
| `medication_catalog` | Medications (name, active ingredient, strengths), from validated sources |
| `prescriptions` | Prescription header (pet, vet, clinic, status) |
| `prescription_items` | Medication lines (dosage, route, frequency, duration, dates, quantity, instructions, refills) |
| `medication_schedules` | Generated dose schedules from active items |
| `medication_logs` | Administered / missed doses, side effects, who logged |
| `medication_changes` | History of prescription changes |

#### Vaccinations

| Table | Purpose |
|---|---|
| `vaccine_catalog` | Vaccines |
| `vaccinations` | Administration records (date, next due, manufacturer, batch, vet, clinic, document, verification) |
| `vaccination_reminders` | Due/overdue reminders |

#### Laboratory

| Table | Purpose |
|---|---|
| `lab_orders` | Orders (pet, vet, clinic, test type, priority, laboratory, status, notes) |
| `lab_order_items` | Individual tests in an order |
| `lab_results` | Result header (date, lab details, vet comments, version) |
| `lab_result_values` | Structured values: analyte, value, unit, reference range, abnormal flag |
| `lab_attachments` | PDFs/images |

#### Nutrition & lifestyle

| Table | Purpose |
|---|---|
| `feeding_plans` | Feeding schedule, food type, portions |
| `feeding_logs` | Food consumption logs |
| `food_catalog` | Food items |
| `nutrition_logs` | Nutrition history |
| `weight_logs` | Weight (and height) measurements |
| `activity_logs` | Walks, duration, distance, exercise |
| `grooming_logs` | Bath, nails, ears, grooming |
| `dental_logs` | Dental hygiene |

#### Clinic operations

| Table | Purpose |
|---|---|
| `invoices` | Invoice header (clinic, owner, pet, totals, tax, discount, status) |
| `invoice_items` | Line items (consultation, procedure, medication, lab) |
| `payments` | Payments against invoices |
| `refunds` | Refunds |
| `payment_transactions` | Provider-level transactions for reconciliation |
| `inventory_items` | Stock items |
| `inventory_batches` | Batches (lot, expiry `[SUGGESTION]`) |
| `inventory_movements` | Stock in/out/adjustments |
| `pharmacy_orders` | Pharmacy dispensing/orders |

#### Communication

| Table | Purpose |
|---|---|
| `conversations` | Owner ↔ clinic threads |
| `conversation_members` | Participants |
| `messages` | Messages |
| `notifications` | In-app notifications |
| `notification_preferences` | Per-user channel/category prefs, quiet hours, frequency |
| `notification_deliveries` | Per-channel delivery attempts and status |
| `reminders` | Generic reminders (source type + source ID) |

> `[AMBIGUITY]` `reminders` appears under Communication alongside the specialized `appointment_reminders` and `vaccination_reminders`, and medication reminders have no dedicated table. `[SUGGESTION]` Use a single polymorphic `reminders` table (`source_type`, `source_id`, `scheduled_for`, `status`, `job_id`, `dedupe_key`), or document clearly why the specialized tables exist (GAP-36).

#### Subscriptions

| Table | Purpose |
|---|---|
| `subscription_plans` | FREE, PREMIUM, CLINIC_STARTER, CLINIC_PROFESSIONAL, CLINIC_ENTERPRISE + entitlements |
| `subscriptions` | Subscriptions for users or clinics |
| `subscription_invoices` | Subscription billing records |
| `subscription_events` | Lifecycle events (created, renewed, cancelled, expired) |

#### Administration

| Table | Purpose |
|---|---|
| `reviews` | Clinic/doctor/service reviews, verified-appointment flag |
| `review_reports` | Abuse reports on reviews |
| `support_tickets` | Support tickets |
| `audit_logs` | Append-only audit trail (actor, action, entity, before/after, IP, request ID) |
| `system_settings` | Platform settings |
| `feature_flags` | Feature flags (plan entitlements, rollout) |
| `integration_accounts` | Connected third-party accounts (payment, SMS, maps) |
| `webhook_events` | Incoming webhook log for idempotent processing |

#### Tables required by the spec but missing from Part 23 (`[GAP]`, GAP-35)

`outbox_events` (Part 28) · clinic departments and facilities (Parts 6.1, 8.2) · doctor breaks/leave (Part 8.3) · household care responsibilities/assignments (Part 14) · vaccination schedule protocols (Part 11) · AI conversations (Part 18) · idempotency keys (Part 25) · login history (if `user_sessions` doesn't cover it) · blog posts / help articles (Part 19) · teleconsultations (Part 3.1) · pet ownership transfers (Part 2.2).

### 12.3 Key relationships

(Src: Part 23.2)

| # | Relationship |
|---|---|
| 1 | One user → many households (via `household_members`) |
| 2 | One household → many pets |
| 3 | One pet → many owners or authorized caregivers |
| 4 | One pet → many clinics (visits) |
| 5 | One clinic → many branches |
| 6 | One clinic → many doctors and employees |
| 7 | One appointment → one pet and one clinic branch |
| 8 | One appointment → (generates) a consultation |
| 9 | One consultation → many medical records |
| 10 | One consultation → many prescriptions and lab orders |
| 11 | One prescription → many medication items |
| 12 | One medication schedule → many administration logs |
| 13 | One invoice → many invoice items |
| 14 | One payment ↔ an invoice |

### 12.4 Core ER diagram

```mermaid
erDiagram
    USERS ||--o{ HOUSEHOLD_MEMBERS : joins
    HOUSEHOLDS ||--o{ HOUSEHOLD_MEMBERS : has
    HOUSEHOLDS ||--o{ PETS : contains
    PETS ||--o{ PET_ACCESS_PERMISSIONS : "shared via"
    USERS ||--o{ PET_ACCESS_PERMISSIONS : granted
    SPECIES ||--o{ BREEDS : has
    SPECIES ||--o{ PETS : classifies
    BREEDS ||--o{ PETS : classifies
    CLINICS ||--o{ CLINIC_BRANCHES : has
    CLINICS ||--o{ CLINIC_MEMBERS : employs
    USERS ||--o{ CLINIC_MEMBERS : "works as"
    CLINICS ||--o{ DOCTORS : affiliates
    DOCTORS ||--o{ DOCTOR_SCHEDULES : has
    CLINIC_BRANCHES ||--o{ CLINIC_SERVICES : offers
    PETS ||--o{ APPOINTMENTS : books
    CLINIC_BRANCHES ||--o{ APPOINTMENTS : hosts
    DOCTORS ||--o{ APPOINTMENTS : attends
    APPOINTMENTS ||--o{ APPOINTMENT_STATUS_HISTORY : logs
    APPOINTMENTS ||--o| CONSULTATIONS : generates
    CONSULTATIONS ||--o{ MEDICAL_RECORDS : produces
    CONSULTATIONS ||--o{ PRESCRIPTIONS : produces
    CONSULTATIONS ||--o{ LAB_ORDERS : produces
    MEDICAL_RECORDS ||--o{ MEDICAL_RECORD_VERSIONS : versions
    MEDICAL_RECORDS ||--o{ CLINICAL_AMENDMENTS : amended_by
    PRESCRIPTIONS ||--o{ PRESCRIPTION_ITEMS : contains
    PRESCRIPTION_ITEMS ||--o{ MEDICATION_SCHEDULES : schedules
    MEDICATION_SCHEDULES ||--o{ MEDICATION_LOGS : logs
    LAB_ORDERS ||--o{ LAB_ORDER_ITEMS : contains
    LAB_ORDERS ||--o{ LAB_RESULTS : yields
    LAB_RESULTS ||--o{ LAB_RESULT_VALUES : contains
    PETS ||--o{ VACCINATIONS : receives
    PETS ||--o{ MEDICAL_DOCUMENTS : has
    MEDICAL_DOCUMENTS ||--o{ DOCUMENT_VERSIONS : versions
    CLINICS ||--o{ INVOICES : issues
    INVOICES ||--o{ INVOICE_ITEMS : contains
    INVOICES ||--o{ PAYMENTS : "paid by"
    PAYMENTS ||--o{ REFUNDS : refunded_by
```

### 12.5 Data ownership model

(Src: Part 24)

- **Pet medical history** belongs to the pet/owner context and is portable across clinics.
- **Clinic operational records** (appointments, invoices, inventory, staff, internal notes) belong to the clinic tenant.
- *"Do not confuse clinic ownership of operational records with ownership of the pet's entire medical history."*
- Clinic-authored clinical records are attached to the pet (owner always retains access) **and** to the authoring clinic (tenant ID, author).

> `[GAP]` What happens to clinic-authored records when an owner deletes their account, or when a clinic account is closed, is unspecified (GAP-14).

### 12.6 Multi-tenancy

(Src: Part 24)

| ID | Requirement |
|---|---|
| NFR-MT-01 | Clinics are isolated from each other; tenant-aware architecture |
| NFR-MT-02 | Every clinic-owned record has a clinic/tenant ID |
| NFR-MT-03 | Tenant-scoped database access |
| NFR-MT-04 | Tenant-scoped authorization |
| NFR-MT-05 | PostgreSQL **Row Level Security** where appropriate |
| NFR-MT-06 | Clinic membership validation |
| NFR-MT-07 | Cross-tenant access prevention (tested) |
| NFR-MT-08 | Branch-level permissions |
| NFR-MT-09 | Audit logging |
| NFR-MT-10 | Owners can authorize sharing of **selected** pet information with clinics |

`[SUGGESTION]` Use a Prisma client extension that sets `SET LOCAL app.clinic_id = ...` per transaction for RLS policies, plus a service-layer tenant filter as defense in depth.

---

## 13. API Specification

### 13.1 Conventions

(Src: Parts 25, 26)

| Aspect | Rule |
|---|---|
| Style | Versioned REST |
| Base URL | `/api/v1` |
| Validation | DTO validation on every input |
| Lists | Pagination, filtering and sorting |
| Responses | Consistent response structure |
| Errors | Standardized error format |
| Idempotency | `Idempotency-Key` header on critical **booking** and **payment** endpoints |
| Auth | Bearer or cookie auth as appropriate (secure cookies, CSRF protection for cookie auth) |
| Docs | Swagger at `http://localhost:4000/api/docs`, JSON at `http://localhost:4000/api/docs-json` |

`[SUGGESTION]` envelope (not specified in source):

```jsonc
// success (list)
{ "data": [ ... ], "meta": { "page": 1, "pageSize": 20, "total": 134 } }

// error
{ "error": { "code": "SLOT_UNAVAILABLE", "message": "The selected time is no longer available.",
             "details": [], "requestId": "req_..." } }
```

### 13.2 Endpoints defined in the source

**Authentication**

| Method | Path | Purpose |
|---|---|---|
| POST | `/auth/register` | Email registration |
| POST | `/auth/login` | Login |
| POST | `/auth/logout` | Logout |
| POST | `/auth/refresh` | Rotate refresh token |
| POST | `/auth/forgot-password` | Request reset |
| POST | `/auth/reset-password` | Reset password |
| GET | `/auth/me` | Current user |

**Pets**

| Method | Path | Purpose |
|---|---|---|
| GET | `/pets` | List accessible pets |
| POST | `/pets` | Create pet |
| GET | `/pets/:petId` | Get pet |
| PATCH | `/pets/:petId` | Update pet |
| DELETE | `/pets/:petId` | Remove pet (must not cascade-delete medical history) |
| GET | `/pets/:petId/timeline` | Medical/activity timeline |

**Clinics**

| Method | Path | Purpose |
|---|---|---|
| GET | `/clinics` | Search/list (public) |
| POST | `/clinics` | Register clinic |
| GET | `/clinics/:clinicId` | Clinic profile (public) |
| PATCH | `/clinics/:clinicId` | Update clinic |
| GET | `/clinics/:clinicId/doctors` | Doctors |
| GET | `/clinics/:clinicId/services` | Services |
| GET | `/clinics/:clinicId/availability` | Available slots |

**Appointments**

| Method | Path | Purpose |
|---|---|---|
| GET | `/appointments` | List (owner or clinic scope) |
| POST | `/appointments` | Book (**idempotent**) |
| GET | `/appointments/:appointmentId` | Get |
| PATCH | `/appointments/:appointmentId` | Update |
| POST | `/appointments/:appointmentId/cancel` | Cancel |
| POST | `/appointments/:appointmentId/reschedule` | Reschedule |
| POST | `/appointments/:appointmentId/check-in` | Check in |
| POST | `/appointments/:appointmentId/complete` | Complete |

**Medical records**

| Method | Path | Purpose |
|---|---|---|
| GET | `/pets/:petId/medical-records` | List |
| POST | `/pets/:petId/medical-records` | Create |
| GET | `/medical-records/:recordId` | Get |
| PATCH | `/medical-records/:recordId` | Update (signed records → amendment, never silent overwrite) |
| GET | `/pets/:petId/medical-passport` | Passport view |
| POST | `/pets/:petId/medical-passport/export` | Generate export |

**Prescriptions**

| Method | Path | Purpose |
|---|---|---|
| GET | `/pets/:petId/prescriptions` | List |
| POST | `/prescriptions` | Create |
| GET | `/prescriptions/:prescriptionId` | Get |
| PATCH | `/prescriptions/:prescriptionId` | Update (schedule replacement, no duplicate notifications) |
| POST | `/prescriptions/:prescriptionId/discontinue` | Discontinue (stops future reminders) |

**Laboratory**

| Method | Path | Purpose |
|---|---|---|
| GET | `/pets/:petId/lab-results` | List results |
| POST | `/lab-orders` | Create order |
| POST | `/lab-orders/:orderId/results` | Add results |
| GET | `/lab-results/:resultId` | Get result |

**Billing & payments**

| Method | Path | Purpose |
|---|---|---|
| GET | `/clinic/invoices` | Clinic invoice list |
| POST | `/clinic/invoices` | Create invoice |
| GET | `/invoices/:invoiceId` | Get invoice |
| POST | `/payments/checkout` | Start checkout (**idempotent**) |
| POST | `/payments/webhooks/:provider` | Provider webhook (signature-verified, deduplicated) |

### 13.3 Endpoints implied but not defined

The source endpoints are **examples**. Modules that need endpoints still to be designed (GAP-33): email verification, OAuth callback, sessions/logout-all, MFA/passkeys, account export/deletion; households/invitations/permissions; species/breeds catalog; clinic branches/staff/services/hours/holidays; doctor schedules/leave; consultations/SOAP; diagnoses; treatments; vaccinations & certificates; medication logs; documents (upload URL, complete, download URL); nutrition/feeding/weight/activity/grooming/dental; notifications & preferences; conversations/messages; reviews & reports; subscriptions (plans, subscribe, cancel); refunds; inventory; pharmacy; reports; AI assistant; admin (users, verification, moderation, settings, feature flags, audit logs); clinic verification workflow; lab order status updates.

### 13.4 Swagger/OpenAPI configuration

(Src: Part 26)

- Title **"PetCare API"**, description, version.
- Authentication schemes (bearer and/or cookie).
- Request and response examples, DTO schemas, error response schemas, pagination examples.
- **Tags by business module.**
- **Document every public endpoint.** Don't expose sensitive admin endpoints without authentication and authorization.

---

## 14. Integrations

All external services sit behind **provider abstractions** under `backend/src/infrastructure/` so providers can change without touching business logic.

| Integration | Source | Requirement | Provider(s) named |
|---|---|---|---|
| Maps & geocoding | Part 6.1 | Provider abstraction | Google Maps "or another provider" |
| Payments | Part 15.2 | Provider abstraction, verified webhooks, idempotency, reconciliation, no raw card storage | Stripe, PayPal, local and country-specific gateways |
| Email | Parts 16, 28 | Delivery via queue with retry and delivery status | `[GAP]` not named |
| SMS | Part 16 | Optional provider | `[GAP]` not named |
| WhatsApp | Part 16 | Via approved integrations where available | `[GAP]` not named |
| Browser push | Part 16 | Web push | `[GAP]` (Web Push/VAPID implied) |
| OAuth | Part 4.2 | Google OAuth | Google |
| Passkeys | Part 4.2 | Optional | WebAuthn |
| Object storage | Part 29 | Private S3-compatible, signed URLs, multipart | AWS S3 or compatible |
| Malware scanning | Part 29 | Scan uploads | `[GAP]` not named |
| Observability | Part 32 | OpenTelemetry-compatible tracing, error tracking | `[GAP]` not named |
| GPS trackers | Parts 2.3, 13.3 | Optional, future; show device connection and accuracy status; never advertise guaranteed accuracy | — |
| Telehealth | Part 3.1 | Optional teleconsultations | `[GAP]` not named |
| AI assistant | Part 18 | Optional; vetted sources; consent-based storage | `[GAP]` not named |
| Clinic API integrations | Part 15.3 | Enterprise plan feature | `[GAP]` scope undefined |

---

## 15. Background Jobs & Reminder Engine

(Src: Part 28)

### 15.1 Queues

Redis + BullMQ, with these queues:

| Queue | Worker |
|---|---|
| Appointment reminders | `reminder.worker` |
| Vaccination reminders | `reminder.worker` |
| Medication reminders | `reminder.worker` |
| Follow-up reminders | `reminder.worker` |
| Email delivery | `notification.worker` |
| SMS delivery | `notification.worker` |
| PDF generation | `report.worker` |
| Medical report exports | `report.worker` |
| Payment reconciliation | `payment.worker` |
| Document processing | `document.worker` |

Plus reservation expiry (`appointment.worker`) for abandoned temporary reservations (Part 7.3).

### 15.2 Worker requirements

| ID | Requirement |
|---|---|
| NFR-JOB-01 | Retry policies |
| NFR-JOB-02 | Exponential backoff |
| NFR-JOB-03 | Dead-letter queues |
| NFR-JOB-04 | Idempotent workers |
| NFR-JOB-05 | Job monitoring |
| NFR-JOB-06 | Duplicate prevention |
| NFR-JOB-07 | Timezone-aware scheduling (and quiet hours, Part 16) |
| NFR-JOB-08 | Failed-job alerts (Part 32) |

### 15.3 Core principle: reminders derive from current business events

Never fire a reminder from a stale schedule. When an appointment changes:

1. Update appointment status.
2. Record status history.
3. Recalculate pending reminders.
4. Cancel obsolete jobs.
5. Schedule new jobs where required.
6. Notify affected users.

Use a **transactional outbox** for reliable event delivery.

`[SUGGESTION]` (implementation pattern):

- Store reminders in DB with `source_type`, `source_id`, `source_version` and a deterministic `dedupe_key`, and use it as the BullMQ `jobId`.
- At send time the worker **re-reads the source entity** and drops the job if the source status/version no longer matches. This guards against races.
- `notification_deliveries` holds a unique key on `(reminder_id, channel)` so a retried job never double-delivers.

---

## 16. Security Requirements

### 16.1 Mandatory controls

(Src: Part 27)

| # | Control | Implementation notes |
|---|---|---|
| 1 | Password hashing with **Argon2id** | |
| 2 | Secure session cookies | `HttpOnly`, `Secure`, `SameSite` |
| 3 | Refresh-token rotation | |
| 4 | Refresh-token reuse detection | Revoke the token family on reuse |
| 5 | Email verification | |
| 6 | Optional MFA | |
| 7 | RBAC | Backend-enforced on every protected endpoint |
| 8 | Tenant isolation | Part 24, RLS where appropriate |
| 9 | DTO validation | |
| 10 | Rate limiting | Especially auth, booking, reviews |
| 11 | CSRF protection | Required with cookie auth |
| 12 | XSS protection | Output encoding, CSP |
| 13 | SQL-injection prevention | Parameterized ORM queries (Prisma); no raw string SQL |
| 14 | Secure file uploads | §16.4 |
| 15 | Signed document URLs | Short-lived |
| 16 | Audit logs | Sensitive/admin/clinical actions |
| 17 | Secure headers | HSTS, CSP, etc. |
| 18 | Secrets management | Never commit production secrets (Part 33) |
| 19 | Database backups | Automated |
| 20 | Tested disaster recovery | Restore drills |

### 16.2 Data protection

- Medical documents are **never publicly accessible**.
- **Never expose raw storage URLs** for private documents.
- Encryption **in transit** and appropriate encryption **at rest**.
- Account **export and deletion** workflows.
- Comply with applicable privacy laws per launch jurisdiction. `[GAP]` Jurisdictions unnamed (GAP-14).

### 16.3 Logging hygiene

(Src: Part 32). Never log: passwords, authentication tokens, payment card data, or sensitive medical details unnecessarily.

### 16.4 File upload security

(Src: Part 29)

| Control | Requirement |
|---|---|
| File type validation | Allow-list |
| File size limits | `[GAP]` values unspecified |
| MIME verification | Content sniffing, not just extension |
| Malware scanning | Before a file becomes available |
| Signed URLs | Upload and download |
| Access control | Per pet / per record grants |
| Versioning | `document_versions` |
| Retention rules | `[GAP]` durations unspecified |
| Secure deletion policies | |
| Checksum + upload status | For important medical documents |
| Multipart uploads | For large files |

```mermaid
sequenceDiagram
    participant C as Client
    participant API
    participant S3 as Private S3
    participant W as document.worker
    C->>API: Request upload (type, size, pet/record)
    API->>API: AuthZ + validate type/size
    API-->>C: Signed (multipart) upload URL + document id (status UPLOADING)
    C->>S3: Upload parts
    C->>API: Complete (client checksum)
    API->>W: enqueue processing
    W->>S3: Verify checksum, MIME sniff, malware scan
    W->>API: status AVAILABLE or REJECTED
    C->>API: Request download
    API-->>C: Short-lived signed download URL (after AuthZ)
```

---

## 17. Scalability & Performance

The source specifies architecture-level scalability choices rather than numeric targets:

| Concern | Approach (source) |
|---|---|
| Application scaling | Stateless NestJS containers on ECS (or equivalent) behind a load balancer/WAF (Parts 22.1, 33) |
| Static/edge delivery | CDN (CloudFront) in front of Next.js (Part 33) |
| Async load | BullMQ workers scaled independently (Parts 22.3, 28) |
| Caching | Managed Redis (Part 22.1) |
| Database | Managed PostgreSQL; indexes on frequently queried columns; no N+1; pagination (Parts 23, 36) |
| Large files | Multipart uploads to object storage, bypassing the API (Part 29) |
| Service extraction | Only when a real scaling/operational need exists (Part 22.3) |
| Real-time | Socket.IO (Part 22.1) `[SUGGESTION]` with the Redis adapter for multi-instance fan-out |
| Monitoring | API latency, DB connections, Redis, queues, performance (Part 32) |
| Verification | Performance testing in Phase 9 (Part 34) |

> `[GAP]` No numeric SLOs or capacity targets: expected users/clinics, p95 latency, availability, RPO/RTO for backups (GAP-31).

---

## 18. Testing Strategy

Testing is **mandatory** (Src: Part 30).

### 18.1 Unit tests (Jest)

Authentication · authorization · pet ownership · clinic permissions · booking rules · prescription logic · reminder synchronization · payment calculations · tenant isolation.

### 18.2 Integration tests (Jest + Supertest)

Database operations · API endpoints · file uploads · queue processing · notification delivery · payment webhooks · clinic–owner data synchronization.

### 18.3 End-to-end tests (Playwright)

**Critical journey** (one continuous scenario):

| Step | Action | Step | Action |
|---|---|---|---|
| 1 | Register an owner | 8 | Doctor creates prescription |
| 2 | Create a pet | 9 | Owner receives prescription |
| 3 | Discover a clinic | 10 | Owner records medication |
| 4 | View doctor availability | 11 | Clinic generates invoice |
| 5 | Book an appointment | 12 | Owner views payment |
| 6 | Clinic confirms appointment | 13 | Follow-up reminder is scheduled |
| 7 | Doctor completes consultation | 14 | Owner exports the pet's medical passport |

**Edge / negative scenarios:**

| Scenario | Expected outcome |
|---|---|
| Simultaneous booking attempts | Exactly one succeeds; the other gets a clear conflict error |
| Cancelled appointments | All pending reminders cancelled; status history written |
| Rescheduled appointments | Old reminders removed, new ones scheduled, no duplicates |
| Duplicate webhooks | Processed once (idempotent) |
| Failed notification delivery | Retried with backoff; failure logged; visible in admin "failed notifications" |
| Unauthorized medical-record access | 403; audit-logged |
| Cross-tenant access attempts | Denied at service and DB (RLS) level |

`[SUGGESTION]` Also test: abandoned reservation expiry; discontinued prescription stops reminders; signed record amendment preserves original; document checksum mismatch rejection; revoked caregiver loses access immediately; subscription cancellation and export after expiry.

### 18.4 Milestone quality gate

At the end of each milestone (Src: Part 36):

1. Run TypeScript checks.
2. Run ESLint.
3. Run unit tests.
4. Run integration tests where applicable.
5. Run the frontend build.
6. Run database migration checks.
7. Verify the affected user journeys.
8. Fix failures before continuing.
9. Update implementation documentation.

---

## 19. Seed Data & Clinical Content Rules

(Src: Part 31)

**Never build the application on invented clinical facts.**

**Seed data for:** species · breeds · services · appointment statuses · roles · permissions · notification types · measurement units · common medical-record categories.

**Credible sources for catalogs:**

- World Small Animal Veterinary Association (WSAVA)
- American Animal Hospital Association (AAHA)
- American Veterinary Medical Association (AVMA)
- Appropriate country-specific veterinary authorities

**Rules:**

- Clearly identify the **source and last-update date** for clinical reference content. `[SUGGESTION]` Add `source` and `source_updated_at` columns on catalog tables.
- Do not copy copyrighted commercial datasets without permission.
- Demo clinics, users and pets are **marked as demo records** (`is_demo` flag `[SUGGESTION]`) with realistic but fictional identities.
- Use realistic sample data with clear **DEMO** labels in the UI.
- Medication information is validated against professional sources and local regulations (Part 10.1).

---

## 20. Observability, Deployment & Operations

### 20.1 Observability

(Src: Part 32)

| Capability | Requirement |
|---|---|
| Logging | Structured application logging, centralized |
| Errors | Error tracking/monitoring |
| Correlation | Request IDs |
| Metrics | API latency, DB connection, Redis, queue monitoring, performance monitoring |
| Alerts | Failed-job alerts |
| Health | Health, readiness and liveness checks |
| Tracing | OpenTelemetry-compatible |
| Dashboards | Operational dashboards |

### 20.2 Deployment deliverables

(Src: Part 33)

- Dockerfiles (frontend, backend, workers) and Docker Compose for local dev (Postgres, Redis, S3-compatible storage `[SUGGESTION]` e.g. MinIO, mail catcher `[SUGGESTION]`).
- Environment variable documentation (`.env.example`).
- Database migrations (Prisma Migrate) run as a deploy step.
- Health checks.
- CI/CD configuration.
- Backup strategy.
- Rollback strategy.
- **Never commit production secrets.**

`[SUGGESTION]` CI pipeline order: install → typecheck → lint → unit → integration (with service containers) → build → migration check (`prisma migrate diff`) → E2E (staging) → deploy.

---

## 21. Development Roadmap

Build incrementally. *"The roadmap is a delivery sequence, not permission to leave earlier modules incomplete."* (Src: Part 34). Each phase passes the §18.4 quality gate before the next begins.

**Before writing code** (Src: Part 36): inspect the repo and its source files; identify the existing frontend/backend setup, reusable components, DB schemas, incomplete and broken features; produce an implementation plan, an architecture document and a module implementation checklist. Don't overwrite a working project unnecessarily; extend it safely. *(Current repo state: empty except `Pet care.pdf` and this document, so create the full structure.)*

| Phase | Scope (source) | Exit criteria (mapped from Part 35 acceptance list) |
|---|---|---|
| **1 — Foundation** | Repo setup; frontend setup; backend setup; PostgreSQL; Prisma; Redis; authentication; roles & permissions; Swagger; Docker; design system | Registration & login; persistent sessions; RBAC enforced server-side; Swagger live at `/api/docs`; Docker Compose up; design-system components with all states |
| **2 — Pet Owner Platform** | Pet profiles; multiple pets; medical history; documents; vaccinations; medications; weight tracking; nutrition; care reminders | Pet creation; multi-pet management; medical record creation; secure document upload |
| **3 — Clinic Discovery** | Clinic registration; verification; branches; doctor profiles; service catalogs; search; location discovery; availability | Clinic registration; clinic verification; doctor management |
| **4 — Appointment Management** | Doctor schedules; reservations; booking; rescheduling; cancellation; calendar; notifications; reminder synchronization | Doctor scheduling; booking; rescheduling; cancellation; appointment reminders; concurrency test passes |
| **5 — Veterinary EMR** | Consultations; SOAP records; diagnoses; treatments; prescriptions; medical history; clinical amendments | Consultation records; prescriptions |
| **6 — Laboratory & Pharmacy** | Lab orders; lab results; prescription management; medication tracking; pharmacy; inventory | Laboratory results; medication reminders |
| **7 — Clinic Operations** | Staff; billing; invoices; payments; refunds; reporting; multi-branch management | Invoices; payments or working sandbox; clinic reporting |
| **8 — Advanced Owner Experience** | Household collaboration; caregiver management; pet life-stage plans; health analytics; medical passport exports; optional AI assistant | Household collaboration; medical passport export |
| **9 — Quality & Launch** | Security testing; performance testing; E2E testing; accessibility; SEO; monitoring; backup recovery; production deployment | Admin management; full critical journey E2E green; restore drill passed; production deploy |

> `[AMBIGUITY]` Some features have no phase: **reviews & ratings, subscriptions, teleconsultation, messaging, admin dashboard, public marketing pages (beyond SEO), grooming/dental, activity**. `[SUGGESTION]` Grooming/activity → Phase 2; marketing pages → Phase 1/3; reviews → Phase 4 (needs completed appointments); subscriptions → Phase 7; admin → incrementally from Phase 3 (verification), completed in Phase 9; messaging and teleconsultation need a product decision (GAP-01, GAP-27). Also, the Phase 2 "medical history" and "care reminders" items need parts of the reminder engine from Phase 4, so build the reminder/outbox infrastructure in Phase 2.

```mermaid
gantt
    title PetCare delivery sequence (relative, no dates in source)
    dateFormat X
    axisFormat %s
    section Build
    1 Foundation            :p1, 0, 1
    2 Pet Owner Platform    :p2, after p1, 1
    3 Clinic Discovery      :p3, after p2, 1
    4 Appointments          :p4, after p3, 1
    5 Veterinary EMR        :p5, after p4, 1
    6 Lab & Pharmacy        :p6, after p5, 1
    7 Clinic Operations     :p7, after p6, 1
    8 Advanced Owner        :p8, after p7, 1
    9 Quality & Launch      :p9, after p8, 1
```

**Documents to maintain throughout:** `README.md`, `ARCHITECTURE.md`, `DATABASE.md`, `API.md`, `SECURITY.md`, `IMPLEMENTATION_STATUS.md`, `CHANGELOG.md`.

---

## 22. Acceptance Criteria & Definition of Done

*"The project is not complete merely because pages render."* (Src: Part 35)

### 22.1 Definition of Done (every module)

- [ ] Working frontend
- [ ] Working backend
- [ ] Database persistence
- [ ] Validation (frontend Zod + backend DTO)
- [ ] Authorization (backend-enforced)
- [ ] Tests
- [ ] Loading, empty, error and success states
- [ ] Swagger documentation for its endpoints

### 22.2 End-to-end capabilities that must work

- [ ] User registration and login
- [ ] Persistent sessions
- [ ] Pet creation
- [ ] Multi-pet management
- [ ] Medical record creation
- [ ] Secure document upload
- [ ] Clinic registration
- [ ] Clinic verification
- [ ] Doctor management
- [ ] Doctor scheduling
- [ ] Appointment booking
- [ ] Appointment rescheduling
- [ ] Appointment cancellation
- [ ] Appointment reminders
- [ ] Consultation records
- [ ] Prescriptions
- [ ] Laboratory results
- [ ] Medication reminders
- [ ] Invoices
- [ ] Payments or a working sandbox integration
- [ ] Household collaboration
- [ ] Medical passport export
- [ ] Clinic reporting
- [ ] Admin management

### 22.3 Prohibited

- No fake buttons.
- No dead links.
- No frontend-only functionality presented as complete.
- No hardcoded dashboard statistics pretending to be live data.
- No mock APIs in production mode.
- No superficial collection of screens. Build a complete, connected product (Part 36).

---

## 23. Future Enhancements

Only items the source explicitly defers or marks optional/future:

| Enhancement | Source | Notes |
|---|---|---|
| GPS hardware integration | Intro §4, Parts 2.3, 13.3 | Optional later integration; show device health/accuracy; never guarantee accuracy |
| Pet marketplace | Intro §4 | Not in the first release |
| Insurance underwriting | Intro §4 | Not in the first release (insurance *details* storage is in scope) |
| AI diagnosis engine | Intro §4 | Not in the first release; the AI assistant is optional and non-diagnostic |
| Microservice extraction | Part 22.3 | Only when a real scaling/operational need exists |
| Teleconsultation (optional) | Intro §4, Part 3.1 | Listed as signature/first-class but optional, with no phase |
| Passkeys, MFA, SMS, WhatsApp | Parts 4.2, 16, 27 | Marked optional |
| Clinic API integrations | Part 15.3 | Enterprise plan |
| Further market research | Intro §3, Part 2.4 | Evidence-backed review dataset; Reddit/Quora validation; willingness-to-pay validation |

---

## 24. Gaps, Ambiguities & Recommendations

Resolve these with the product owner. Items marked **Blocker** should be decided before the phase that needs them.

| ID | Area | Issue | Impact | Recommended resolution / question | Priority (phase) |
|---|---|---|---|---|---|
| GAP-01 | Teleconsultation | First-class module and signature feature, but no module, tables, routes, API, video provider or roadmap phase | Can't build; scope unclear | Confirm whether v1 includes it. If yes, define provider, scheduling (reuse appointments with `consultation_type=VIRTUAL`?), licensing checks per country | Decide before Phase 5 |
| GAP-02 | Subscriptions | Plans "suggested": no prices, free pet limit, storage allowance, or definitions of basic/advanced. "Multiple branches" in both Professional and Enterprise. Household collaboration is Premium-only but a core signature feature | Entitlement logic undefined | Define a plan entitlement matrix; clarify branch limits per tier | Phase 7 |
| GAP-03 | Life-stage engine | No data model, life-stage definitions, rules or content source | Can't implement Phase 8 item | Define life stages per species (source-cited, e.g. AAHA/WSAVA) and what "adjusting workflows" means (reminders? checklists?) | Phase 8 |
| GAP-04 | Roles | GROOMER and PET_SITTER have no workflows; overlap with CAREGIVER unclear. "Professional grooming appointments" exist but groomers aren't modeled as providers | RBAC seed incomplete | Treat them as caregiver subtypes with preset permissions, or as service providers (future marketplace)? | Phase 1 |
| GAP-05 | RBAC | No full permission matrix; SUPER_ADMIN vs PLATFORM_ADMIN, nurse and pharmacist permissions undefined. Users holding multiple roles (e.g. a vet who is also an owner) are not addressed | Security design | Produce a permission matrix; support multiple scoped roles per user via `user_roles` (scope = platform/clinic/branch) | Blocker, Phase 1 |
| GAP-06 | Clinic structure | Departments and facilities required, but no tables | Schema gap | Add `clinic_departments`, `clinic_facilities` | Phase 3 |
| GAP-07 | Pharmacy | Only `pharmacy_orders`; workflow (dispense against prescription, stock decrement, controlled drugs) undefined | Phase 6 scope unclear | Define the dispensing flow and its links to prescription items, inventory and invoice items | Phase 6 |
| GAP-08 | Inventory | No reorder thresholds, expiry handling or movement types defined | Low-stock alerts can't be computed | Add `reorder_level`, batch `expiry_date`, movement types | Phase 6 |
| GAP-09 | Payments | Do owners pay clinic invoices online through PetCare? Fee/commission model, payout (connected accounts) and refund authority unspecified | Payment architecture | Decide: online invoice payment vs. record-only; marketplace model (e.g. connected accounts) vs. clinic's own provider keys | Phase 7 |
| GAP-10 | Ownership transfer | Breeders/rescues need "pet-transfer workflows"; no requirement exists | Missing feature or out of scope | Confirm scope; if in, define a transfer flow (initiate → accept → records follow the pet) | Product decision |
| GAP-11 | Sharing & consent | Owner→clinic sharing ("selected pet information"), time-limited grants and walk-in patient registration/claiming not detailed | Core privacy model | Define a consent model: grant scope (record types), duration, revocation effect on clinic-authored records, how clinics register a new pet/owner and invite the owner to claim it | Blocker, Phase 2–3 |
| GAP-12 | Sessions & MFA | Token/session lifetimes, MFA method, passkey scope unspecified | Auth config | `[SUGGESTION]` access token ~15 min, refresh ~30 days sliding, configurable; TOTP for MFA | Phase 1 |
| GAP-13 | Pet deletion | `DELETE /pets/:petId` conflicts with "never cascade-delete medical history" | Data loss risk | Implement as archive/soft delete; clinic-authored records retained | Phase 2 |
| GAP-14 | Privacy & retention | Jurisdictions, laws (e.g. GDPR), retention periods, and account deletion vs. clinic record retention unspecified | Compliance | Name launch countries; define a retention schedule and deletion semantics | Blocker before launch |
| GAP-15 | Doctor credentials | "Verify according to country rules", but no workflow, statuses or evidence | Trust & compliance | Mirror the clinic verification workflow for `doctor_credentials` | Phase 3 |
| GAP-16 | Booking policies | Reservation TTL, cancellation-policy content (deadlines, fees), rescheduling rules, slot duration/buffer, "appointment rules" schema undefined | Booking engine config | Make per-clinic configurable settings with sensible defaults | Phase 4 |
| GAP-17 | Routes | Route tree omits pages required elsewhere (Pet Health, How It Works, Library, Help, Privacy, Terms, household, billing, subscription, messages, AI, admin catalogs/support/flags/audit). `/clinics` collides between the `(marketing)` and `(owner)` groups | Next.js build conflict + missing pages | Add routes; resolve the collision (one public `/clinics`, or prefix owner app routes) | Blocker, Phase 1 |
| GAP-18 | Surgeries | In timeline, but no table | Schema | Model as a `treatments`/`medical_records` type | Phase 5 |
| GAP-19 | Passport export | Formats and contents unspecified | Export design | PDF (human) + JSON (machine-readable); define sections | Phase 8 |
| GAP-20 | Geo search | Distance search approach unspecified; how "price range" is derived unclear | Search design | PostGIS on `clinic_branches`; derive price range from `clinic_services` | Phase 3 |
| GAP-21 | Validated data | "Recommendations use validated data", but no list of sources or validation process | Content governance | Maintain cited catalogs (Part 31) with source + update date | Phase 2/8 |
| GAP-22 | Analytics/reports | Doctor performance analytics, clinic reports, owner reports and admin reports not defined | Can't build reports | List required reports and metrics | Phase 7 |
| GAP-23 | Enums | Record type, verification status, prescription, invoice, payment, refund, subscription, document-upload, invitation, ticket and review-moderation statuses undefined | Schema | Define in Phase 1 seed/enums | Phase 1 |
| GAP-24 | Vaccination schedules | Must be configurable by species, age, location and guidance, but no table exists | Schema | Add `vaccination_protocols` (+ items), source-cited | Phase 2 |
| GAP-25 | External labs | "Laboratory" in orders, but no external lab integrations specified | Integration scope | Treat as an internal entity/free text in v1 | Phase 6 |
| GAP-26 | Care responsibilities | Feeding/medication/walking/appointment assignments need storage | Schema | Add `care_assignments` (household, pet, user, task type, schedule) | Phase 8 |
| GAP-27 | Messaging / real-time | `conversations`/`messages` tables and Socket.IO exist, but there's no messaging module, route, API, or real-time use cases | Feature undefined | Confirm owner↔clinic messaging in v1; define real-time events (notifications, calendar updates, chat) | Phase 4–7 |
| GAP-28 | Reviews policy | Rating scale, edit window, clinic responses, moderation SLAs undefined | Feature detail | 1–5 stars; one review per completed appointment; clinic reply allowed | Phase 4+ |
| GAP-29 | AI assistant | Provider/model, vetted sources, consent UI, retention durations unspecified | Safety & privacy | Decide provider; RAG over vetted sources + the pet's own records; opt-in storage | Phase 8 |
| GAP-30 | Internationalization | "Worldwide" but no locales, currencies, tax rules, date formats, RTL | Schema + UI | Store currency per clinic; i18n framework from Phase 1; tax per clinic/country config | Blocker, Phase 1 (architecture) |
| GAP-31 | SLOs | No latency, uptime, Web Vitals, WCAG level, RPO/RTO targets | Can't verify NFRs | Define targets (e.g. WCAG 2.2 AA, p95 API < 300 ms) | Before Phase 9 |
| GAP-32 | Offline-safe drafts | Web-only app; mechanism undefined | UX reliability | Local draft persistence (IndexedDB) for long forms + autosave; full offline out of scope? | Phase 2 |
| GAP-33 | API coverage | Endpoints listed are examples; most modules have none | API design | Design per module during each phase; Swagger is the contract | Each phase |
| GAP-34 | Transitions | Status sets defined, but allowed transitions are not; lab-result owner visibility timing unclear | Workflow logic | Adopt §7 diagrams after review | Phases 3–6 |
| GAP-35 | Missing tables | `outbox_events`, idempotency keys, AI conversations, blog/help content, teleconsultations, departments/facilities, leave, care assignments, vaccination protocols | Schema | Add during the relevant phases | Phase 1+ |
| GAP-36 | Reminder tables | Generic `reminders` plus specialized `appointment_reminders`/`vaccination_reminders`; no medication reminder table | Duplication risk | Pick one polymorphic model | Phase 2 |
| GAP-37 | Clinic tenancy & plans | Relationship between clinic tenant, branches and subscription plan (per clinic vs. per branch billing) unspecified | Billing model | Subscription per clinic; branch count as an entitlement | Phase 7 |
| GAP-38 | Repo/tooling | Monorepo tooling, package manager, shared types, frontend port, hosting for Next.js not specified (only "AWS ECS or equivalent") | Setup | Single repo with `frontend/` and `backend/`; generated OpenAPI client | Phase 1 |

### 24.1 Source text issues noted during analysis

- Some enum and table names in the PDF are broken across lines by formatting (e.g. `CANCELLED_BY_OWNER`, `RESCHEDULE_REQUESTED`, `appointment_status_history`, `lab_result_values`). They were reconstructed from context; verify them against the original if any looks wrong.
- The source mixes research commentary (first person, "I will not invent…") with the formal spec. Only the spec parts are normative.

---

## Appendix A: Source Coverage Matrix

| Source section | Covered in |
|---|---|
| Intro §1 Product definition, market opportunity | §1, §2.1 |
| Intro §2 Top-10 competitor landscape & evidence | §3.4 |
| Intro §3 Market demand, niches, Reddit/Quora | §3.1–3.3, §3.5 |
| Intro §4 What makes PetCare better, signature features, exclusions | §2.3–2.6 |
| Part 1 Product vision | §1 |
| Part 2 Market research & competitor analysis, review rules | §3 |
| Part 3 Differentiation & quality requirements | §2.5, §8.1–8.4 |
| Part 4 Public website, auth, roles | §6.1, §6.2, §4 |
| Part 5 Owner dashboard, pet profiles, health profile, timeline | §6.3–6.6 |
| Part 6 Clinic directory, verification, doctor discovery | §6.8–6.10, §7.3 |
| Part 7 Booking, statuses, reliability, calendar, reminders | §5.2, §6.11–6.13, §7.1 |
| Part 8 Clinic dashboard, admin, doctors, patients | §6.14–6.17 |
| Part 9 EMR | §6.18–6.19 |
| Part 10 Prescriptions & medication | §6.21–6.23, §5.7 |
| Part 11 Vaccinations | §6.24 |
| Part 12 Laboratory | §6.25, §7.2 |
| Part 13 Nutrition & lifestyle | §6.27–6.30 |
| Part 14 Caregiver & household | §4.4, §5.5, §6.31 |
| Part 15 Billing, payments, subscriptions | §6.35–6.37 |
| Part 16 Notifications | §6.38 |
| Part 17 Reviews | §6.39 |
| Part 18 AI assistant | §6.40 |
| Part 19 Admin dashboard | §6.41 |
| Part 20 Frontend routes | §10.1 |
| Part 21 UI/UX design system | §10.3 |
| Part 22 Backend architecture & stack | §9, §11 |
| Part 23 Database design | §12 |
| Part 24 Multi-tenancy | §12.5–12.6 |
| Part 25 API design | §13 |
| Part 26 Swagger | §13.4 |
| Part 27 Security | §16 |
| Part 28 Background jobs | §15 |
| Part 29 File storage | §6.43, §16.4 |
| Part 30 Testing | §18 |
| Part 31 Seed data | §19 |
| Part 32 Observability | §20.1, §16.3 |
| Part 33 Deployment | §9.2, §20.2 |
| Part 34 Roadmap | §21 |
| Part 35 Acceptance criteria | §22 |
| Part 36 Claude Code execution instructions | §11.5, §18.4, §21 |

---

## Appendix B: Glossary

| Term | Meaning |
|---|---|
| **EMR** | Electronic Medical Record |
| **PIMS** | Practice Information Management System (veterinary practice software) |
| **SOAP** | Subjective, Objective, Assessment, Plan: clinical note format |
| **Medical Passport** | Portable, owner-controlled, exportable pet medical history |
| **Tenant** | A clinic (and its branches) whose operational data is isolated |
| **RLS** | PostgreSQL Row Level Security |
| **RBAC** | Role-Based Access Control |
| **Transactional outbox** | Writing domain events to a DB table in the same transaction as the change, then relaying them to a queue |
| **Idempotency key** | Client-supplied key ensuring a retried request is processed only once |
| **DLQ** | Dead-letter queue for jobs that exhausted retries |
| **Verified record** | A clinic-authored/verified record, distinguished from owner-entered data |
| **Amendment** | A correction to a signed clinical record that preserves the original |
| **DEMO record** | Clearly labelled fictional seed data |

---

*End of document. Source: `Pet care.pdf`. Annotated items (`[GAP]`, `[AMBIGUITY]`, `[SUGGESTION]`) are not requirements until the product owner confirms them.*

## Appendix C: Implementation Decisions (resolution of §24 gaps)

_Recorded during implementation (2026-11). Source requirements are unchanged; this appendix records how each gap was resolved in code. Details: `IMPLEMENTATION_STATUS.md`, `docs/`._

| Gap | Resolution in the implementation |
|---|---|
| GAP-01 Teleconsultation | Appointment `type = VIRTUAL`, with services marked `consultationType: VIRTUAL`. The clinic attaches an `https://` video link from its own provider; the owner sees it on the appointment. No built-in video. |
| GAP-02 Plans | Seeded editable plans: Free (2 pets, 500 MB, 1 shared person), Premium (25 pets), Clinic Starter (no billing or inventory), Clinic Professional and Enterprise (all modules). Admins edit prices and features. Medical records and exports are never gated. |
| GAP-03 Life stages | `life_stage_definitions` seeded from AAHA/AAFP guidelines for dogs and cats; shown on pet profiles. |
| GAP-04 Roles | GROOMER and PET_SITTER are household roles with permission presets (sitter: profile and care and medication logs; groomer: profile and care logs). |
| GAP-05 RBAC | Full catalogue in `backend/src/common/authz/permissions.ts`. SUPER_ADMIN alone can grant or revoke super admin, and the last super admin cannot be removed. |
| GAP-06 Departments | `clinic_departments` table exists; facilities are modelled as branch attributes. |
| GAP-07 / GAP-08 Pharmacy & inventory | Dispensing against active prescriptions with refill limits; inventory with batches, expiry, reorder level, earliest-expiry-first consumption and a movement ledger. Gated to Clinic Professional and above. |
| GAP-09 Payments | Owners can pay issued clinic invoices online through provider checkout when configured; clinics also record in-person payments. No platform commission is modelled. |
| GAP-10 Ownership transfer | Primary owner starts a transfer to an email; the recipient accepts with their own verified account (link valid 14 days, cancel/decline supported). The full medical history moves with the pet; all caregiver grants and care tasks end; clinic consents are revoked unless the sender opts to keep them; blocked while upcoming appointments exist; recipient’s plan pet limit applies. |
| GAP-11 Consent | `medical_record_access` with FULL/BASIC scope, optional expiry, revocable. Clinics always see the basic safety profile for booked patients. |
| GAP-12 Sessions & MFA | 15-minute access JWT, 30-day rotating refresh tokens with reuse detection, TOTP MFA, session list and logout everywhere, 10-minute step-up re-authentication for sensitive admin actions. Passkeys are not implemented. |
| GAP-13 Pet deletion | Pets are archived and restorable, never hard-deleted. |
| GAP-14 Privacy | Account deletion anonymizes the user and keeps clinic records; data export on every plan; essential cookies only. Jurisdiction-specific retention periods still need legal input (the legal pages say so). |
| GAP-15 Credentials | Credentials are submitted per doctor and reviewed by platform admins (verify, reject with reason, expire). |
| GAP-16 Booking policy | Temporary slot holds (per-clinic `reservationHoldMinutes`); per-clinic cancellation window with late-cancellation flag; lead time and booking horizon per clinic. |
| GAP-17 Routes | All implied pages exist (pet-health, how-it-works, library, help, blog, privacy, terms, billing, messages, caregivers, assistant, reports and passport, support, plus the full admin area). |
| GAP-18 Surgeries | Modelled as `treatments.type = SURGERY` and timeline record type `SURGERY`. |
| GAP-19 Passport | JSON schema `petcare.medical-passport/v1` plus PDF, generated asynchronously; download links expire after 7 days; verification source shown per entry; document SHA-256 checksums in JSON. |
| GAP-20 Geo search | Haversine distance on branch coordinates with radius filtering; geocoding through a provider abstraction (Nominatim or Google). |
| GAP-21 Validated data | Seeds cite sources (WSAVA, AAHA/AAFP, FCI and others); library articles cannot be published without a source. |
| GAP-22 Reports | Clinic reports (appointments, rates, new patients, revenue by day and method, doctor and service performance on advanced plans) and platform analytics. |
| GAP-24 Vaccination schedules | WSAVA vaccine catalogue with species; due dates come from recorded `nextDueAt` (set by the clinic or owner). There is no automatic age/location protocol engine. |
| GAP-25 External labs | Laboratory name is recorded per order; no external lab integrations. |
| GAP-26 Care responsibilities | `care_assignments` (feeding, medication, walking, appointments, grooming, other) shown in the shared care calendar; assignees are notified. |
| GAP-27 Messaging | Owner ↔ clinic conversations, allowed only with an existing care relationship; Socket.IO live updates; clinics can close and reopen conversations. |
| GAP-28 Reviews | 1–5 stars, one per completed appointment, optional doctor rating; clinics respond or report but cannot delete; admin moderation (publish, hide, remove). |
| GAP-29 AI assistant | Optional; Claude (`claude-opus-5-5` by default) behind a provider interface, with refusal fallback; deterministic emergency escalation; rules against diagnosis, prescription and dosing; pet records passed as labelled data; per-conversation consent with 7/30/90-day retention and an hourly purge; feature flag `ai_assistant`. Answers are grounded in published pet-care library articles (which must cite a vetted source), retrieved by keyword and returned to the user as sources. |
| GAP-30 Internationalization | Per-user and per-branch time zones and per-clinic currency are implemented; the UI is English only; tax is a per-line rate. |
| GAP-31 SLOs | Not defined; health endpoint and structured logs are available for monitoring. |
| GAP-32 Offline drafts | Consultation notes keep a local draft in the browser and save with optimistic concurrency; no service-worker offline mode. |
| GAP-34 Transitions | Explicit transition tables for appointments, lab orders, clinic verification, invoices and support tickets, enforced server-side with status history. |
| GAP-35 / GAP-36 Tables | Added `outbox_events`, `idempotency_keys`, `ai_conversations`/`ai_messages`, `content_articles`, `data_exports`; a single polymorphic `reminders` table. |
| GAP-37 Tenancy | The clinic is the tenant; branches belong to it; plan limits on branches and doctors; staff may be branch-restricted. **PostgreSQL RLS is not enabled** (service-layer isolation only). |
| GAP-38 Tooling | pnpm workspace (backend, frontend); shared conventions documented in `docs/`. |
