/**
 * Reference data. Clinical reference content cites its source and last-update date (Part 31).
 * Breed names follow public registry nomenclature (FCI for dogs; TICA/CFA for cats). No copyrighted
 * datasets are copied: names only, no proprietary descriptions.
 */
export const SPECIES = [
  { code: 'DOG', name: 'Dog', sortOrder: 1 },
  { code: 'CAT', name: 'Cat', sortOrder: 2 },
  { code: 'BIRD', name: 'Bird', sortOrder: 3 },
  { code: 'RABBIT', name: 'Rabbit', sortOrder: 4 },
  { code: 'FISH', name: 'Fish', sortOrder: 5 },
  { code: 'REPTILE', name: 'Reptile', sortOrder: 6 },
  { code: 'SMALL_MAMMAL', name: 'Small mammal', sortOrder: 7 },
  { code: 'OTHER', name: 'Other', sortOrder: 99 },
];

export const BREEDS: Record<string, { names: string[]; source: string }> = {
  DOG: {
    source: 'Fédération Cynologique Internationale (FCI) breed nomenclature',
    names: ['Mixed breed', 'Labrador Retriever', 'Golden Retriever', 'German Shepherd Dog', 'French Bulldog', 'Bulldog', 'Poodle', 'Beagle', 'Rottweiler', 'Dachshund', 'Yorkshire Terrier', 'Boxer', 'Siberian Husky', 'Cavalier King Charles Spaniel', 'Shih Tzu', 'Chihuahua', 'Border Collie', 'Australian Shepherd', 'Pembroke Welsh Corgi', 'Great Dane', 'Dobermann', 'Bernese Mountain Dog', 'Pug', 'Maltese', 'Miniature Schnauzer', 'Jack Russell Terrier', 'Shiba', 'Cocker Spaniel', 'Bichon Frise', 'Staffordshire Bull Terrier'],
  },
  CAT: {
    source: 'The International Cat Association (TICA) / Cat Fanciers’ Association (CFA) breed lists',
    names: ['Domestic shorthair', 'Domestic longhair', 'Maine Coon', 'Persian', 'Ragdoll', 'British Shorthair', 'Siamese', 'Bengal', 'Sphynx', 'Abyssinian', 'Scottish Fold', 'Russian Blue', 'Norwegian Forest Cat', 'Birman', 'Devon Rex', 'Oriental Shorthair', 'Burmese', 'Exotic Shorthair'],
  },
  BIRD: { source: 'Common companion-bird species names', names: ['Budgerigar', 'Cockatiel', 'African Grey Parrot', 'Lovebird', 'Canary', 'Conure', 'Cockatoo', 'Macaw', 'Finch'] },
  RABBIT: { source: 'American Rabbit Breeders Association (ARBA) breed names', names: ['Mixed breed', 'Holland Lop', 'Netherland Dwarf', 'Mini Rex', 'Lionhead', 'Flemish Giant', 'Dutch', 'Mini Lop'] },
  FISH: { source: 'Common aquarium species names', names: ['Goldfish', 'Betta', 'Guppy', 'Koi', 'Angelfish', 'Tetra', 'Molly'] },
  REPTILE: { source: 'Common companion-reptile species names', names: ['Leopard gecko', 'Bearded dragon', 'Ball python', 'Corn snake', 'Red-eared slider', 'Crested gecko', 'Tortoise'] },
  SMALL_MAMMAL: { source: 'Common small companion mammal species names', names: ['Guinea pig', 'Hamster', 'Ferret', 'Chinchilla', 'Rat', 'Mouse', 'Gerbil', 'Hedgehog'] },
};

