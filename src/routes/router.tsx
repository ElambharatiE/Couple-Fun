import { lazy, Suspense } from 'react'
import { createBrowserRouter, Navigate, Outlet, RouterProvider } from 'react-router-dom'
import { LoadingScreen } from '@/components/common/common'
import { RouteError } from '@/components/common/RouteError'
import { RedirectIfAuthed, RequireAuth, RequireCouple } from './guards'

const page = <T extends { default: React.ComponentType }>(loader: () => Promise<T>) => lazy(loader)

const LandingPage = page(() => import('@/features/landing/LandingPage'))
const PrivacyPage = page(() => import('@/features/landing/PrivacyPage'))
const TermsPage = page(() => import('@/features/landing/TermsPage'))
const LoginPage = page(() => import('@/features/auth/LoginPage'))
const SignupPage = page(() => import('@/features/auth/SignupPage'))
const ForgotPasswordPage = page(() => import('@/features/auth/ForgotPasswordPage'))
const ResetPasswordPage = page(() => import('@/features/auth/ResetPasswordPage'))
const VerifyEmailPage = page(() => import('@/features/auth/VerifyEmailPage'))
const OnboardingPage = page(() => import('@/features/onboarding/OnboardingPage'))
const DashboardPage = page(() => import('@/features/dashboard/DashboardPage'))
const ChatPage = page(() => import('@/features/chat/ChatPage'))
const GamesPage = page(() => import('@/features/games/GamesPage'))
const GamePlayPage = page(() => import('@/features/games/GamePlayPage'))
const ChallengesPage = page(() => import('@/features/challenges/ChallengesPage'))
const PointsPage = page(() => import('@/features/points/PointsPage'))
const RewardsPage = page(() => import('@/features/rewards/RewardsPage'))
const AchievementsPage = page(() => import('@/features/achievements/AchievementsPage'))
const MediatorPage = page(() => import('@/features/mediator/MediatorPage'))
const AssistantPage = page(() => import('@/features/assistant/AssistantPage'))
const WishlistPage = page(() => import('@/features/wishlist/WishlistPage'))
const CalendarPage = page(() => import('@/features/calendar/CalendarPage'))
const MemoriesPage = page(() => import('@/features/memories/MemoriesPage'))
const JournalPage = page(() => import('@/features/journal/JournalPage'))
const ScrapbookPage = page(() => import('@/features/scrapbook/ScrapbookPage'))
const DrawingPage = page(() => import('@/features/drawing/DrawingPage'))
const ListenPage = page(() => import('@/features/listen/ListenPage'))
const WatchPage = page(() => import('@/features/watch/WatchPage'))
const NotificationsPage = page(() => import('@/features/notifications/NotificationsPage'))
const SettingsPage = page(() => import('@/features/settings/SettingsPage'))
const NotFoundPage = page(() => import('@/features/landing/NotFoundPage'))

function Root() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <Outlet />
    </Suspense>
  )
}

export const routes = [
  {
    element: <Root />,
    errorElement: <RouteError />,
    children: [
      { path: '/', element: <LandingPage /> },
      { path: '/privacy', element: <PrivacyPage /> },
      { path: '/terms', element: <TermsPage /> },
      {
        element: <RedirectIfAuthed />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/signup', element: <SignupPage /> },
          { path: '/forgot-password', element: <ForgotPasswordPage /> },
        ],
      },
      { path: '/verify-email', element: <VerifyEmailPage /> },
      {
        element: <RequireAuth />,
        children: [
          { path: '/reset-password', element: <ResetPasswordPage /> },
          { path: '/onboarding', element: <OnboardingPage /> },
          {
            path: '/app',
            element: <RequireCouple />,
            children: [
              { index: true, element: <DashboardPage /> },
              { path: 'chat', element: <ChatPage /> },
              { path: 'games', element: <GamesPage /> },
              { path: 'games/:slug', element: <GamePlayPage /> },
              { path: 'challenges', element: <ChallengesPage /> },
              { path: 'points', element: <PointsPage /> },
              { path: 'rewards', element: <RewardsPage /> },
              { path: 'achievements', element: <AchievementsPage /> },
              { path: 'mediator', element: <MediatorPage /> },
              { path: 'assistant', element: <AssistantPage /> },
              { path: 'wishlist', element: <WishlistPage /> },
              { path: 'calendar', element: <CalendarPage /> },
              { path: 'memories', element: <MemoriesPage /> },
              { path: 'journal', element: <JournalPage /> },
              { path: 'scrapbook', element: <ScrapbookPage /> },
              { path: 'drawing', element: <DrawingPage /> },
              { path: 'listen', element: <ListenPage /> },
              { path: 'watch', element: <WatchPage /> },
              { path: 'notifications', element: <NotificationsPage /> },
              { path: 'settings', element: <SettingsPage /> },
              { path: '*', element: <Navigate to="/app" replace /> },
            ],
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]

export function AppRouter() {
  return <RouterProvider router={createBrowserRouter(routes)} />
}
