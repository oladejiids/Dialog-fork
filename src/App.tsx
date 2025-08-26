import { Routes, Route, Link } from 'react-router-dom';
import LoginPage from './login/page'; // Adjust path to your Login component
import UserPartial from '@/components/partials/user';
// import Home from './components/Home'; // Optional: for the root path

function App() {
  
  return (
    <div className="min-h-svh flex flex-col">
      <header className="border-b bg-background">
        <div className="mx-auto max-w-6xl px-4 py-3 flex items-center justify-between">
          <Link to="/" className="font-semibold">Ascents Dialog</Link>
          <UserPartial />
        </div>
      </header>
      <main className="flex-1">
        <Routes>
          <Route path="/" element={<p className="p-4">Home Page</p>} />
          <Route path="/login" element={<LoginPage />} />
        </Routes>
      </main>
    </div>
  );
}

export default App;