/** WSAVA 2024 Guidelines for the Vaccination of Dogs and Cats (core / non-core antigens). Names only. */
export const VACCINES = {
  source: 'WSAVA Guidelines for the Vaccination of Dogs and Cats (2024)',
  sourceUpdatedAt: new Date('2024-01-01'),
  items: [
    { name: 'Canine distemper virus (CDV)', speciesCodes: ['DOG'], targetDiseases: ['Canine distemper'] },
    { name: 'Canine adenovirus (CAV-2)', speciesCodes: ['DOG'], targetDiseases: ['Infectious canine hepatitis'] },
    { name: 'Canine parvovirus type 2 (CPV-2)', speciesCodes: ['DOG'], targetDiseases: ['Canine parvovirus'] },
    { name: 'Leptospira', speciesCodes: ['DOG'], targetDiseases: ['Leptospirosis'] },
    { name: 'Bordetella bronchiseptica', speciesCodes: ['DOG'], targetDiseases: ['Infectious tracheobronchitis (kennel cough)'] },
    { name: 'Canine parainfluenza virus (CPiV)', speciesCodes: ['DOG'], targetDiseases: ['Canine parainfluenza'] },
    { name: 'Borrelia burgdorferi', speciesCodes: ['DOG'], targetDiseases: ['Lyme disease'] },
    { name: 'Rabies', speciesCodes: ['DOG', 'CAT'], targetDiseases: ['Rabies'] },
    { name: 'Feline panleukopenia virus (FPV)', speciesCodes: ['CAT'], targetDiseases: ['Feline panleukopenia'] },
    { name: 'Feline calicivirus (FCV)', speciesCodes: ['CAT'], targetDiseases: ['Feline calicivirus infection'] },
    { name: 'Feline herpesvirus-1 (FHV-1)', speciesCodes: ['CAT'], targetDiseases: ['Feline viral rhinotracheitis'] },
    { name: 'Feline leukaemia virus (FeLV)', speciesCodes: ['CAT'], targetDiseases: ['Feline leukaemia'] },
    { name: 'Chlamydia felis', speciesCodes: ['CAT'], targetDiseases: ['Feline chlamydiosis'] },
  ],
};

/**
 * Life-stage definitions (Pet Life-Stage Engine, GAP-03).
 * Cats: AAHA/AAFP Feline Life Stage Guidelines (2021). Dogs: AAHA Canine Life Stage Guidelines (2019).
 * The canine senior stage is defined as the last 25% of estimated lifespan (breed/size dependent), so it
 * is not assigned automatically: a veterinarian sets it.
 */
export const LIFE_STAGES = [
  { species: 'CAT', stage: 'JUVENILE', label: 'Kitten', minAgeMonths: 0, maxAgeMonths: 12, source: 'AAHA/AAFP Feline Life Stage Guidelines (2021)', sourceUpdatedAt: '2021-01-01',
    description: 'Birth up to 1 year.', careFocus: ['Vaccination series as advised by your veterinarian', 'Parasite prevention plan', 'Spay/neuter discussion', 'Socialization and handling', 'Microchip identification'] },
  { species: 'CAT', stage: 'YOUNG_ADULT', label: 'Young adult', minAgeMonths: 12, maxAgeMonths: 84, source: 'AAHA/AAFP Feline Life Stage Guidelines (2021)', sourceUpdatedAt: '2021-01-01',
    description: '1 to 6 years.', careFocus: ['Annual wellness examination', 'Weight and body condition monitoring', 'Dental care', 'Environmental enrichment'] },
  { species: 'CAT', stage: 'MATURE_ADULT', label: 'Mature adult', minAgeMonths: 84, maxAgeMonths: 132, source: 'AAHA/AAFP Feline Life Stage Guidelines (2021)', sourceUpdatedAt: '2021-01-01',
    description: '7 to 10 years.', careFocus: ['Wellness examination at least annually', 'Discuss screening tests with your veterinarian', 'Weight and appetite monitoring', 'Dental care'] },
  { species: 'CAT', stage: 'SENIOR', label: 'Senior', minAgeMonths: 132, maxAgeMonths: null, source: 'AAHA/AAFP Feline Life Stage Guidelines (2021)', sourceUpdatedAt: '2021-01-01',
    description: 'Over 10 years.', careFocus: ['More frequent veterinary check-ups as advised', 'Monitor mobility, appetite, thirst and litter habits', 'Medication adherence tracking', 'Comfort and accessibility at home'] },
  { species: 'DOG', stage: 'JUVENILE', label: 'Puppy', minAgeMonths: 0, maxAgeMonths: 9, source: 'AAHA Canine Life Stage Guidelines (2019)', sourceUpdatedAt: '2019-01-01',
    description: 'Birth to cessation of rapid growth (about 6–9 months, varies with breed size).', careFocus: ['Vaccination series as advised by your veterinarian', 'Parasite prevention plan', 'Socialization and training', 'Spay/neuter discussion', 'Microchip identification'] },
  { species: 'DOG', stage: 'YOUNG_ADULT', label: 'Young adult', minAgeMonths: 9, maxAgeMonths: 48, source: 'AAHA Canine Life Stage Guidelines (2019)', sourceUpdatedAt: '2019-01-01',
    description: 'Until completion of physical and social maturation (about 3–4 years).', careFocus: ['Annual wellness examination', 'Weight and body condition monitoring', 'Dental care', 'Exercise and training'] },
  { species: 'DOG', stage: 'MATURE_ADULT', label: 'Mature adult', minAgeMonths: 48, maxAgeMonths: null, source: 'AAHA Canine Life Stage Guidelines (2019)', sourceUpdatedAt: '2019-01-01',
    description: 'Until the last 25% of estimated lifespan. The senior stage depends on breed and size; your veterinarian determines it.', careFocus: ['Annual wellness examination', 'Weight management', 'Dental care', 'Ask your veterinarian when senior screening should begin'] },
];

