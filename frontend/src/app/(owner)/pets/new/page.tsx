import { PetForm } from '@/components/pets/pet-form';
import { PageHeader } from '@/components/ui/page-header';

export default function NewPetPage() {
  return (<div className="mx-auto max-w-3xl"><PageHeader title="Add a pet" description="Only the name and species are required. You can add details any time." /><PetForm /></div>);
}
