import { Routes, Route } from 'react-router-dom';
import LoginPage from './login/page'; // Adjust path to your Login component
import { AppSidebar } from '@/components/ui/app-sidebar';
// import Home from './components/Home'; // Optional: for the root path

function App() {
  
  return (
    <div className="min-h-svh grid grid-cols-[16rem_1fr]">
      <AppSidebar />
      <main className="min-h-svh">
        <Routes>
          <Route path="/" element={<p className="p-4">Home Page</p>} />
          <Route path="/login" element={<LoginPage />} />
        </Routes>
      </main>
    </div>
  );
}

export default App;