export const SERVICE_CATEGORIES = ['Consultation', 'Vaccination', 'Dental', 'Surgery', 'Diagnostics', 'Laboratory', 'Imaging', 'Grooming', 'Emergency', 'Wellness', 'Telehealth', 'Other'];
export const MEASUREMENT_UNITS = {
  weight: ['kg', 'lb', 'g'],
  length: ['cm', 'in'],
  temperature: ['°C', '°F'],
  volume: ['ml', 'l', 'cup'],
  portion: ['g', 'kg', 'cup', 'can', 'pouch', 'piece', 'ml', 'oz'],
  distance: ['km', 'mi'],
};
export const MEDICAL_RECORD_CATEGORIES = ['CONSULTATION_NOTE', 'DIAGNOSIS', 'TREATMENT', 'SURGERY', 'PROCEDURE', 'VACCINATION', 'LAB_RESULT', 'PRESCRIPTION', 'IMAGING', 'ALLERGY', 'NOTE', 'OTHER'];

/**
 * Subscription plans (Part 15.3). Prices are admin-editable defaults pending a product decision (GAP-02).
 * Essential medical records are never paywalled and exports always stay available.
 */
export const PLANS = [
  { code: 'FREE', name: 'Free', audience: 'OWNER', description: 'Everything you need to keep one or two pets healthy.', priceMonthly: 0, priceYearly: 0, sortOrder: 1,
    entitlements: { maxPets: 2, storageMb: 500, maxHouseholdMembers: 1, advancedAnalytics: false, advancedReports: false, reminderCustomization: false },
    features: ['Up to 2 pet profiles', 'Medical records, vaccinations and medications', 'Appointment booking and history', 'Basic reminders', '500 MB document storage', '1 shared caregiver', 'Full medical passport export'] },
  { code: 'PREMIUM', name: 'Premium', audience: 'OWNER', description: 'For multi-pet households and pets with ongoing care.', priceMonthly: 0, priceYearly: 0, sortOrder: 2,
    entitlements: { maxPets: 25, storageMb: 10_240, maxHouseholdMembers: 10, advancedAnalytics: true, advancedReports: true, reminderCustomization: true },
    features: ['Up to 25 pets', 'Advanced health analytics', '10 GB document storage', 'Family collaboration (up to 10 members)', 'Advanced reports', 'Enhanced reminder customization'] },
  { code: 'CLINIC_STARTER', name: 'Clinic Starter', audience: 'CLINIC', description: 'Run appointments and records for a small practice.', priceMonthly: 0, priceYearly: 0, sortOrder: 3,
    entitlements: { maxBranches: 1, maxDoctors: 2, billing: false, inventory: false, advancedReports: false, automatedReminders: false, apiIntegrations: false },
    features: ['Clinic profile', 'Appointment management', 'Patient directory', 'Basic EMR', 'Staff management'] },
  { code: 'CLINIC_PROFESSIONAL', name: 'Clinic Professional', audience: 'CLINIC', description: 'Complete practice management for growing clinics.', priceMonthly: 0, priceYearly: 0, sortOrder: 4,
    entitlements: { maxBranches: 3, maxDoctors: 15, billing: true, inventory: true, advancedReports: true, automatedReminders: true, apiIntegrations: false },
    features: ['Multi-doctor management', 'Invoicing', 'Inventory and pharmacy', 'Advanced reporting', 'Automated reminders', 'Up to 3 branches'] },
  { code: 'CLINIC_ENTERPRISE', name: 'Clinic Enterprise', audience: 'CLINIC', description: 'Hospitals and groups with many branches.', priceMonthly: 0, priceYearly: 0, sortOrder: 5,
    entitlements: { maxBranches: 1000, maxDoctors: 1000, billing: true, inventory: true, advancedReports: true, automatedReminders: true, apiIntegrations: true },
    features: ['Unlimited branches', 'Advanced roles', 'API integrations', 'Audit and compliance features', 'Advanced analytics'] },
] as const;

