import { Routes, Route } from 'react-router-dom';
import LoginPage from './login/page'; // Adjust path to your Login component
import { AppSidebar } from '@/components/partials/sidebar/app-sidebar';
import HomeAnon from '@/components/pages/home-anon';
import Home from '@/components/pages/home';
import { useAuth } from '@/context/AuthContext';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import AppHeader from '@/components/partials/app-header';

function App() {
  const { isAuthenticated } = useAuth();

  // Render a simple layout when signed out (no sidebar)
  if (!isAuthenticated) {
    return (
      <main className="min-h-svh">
        <Routes>
          <Route path="/" element={<HomeAnon />} />
          <Route path="/login" element={<LoginPage />} />
        </Routes>
      </main>
    );
  }

  // Authenticated layout with shadcn sidebar provider and inset
  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
  <AppHeader />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<LoginPage />} />
        </Routes>
      </SidebarInset>
    </SidebarProvider>
  );
}

export default App;