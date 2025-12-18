import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { ProjectQuickJoinModal } from '@/components/partials/project-quick-join-modal';
import { apiUrl } from '@/lib/api';

const InvitePage = () => {
  const { invitecode } = useParams<{ invitecode: string }>();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const [status, setStatus] = useState<'loading' | 'success' | 'error' | 'already-member' | 'expired'>('loading');
  const [showProjectModal, setShowProjectModal] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string>('');

  useEffect(() => {
    if (!isAuthenticated) {
      // If not authenticated, redirect to login with redirect back to invite
      navigate(`/login?redirect=/invite/${invitecode}`);
      return;
    }

    // Call the join team API
    const joinTeam = async () => {
      try {
  const response = await fetch(apiUrl(`teams/join/${invitecode}`), {
          method: 'POST',
          credentials: 'include',
        });

        if (response.ok) {
          // Successfully joined: switch to this team then show project quick-join modal
          try {
            const team = await response.json()
            await fetch(apiUrl('teams/switch'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({ teamId: team.id }),
            })
          } catch {
        // Team join silently fails if already joined
      }
          setStatus('success');
          setShowProjectModal(true)
        } else if (response.status === 409) {
          // Already a member
          setStatus('already-member');
        } else if (response.status === 410) {
          // Invite expired
          setStatus('expired');
        } else {
          // Handle error
          let message = 'Failed to join team';
          try {
            const errorData = await response.json();
            message = errorData?.error?.message || message;
          } catch {
            // Ignore JSON parse errors
          }
          setErrorMessage(message);
          setStatus('error');
        }
      } catch (error) {
        console.error('Error joining team:', error);
        setErrorMessage('Network error occurred while joining the team');
        setStatus('error');
      }
    };

    joinTeam();
  }, [invitecode, navigate, isAuthenticated]);

  const handleBackToHome = () => {
    navigate('/', { replace: true });
  };

  if (status === 'loading') {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-4">Joining Team...</h1>
          <p>Please wait while we add you to the team.</p>
          <div className="mt-4">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900 mx-auto"></div>
          </div>
        </div>
      </div>
    );
  }

  if (status === 'success') {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-4 text-green-600">Successfully Joined!</h1>
          <p>You have been added to the team. Choose projects to join next.</p>
          <div className="mt-4">
            <Button onClick={() => setShowProjectModal(true)}>Continue</Button>
          </div>
          <ProjectQuickJoinModal
            open={showProjectModal}
            onNext={() => navigate('/', { replace: true })}
            onClose={() => setShowProjectModal(false)}
          />
        </div>
      </div>
    );
  }

  if (status === 'already-member') {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-4 text-blue-600">Already a Member</h1>
          <p>You are already a member of this team.</p>
          <div className="mt-4">
            <Button onClick={handleBackToHome}>Back to Home</Button>
          </div>
        </div>
      </div>
    );
  }

  if (status === 'expired') {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-4 text-red-600">Invite Expired</h1>
          <p>This invite code has expired and is no longer valid.</p>
          <div className="mt-4">
            <Button onClick={handleBackToHome}>Back to Home</Button>
          </div>
        </div>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-4 text-red-600">Failed to Join Team</h1>
          <p>{errorMessage}</p>
          <div className="mt-4">
            <Button onClick={handleBackToHome}>Back to Home</Button>
          </div>
        </div>
      </div>
    );
  }

  return null;
};

export default InvitePage;
