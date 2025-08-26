import { Routes, Route } from 'react-router-dom';
import LoginPage from './login/page'; // Adjust path to your Login component
// import Home from './components/Home'; // Optional: for the root path

function App() {
  return (
    <Routes>
      <Route path="/" element={<p>Home Page</p>} />
      <Route path="/login" element={<LoginPage />} />
    </Routes>
  );
}

export default App;