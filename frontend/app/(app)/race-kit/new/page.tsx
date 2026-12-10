import Link from 'next/link'
import { PreparationForm } from '../_components/preparation-form'

export default function NewRacePreparationPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-4">
      <Link href="/race-kit" className="underline">Retour aux préparations</Link>
      <h1 className="text-2xl font-bold">Nouvelle préparation HYROX</h1>
      <PreparationForm />
    </main>
  )
}
