import { useLocation, useSearchParams } from 'react-router-dom'
import { Bell, Database, Heart, Lock, Palette, ShieldCheck, Settings, User, type LucideIcon } from 'lucide-react'
import { LoadingScreen, PageHeader } from '@/components/common/common'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/controls'
import { useAuth } from '@/providers/AuthProvider'
import { parseTab, type SettingsTab } from './helpers'
import { ProfileTab } from './ProfileTab'
import { RelationshipTab } from './RelationshipTab'
import { AppearanceTab, NotificationsTab, PrivacyTab } from './PreferenceTabs'
import { SecurityTab } from './SecurityTab'
import { DataTab } from './DataTab'

const TABS: { value: SettingsTab; label: string; icon: LucideIcon }[] = [
  { value: 'profile', label: 'Profile', icon: User },
  { value: 'relationship', label: 'Relationship', icon: Heart },
  { value: 'appearance', label: 'Appearance', icon: Palette },
  { value: 'privacy', label: 'Privacy', icon: Lock },
  { value: 'notifications', label: 'Notifications', icon: Bell },
  { value: 'security', label: 'Security', icon: ShieldCheck },
  { value: 'data', label: 'Data & account', icon: Database },
]

export default function SettingsPage() {
  const { profile } = useAuth()
  const { search, hash } = useLocation()
  const [params, setParams] = useSearchParams()
  const tab = parseTab(search, hash)

  function onTabChange(next: string) {
    const nextParams = new URLSearchParams(params)
    nextParams.set('tab', next)
    setParams(nextParams, { replace: true })
  }

  if (!profile) return <LoadingScreen label="Loading your settings…" />

  return (
    <div className="animate-fade-in">
      <PageHeader title="Settings" icon={Settings} description="Make True Lover feel like yours." />
      <Tabs value={tab} onValueChange={onTabChange}>
        <TabsList aria-label="Settings sections" className="flex w-full justify-start sm:w-auto">
          {TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              <t.icon className="h-4 w-4" aria-hidden />
              <span>{t.label}</span>
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="profile"><ProfileTab /></TabsContent>
        <TabsContent value="relationship"><RelationshipTab /></TabsContent>
        <TabsContent value="appearance"><AppearanceTab /></TabsContent>
        <TabsContent value="privacy"><PrivacyTab /></TabsContent>
        <TabsContent value="notifications"><NotificationsTab /></TabsContent>
        <TabsContent value="security"><SecurityTab /></TabsContent>
        <TabsContent value="data"><DataTab /></TabsContent>
      </Tabs>
    </div>
  )
}
