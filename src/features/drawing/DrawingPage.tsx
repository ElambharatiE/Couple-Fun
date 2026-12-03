import { useSearchParams } from 'react-router-dom'
import { Palette } from 'lucide-react'
import { PageHeader } from '@/components/common/common'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/controls'
import { CanvasView } from './CanvasView'
import { GalleryTab } from './GalleryTab'
import { SessionList } from './SessionList'

export default function DrawingPage() {
  const [params, setParams] = useSearchParams()
  const sessionId = params.get('s')
  const tab = params.get('tab') === 'gallery' ? 'gallery' : 'canvas'

  function open(id: string | null) {
    const next = new URLSearchParams(params)
    next.delete('tab')
    if (id) next.set('s', id)
    else next.delete('s')
    setParams(next)
  }

  function setTab(value: string) {
    const next = new URLSearchParams(params)
    if (value === 'gallery') next.set('tab', 'gallery')
    else next.delete('tab')
    setParams(next)
  }

  return (
    <>
      <PageHeader title="Draw Together" icon={Palette} description="A shared canvas where you both draw at the same time. Save your favourites to the gallery." />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4">
          <TabsTrigger value="canvas">Canvas</TabsTrigger>
          <TabsTrigger value="gallery">Gallery</TabsTrigger>
        </TabsList>
        <TabsContent value="canvas">
          {sessionId ? <CanvasView key={sessionId} sessionId={sessionId} onBack={() => open(null)} /> : <SessionList onOpen={open} />}
        </TabsContent>
        <TabsContent value="gallery">
          <GalleryTab />
        </TabsContent>
      </Tabs>
    </>
  )
}
