import { ArrowRight, BellRing, CalendarCheck2, Check, FileHeart, FlaskConical, Pill, ShieldCheck, Stethoscope, Syringe, Users } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

const FEATURES = [
  { icon: FileHeart, title: 'Universal medical passport', body: 'A portable, downloadable history for every pet that stays with you when you change vets.', tone: 'bg-primary-soft text-primary' },
  { icon: CalendarCheck2, title: 'Clear, reliable booking', body: 'Find clinics and doctors, see real availability and get unambiguous confirmations.', tone: 'bg-success-soft text-success' },
  { icon: BellRing, title: 'Reminders that stay in sync', body: 'Reminders follow real appointment, vaccine and prescription changes. No stale alerts.', tone: 'bg-warning-soft text-warning' },
  { icon: Pill, title: 'Prescription-linked doses', body: 'Every dose has an auditable status, with schedules that update when your vet changes them.', tone: 'bg-accent-soft text-accent' },
  { icon: Users, title: 'Household collaboration', body: 'Share feeding, medication and walks with family and caregivers, with access you can revoke.', tone: 'bg-info-soft text-info' },
  { icon: FlaskConical, title: 'Verified documents & lab results', body: 'Every document has an author, timestamp, status and version history.', tone: 'bg-primary-soft text-primary' },
];

const STAGES = [
  { img: '/images/puppy.jpg', stage: 'Puppy & kitten', focus: ['Vaccination series and boosters', 'Parasite prevention', 'Growth and weight tracking'] },
  { img: '/images/adult-dog.jpg', stage: 'Adult', focus: ['Annual wellness examinations', 'Weight and activity goals', 'Dental care routine'] },
  { img: '/images/senior-dog.jpg', stage: 'Senior', focus: ['More frequent check-ups', 'Medication schedules and doses', 'Mobility and comfort notes'] },
];

