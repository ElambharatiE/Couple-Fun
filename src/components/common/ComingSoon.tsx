import { Hammer } from 'lucide-react'
import { EmptyState, PageHeader } from './common'

export function ComingSoon({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} />
      <EmptyState icon={Hammer} title="Being built" description="This section is under construction." />
    </>
  )
}
