import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Clapperboard } from 'lucide-react'
import { PageHeader } from '@/components/common/common'
import { ExternalRoom, type ExternalInfo } from './ExternalRoom'
import { WatchHome } from './WatchHome'
import { WatchRoom } from './WatchRoom'

export default function WatchPage() {
  const [params, setParams] = useSearchParams()
  const sessionId = params.get('s')
  // `undefined` = not in an external room; `null` = joined without info
  const [external, setExternal] = useState<ExternalInfo | null | undefined>(undefined)

  function open(id: string | null) {
    const next = new URLSearchParams(params)
    if (id) next.set('s', id)
    else next.delete('s')
    setParams(next)
  }

  let body
  if (external !== undefined) body = <ExternalRoom info={external} onBack={() => setExternal(undefined)} />
  else if (sessionId) body = <WatchRoom key={sessionId} sessionId={sessionId} onBack={() => open(null)} />
  else body = <WatchHome onOpen={open} onOpenExternal={setExternal} />

  return (
    <>
      <PageHeader title="Watch Together" icon={Clapperboard} description="Watch the same video in sync, react live, and press play together." />
      {body}
    </>
  )
}
