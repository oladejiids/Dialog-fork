import { Routes, Route, useParams } from 'react-router-dom';
import LoginPage from './components/pages/login'; // Adjust path to your Login component
import { AppSidebar } from '@/components/partials/sidebar/app-sidebar';
import HomeAnon from '@/components/pages/home-anon';
import Home from '@/components/pages/home';
import OnboardingPage from '@/components/pages/onboarding';
import SharedPage from '@/components/pages/shared';
import { useAuth } from '@/context/AuthContext';
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import AppHeader from '@/components/partials/app-header';
import VideoGalleryPage from '@/components/pages/video-gallery-page';
import ProjectsIndexPage from '@/components/pages/projects';
import type { VideoItem } from '@/components/partials/video-gallery';
import ComingSoon from '@/components/pages/coming-soon';
import SettingsPage from '@/components/pages/settings';
import VideoDetailPage from '@/components/pages/video-detail';
import NotFound from '@/components/pages/not-found';
import AuthCallbackPage from '@/components/pages/auth-callback';
import InvitePage from '@/components/pages/invite';

function App() {
  const { isAuthenticated, profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // Redirect to onboarding when authenticated but no team selected
  useEffect(() => {
    if (isAuthenticated && !profile?.team) {
      // First, fetch user's teams
      const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/';
      fetch(`${apiBase}teams`, { credentials: 'include' })
        .then(res => res.ok ? res.json() : [])
        .then(userTeams => {
          if (userTeams.length > 0) {
            // Switch to the first available team
            const firstTeam = userTeams[0];
            fetch(`${apiBase}teams/switch`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({ teamId: firstTeam.id }),
            }).then(() => {
              // Refresh the page or trigger a reload to update the profile
              window.location.reload();
            });
          } else {
            // No teams, go to onboarding
            navigate('/onboarding', { replace: true });
          }
        })
        .catch(() => {
          // On error, go to onboarding
          navigate('/onboarding', { replace: true });
        });
    }
  }, [isAuthenticated, profile?.team, navigate]);

  // Render a simple layout when signed out (no sidebar)
  if (!isAuthenticated) {
    return (
      <main className="min-h-svh">
        <Routes>
          <Route path="/" element={<HomeAnon />} />
          <Route path="/shared" element={<SharedPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="/invite/:invitecode" element={<InvitePage />} />
          {/* Catch-all for signed-out */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
    );
  }

  // Authenticated layout with shadcn sidebar provider and inset
  // Special-case onboarding: render without sidebar/header (fullscreen)
  if (isAuthenticated && location.pathname.startsWith('/onboarding')) {
    return (
      <main className="min-h-svh">
        <Routes>
          <Route path="/onboarding" element={<OnboardingPage />} />
          {/* fallback to onboarding for any nested path */}
          <Route path="*" element={<OnboardingPage />} />
        </Routes>
      </main>
    )
  }

  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
  <AppHeader />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/onboarding" element={<OnboardingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="/projects" element={<ProjectsIndexPage />} />
          <Route path="/my" element={<MyVideosPage />} />
          <Route path="/projects/:slug" element={<ProjectVideosPage />} />
          <Route path="/projects/:slug/:id" element={<VideoDetailPage />} />
          <Route path="/projects/:slug/members" element={<ProjectsIndexPage />} />
          <Route path="/invite/:invitecode" element={<InvitePage />} />
          {/* Insights routes -> Coming Soon */}
          <Route path="/activity" element={<ComingSoon />} />
          <Route path="/activity/*" element={<ComingSoon />} />
          <Route path="/summaries" element={<ComingSoon />} />
          <Route path="/summaries/*" element={<ComingSoon />} />
          <Route path="/goals" element={<ComingSoon />} />
          <Route path="/goals/*" element={<ComingSoon />} />
          <Route path="/qi" element={<ComingSoon />} />
          {/* User routes -> Coming Soon */}
          <Route path="/pricing" element={<ComingSoon />} />
          <Route path="/account" element={<ComingSoon />} />
          <Route path="/billing" element={<ComingSoon />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/settings/:tab" element={<SettingsPage />} />
          {/* Catch-all for signed-in */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </SidebarInset>
    </SidebarProvider>
  );
}

export default App;

// Simple pages using demo data from Home for now
function MyVideosPage() {
  // For demo, reuse Home's data shape with projectName shown instead of uploader
  const { profile } = useAuth()
  const me = (profile?.name as string) || 'You'
  const avatar = (typeof profile?.picture === 'string') ? profile?.picture : undefined
  const items: VideoItem[] = [
    { id: '1', title: 'Onboarding Walkthrough', duration: '03:21', createdAt: '2025-04-12', views: 1234, comments: 12, shares: 6, projectSlug: 'compass', projectName: 'Compass', uploadedBy: me, uploadedByAvatar: avatar },
    { id: '2', title: 'Release Demo v2', duration: '07:05', createdAt: '2025-04-20', views: 892, comments: 4, shares: 3, projectSlug: 'booking', projectName: 'Booking', uploadedBy: me, uploadedByAvatar: avatar },
    { id: '3', title: 'Stakeholder Update', duration: '12:42', createdAt: '2025-05-01', views: 2010, comments: 31, shares: 14, projectSlug: 'crypto', projectName: 'Crypto', uploadedBy: me, uploadedByAvatar: avatar },
  ]
  return <VideoGalleryPage title="My Videos" items={items} showProjectInsteadOfUploader allowUpload />
}

function ProjectVideosPage() {
  const { slug } = useParams()
  const projectName = (slug || '').charAt(0).toUpperCase() + (slug || '').slice(1)
  // Demo items per project
  const itemsByProject: Record<string, VideoItem[]> = {
    compass: [
      { id: 'c1', title: 'Compass Sprint Demo', duration: '06:40', uploadedBy: 'Alex Chen', createdAt: '2025-05-02', views: 1500, comments: 23, shares: 12, projectSlug: 'compass' },
      { id: 'c2', title: 'Compass Feature Tour', duration: '09:17', uploadedBy: 'Priya Singh', createdAt: '2025-05-06', views: 876, comments: 11, shares: 6, projectSlug: 'compass' },
    ],
    crypto: [
      { id: 'x1', title: 'Crypto Trading Bot Overview', duration: '05:33', uploadedBy: 'Ravi Kumar', createdAt: '2025-05-03', views: 1987, comments: 45, shares: 20, projectSlug: 'crypto' },
      { id: 'x2', title: 'Crypto Risk Controls', duration: '10:44', uploadedBy: 'Nina Petrova', createdAt: '2025-05-07', views: 742, comments: 8, shares: 5, projectSlug: 'crypto' },
    ],
    booking: [
      { id: 'b1', title: 'Booking Flow v3', duration: '04:22', uploadedBy: 'Aisha Bello', createdAt: '2025-05-04', views: 902, comments: 12, shares: 4, projectSlug: 'booking' },
      { id: 'b2', title: 'Booking Calendar UX', duration: '07:38', uploadedBy: 'Morgan Lee', createdAt: '2025-05-08', views: 1440, comments: 29, shares: 11, projectSlug: 'booking' },
    ],
  }
  const items = itemsByProject[slug || ''] || []
  const descriptions: Record<string, string> = {
    compass: 'Internal product direction and roadmap discussions.',
    crypto: 'Explorations of blockchain features, wallets, and integrations.',
    booking: 'End-to-end booking flow, payments, and partner onboarding.',
    'daily-updates': 'Short standups and daily progress snapshots across teams.',
  }
  return <VideoGalleryPage title={projectName} items={items} description={descriptions[slug || ''] || ''} currentProjectSlug={slug || ''} />
}