import { useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';

const InvitePage = () => {
  const { invitecode } = useParams<{ invitecode: string }>();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();

  useEffect(() => {
    if (!isAuthenticated) {
      // If not authenticated, redirect to login with redirect back to invite
      navigate(`/login?redirect=/invite/${invitecode}`);
      return;
    }

    // Call the join team API
    const joinTeam = async () => {
      try {
        const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}/api/v1/teams/join/${invitecode}`, {
          method: 'POST',
          credentials: 'include',
        });

        if (response.ok) {
          // Successfully joined, redirect to home
          navigate('/', { replace: true });
        } else {
          // Handle error, maybe show a message or redirect to not found
          console.error('Failed to join team');
          navigate('/not-found', { replace: true });
        }
      } catch (error) {
        console.error('Error joining team:', error);
        navigate('/not-found', { replace: true });
      }
    };

    joinTeam();
  }, [invitecode, navigate, isAuthenticated]);

  return (
    <div className="flex items-center justify-center min-h-screen">
      <div className="text-center">
        <h1 className="text-2xl font-bold mb-4">Joining Team...</h1>
        <p>Please wait while we add you to the team.</p>
      </div>
    </div>
  );
};

export default InvitePage;