function FloatingChip({ icon: Icon, children, className, tone }: { icon: typeof Syringe; children: React.ReactNode; className: string; tone: string }) {
  return (
    <div className={`absolute flex items-center gap-2.5 rounded-2xl bg-surface/95 px-3.5 py-2.5 text-sm font-semibold shadow-[var(--shadow-pop)] ring-1 ring-border/60 backdrop-blur ${className}`}>
      <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${tone}`}><Icon className="h-4 w-4" /></span>{children}
    </div>
  );
}

export default function HomePage() {
  return (
    <>
      <section className="relative overflow-hidden border-b border-border/60 bg-gradient-to-br from-[#f3efff] via-background to-[#fdf4ff]">
        <div className="pointer-events-none absolute -left-32 top-10 h-80 w-80 rounded-full bg-[#ddd6fe]/50 blur-3xl" aria-hidden />
        <div className="mx-auto grid max-w-7xl items-center gap-14 px-4 py-16 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:py-24">
          <div className="relative">
            <p className="inline-flex items-center gap-2 rounded-full bg-surface px-3.5 py-1.5 text-xs font-semibold text-primary shadow-[var(--shadow-card)] ring-1 ring-border/60"><ShieldCheck className="h-3.5 w-3.5" /> Owner-controlled records · Clinic-grade software</p>
            <h1 className="mt-6 text-[42px] font-extrabold leading-[1.08] tracking-tight sm:text-[56px]">Everything your pet needs, <span className="bg-gradient-to-r from-primary to-[#a855f7] bg-clip-text text-transparent">in one place.</span></h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">From everyday care to professional veterinary treatment. PetCare connects pet owners, caregivers and veterinary clinics on one secure, permission-controlled platform.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg"><Link href="/register">Create a free account <ArrowRight /></Link></Button>
              <Button asChild size="lg" variant="outline"><Link href="/clinics">Find a clinic</Link></Button>
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
              {['Free to use', 'Your records stay yours', 'Share with any vet'].map((t) => <li key={t} className="inline-flex items-center gap-1.5"><span className="flex h-5 w-5 items-center justify-center rounded-full bg-success-soft text-success"><Check className="h-3 w-3" /></span>{t}</li>)}
            </ul>
          </div>

          <div className="relative mx-auto aspect-square w-full max-w-[520px]" aria-hidden>
            <div className="absolute inset-[6%] rounded-full bg-gradient-to-br from-[#c4b5fd] to-[#a78bfa] opacity-40 blur-2xl" />
            <div className="absolute inset-[8%] overflow-hidden rounded-[44px] border-[6px] border-white shadow-[var(--shadow-pop)]">
              <Image src="/images/adult-dog.jpg" alt="" fill priority sizes="(min-width: 1024px) 460px, 90vw" className="object-cover object-[50%_30%]" />
            </div>
            <div className="absolute -left-2 bottom-[6%] h-32 w-32 overflow-hidden rounded-full border-[5px] border-white shadow-[var(--shadow-pop)] sm:h-36 sm:w-36">
              <Image src="/images/puppy.jpg" alt="" fill sizes="144px" className="object-cover" />
            </div>
            <div className="absolute -right-2 top-[4%] h-28 w-28 overflow-hidden rounded-full border-[5px] border-white shadow-[var(--shadow-pop)] sm:h-32 sm:w-32">
              <Image src="/images/senior-dog.jpg" alt="" fill sizes="128px" className="object-cover object-[60%_40%]" />
            </div>
            <FloatingChip icon={Syringe} tone="bg-warning-soft text-warning" className="left-[2%] top-[18%]">Vaccination reminders</FloatingChip>
            <FloatingChip icon={FileHeart} tone="bg-primary-soft text-primary" className="bottom-[14%] right-[-2%]">Shared with your vet</FloatingChip>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-semibold text-primary">Care that grows with them</p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Guidance for every life stage</h2>
          <p className="mt-3 text-muted-foreground">PetCare adapts its care focus to your pet’s species and age, based on published veterinary life-stage guidelines. Your veterinarian always has the final word.</p>
        </div>
        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {STAGES.map((s) => (
            <article key={s.stage} className="group overflow-hidden rounded-3xl border border-border/80 bg-surface shadow-[var(--shadow-card)] transition-all hover:-translate-y-1 hover:shadow-[var(--shadow-pop)]">
              <div className="relative h-56 overflow-hidden">
                <Image src={s.img} alt="" fill sizes="(min-width: 768px) 33vw, 100vw" className="object-cover transition-transform duration-500 group-hover:scale-105" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-black/0 to-transparent" />
                <h3 className="absolute bottom-4 left-5 text-xl font-bold text-white">{s.stage}</h3>
              </div>
              <ul className="space-y-2.5 p-5">{s.focus.map((f) => <li key={f} className="flex items-center gap-2.5 text-sm"><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary"><Check className="h-3 w-3" /></span>{f}</li>)}</ul>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-border/60 bg-surface">
        <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
          <h2 className="max-w-2xl text-3xl font-bold tracking-tight">Built to fix what pet owners and clinics actually struggle with</h2>
          <p className="mt-3 max-w-2xl text-muted-foreground">Lost lab results, reminders that never stop, records stuck at one clinic, confusing appointment states. PetCare is designed around reliability first.</p>
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="rounded-3xl border border-border/80 bg-background/60 p-6 transition-all hover:-translate-y-0.5 hover:bg-surface hover:shadow-[var(--shadow-pop)]">
                <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${f.tone}`}><f.icon className="h-5 w-5" /></span>
                <h3 className="mt-5 text-lg font-bold">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <div className="relative overflow-hidden rounded-[32px] bg-gradient-to-br from-primary via-[#7c4dde] to-[#a855f7] p-8 text-white shadow-[var(--shadow-pop)] sm:p-12">
          <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-white/10 blur-2xl" aria-hidden />
          <div className="relative flex flex-col items-start gap-8 md:flex-row md:items-center md:justify-between">
            <div className="flex items-start gap-5">
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15"><Stethoscope className="h-7 w-7" /></span>
              <div>
                <h2 className="text-2xl font-bold sm:text-3xl">Run your veterinary clinic on PetCare</h2>
                <p className="mt-2 max-w-xl text-white/85">One connected workflow from booking to consultation, prescription, laboratory, invoice and follow-up, with owners already on the platform.</p>
              </div>
            </div>
            <Button asChild size="lg" className="bg-white text-primary shadow-none hover:bg-white/90"><Link href="/for-clinics">Explore clinic software <ArrowRight /></Link></Button>
          </div>
        </div>
      </section>
    </>
  );
}