export const FEATURE_FLAGS = [
  { key: 'ai_assistant', description: 'Optional AI pet-care assistant (requires an AI provider key)', enabled: true },
  { key: 'teleconsultation', description: 'Virtual consultations with clinic-provided video links', enabled: true },
  { key: 'sms_notifications', description: 'SMS channel (requires SMS provider)', enabled: false },
];

/** Author id for platform-authored seed content ("PetCare team"). */
export const SYSTEM_AUTHOR_ID = '00000000-0000-0000-0000-000000000000';

/**
 * Initial content. Library articles are general guidance with their source cited; they are deliberately
 * conservative and always direct owners to a veterinarian. Admins can edit or archive them.
 */
export const SEED_ARTICLES = [
  {
    type: 'LIBRARY', slug: 'core-vaccines-dogs-and-cats', category: 'Vaccination', title: 'Core vaccines for dogs and cats',
    excerpt: 'Which vaccines every dog and cat should have, and how puppy and kitten courses are usually timed.',
    source: 'WSAVA Guidelines for the Vaccination of Dogs and Cats (2024)',
    body: `Core vaccines protect against serious, widespread diseases and are recommended for every dog and cat, whatever their lifestyle. Non-core vaccines depend on where your pet lives and what it does, so your veterinarian will advise on those.

## Dogs
- Canine distemper virus
- Canine adenovirus (infectious canine hepatitis)
- Canine parvovirus
- Rabies, where the disease is present or the law requires it

## Cats
- Feline panleukopenia
- Feline herpesvirus-1 and feline calicivirus (cat flu)
- Rabies, where the disease is present or the law requires it

## Puppies and kittens
Protection from the mother’s antibodies fades at an unpredictable age, so young animals receive a series of doses. Courses usually start at 6–8 weeks of age and are repeated every 2–4 weeks until about 16 weeks or older, followed by a booster later in the first year.

## Adults
After the first-year booster, many core vaccines do not need to be repeated every year. Your veterinarian will set an interval based on the vaccine used, your pet’s health and local rules.

Record each vaccination in PetCare to get a reminder before the next one is due. Ask your veterinarian which schedule is right for your pet.`,
  },
  {
    type: 'LIBRARY', slug: 'common-foods-toxic-to-pets', category: 'Safety', title: 'Common foods and plants that are toxic to pets',
    excerpt: 'Everyday foods and plants that can poison dogs and cats, and what to do if your pet eats one.',
    source: 'ASPCA Animal Poison Control Center: People foods to avoid feeding your pets; toxic and non-toxic plants list',
    body: `Some foods that are safe for people can make pets seriously ill. If you think your pet has eaten something toxic, contact your veterinarian or an animal poison control service straight away, even if your pet seems fine. Do not try to make your pet vomit unless a veterinarian tells you to.

## Foods
- Chocolate, coffee and other caffeine
- Xylitol (a sweetener in some sugar-free gum, sweets, baked goods and peanut butters)
- Grapes, raisins, currants and sultanas
- Onions, garlic, leeks and chives
- Alcohol, and raw bread dough
- Macadamia nuts (dogs)

## Plants
- Lilies (Lilium and Hemerocallis species) are extremely dangerous to cats: even pollen or water from the vase can cause kidney failure.
- Sago palm, and many bulbs such as tulips and daffodils

## What to have ready
Note what your pet ate, roughly how much and when, and bring the packaging or plant with you to the clinic.`,
  },
  {
    type: 'LIBRARY', slug: 'signs-of-a-pet-emergency', category: 'Emergencies', title: 'Signs your pet needs emergency care',
    excerpt: 'Symptoms that mean you should contact a veterinarian or emergency clinic immediately.',
    source: 'American Veterinary Medical Association (AVMA): First aid tips for pet owners',
    body: `Contact a veterinarian or an emergency clinic immediately, and don’t wait to see if things improve, if your pet:

- has difficulty breathing, or blue or very pale gums
- collapses, can’t stand, or is unresponsive
- has a seizure
- may have eaten something poisonous
- is bleeding heavily, or the bleeding won’t stop
- has been hit by a car or had a fall, even if it seems fine
- has a swollen, hard belly or tries to vomit without bringing anything up
- strains to urinate but produces little or no urine (especially male cats)
- shows signs of heatstroke: heavy panting, drooling, weakness after heat exposure
- has blood in its vomit or stool, or repeated vomiting or diarrhoea
- has an eye injury

Call ahead if you can, so the clinic can prepare. Keep your vet’s number and the nearest emergency clinic in your phone, and find clinics near you in PetCare.`,
  },
  {
    type: 'HELP', slug: 'sharing-records-with-a-clinic', category: 'Medical records', title: 'Sharing your pet’s records with a clinic',
    excerpt: 'What clinics can see, how to share full history, and how to stop sharing.',
    source: null,
    body: `When you book with a clinic, it can see your pet’s basic safety profile (allergies, conditions and vaccinations) and the records it creates itself.

## Sharing full history
When booking, tick the option to share your pet’s full medical history. You can also manage sharing from your pet’s profile.

## Stopping
You can revoke a clinic’s access at any time. Records the clinic created stay with the clinic, as the law usually requires.`,
  },
  {
    type: 'HELP', slug: 'inviting-family-and-pet-sitters', category: 'Household', title: 'Inviting family and pet sitters',
    excerpt: 'Give someone access to one or more pets, choose what they can do, and end access when you like.',
    source: null,
    body: `Go to **Household & caregivers** and choose **Invite**.

1. Enter their email address. They’ll use their own PetCare account. Passwords are never shared.
2. Choose a role (family member, caregiver, pet sitter or groomer), the pets they can see and what they can do.
3. Optionally set an end date, for example the last day of a pet sitter’s booking.

You can change permissions for each pet or remove someone at any time. Removal takes effect immediately.`,
  },
  {
    type: 'HELP', slug: 'transferring-a-pet-to-a-new-owner', category: 'Pets', title: 'Transferring a pet to a new owner',
    excerpt: 'Rehoming, adoption or a breeder handover: how ownership transfer works.',
    source: null,
    body: `Open the pet’s profile and choose **Transfer ownership**. Enter the new owner’s email address and, if you like, a message.

- The new owner accepts from the email link or their PetCare account. The link expires after 14 days.
- The pet’s complete medical history moves with the pet.
- When the transfer is accepted, you and anyone you shared the pet with lose access. Download the medical passport first if you want a copy.
- Clinics with consent keep seeing the history only if you chose that option. Otherwise the new owner decides.
- Upcoming appointments must be cancelled or completed before you can start a transfer.

You can cancel a pending transfer at any time.`,
  },
] as const;
