import { useState, useEffect, useRef, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useTracks,
  ControlBar,
  LayoutContextProvider,
  useLocalParticipant,
  Chat,
} from '@livekit/components-react';
import { Track, LocalParticipant, Room, RemoteParticipant } from 'livekit-client';
import '@livekit/components-styles';
import { useLiveKit } from '@/hooks/use-livekit';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Loader2, Video, AlertCircle, Share2, Check, Circle } from 'lucide-react';
import { useCallControls } from '@/hooks/use-call-controls';
import { apiUrl } from '@/lib/api';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

export default function LiveCall() {
  const { callId: rawCallId } = useParams<{ callId: string }>();
  // Decode URL-encoded callId and fix any spaces (should be hyphens in UUIDs)
  const callId = rawCallId ? decodeURIComponent(rawCallId).replace(/\s+/g, '-') : undefined;
  const { profile, isAuthenticated, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  
  // ============================================================================
  // CRITICAL: ALL HOOKS MUST BE CALLED BEFORE ANY CONDITIONAL RETURNS
  // ============================================================================

  const [displayName, setDisplayName] = useState(profile?.name || '');
  const [hasJoined, setHasJoined] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [shareLinkCopied, setShareLinkCopied] = useState(false);
  const [call, setCall] = useState<{ createdBy: string } | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  // Chat state - controls sidebar visibility
  const [isChatOpen, setIsChatOpen] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [chatMessages, setChatMessages] = useState<Array<{
    id: string;
    participantId: string;
    participantName: string;
    text: string;
    timestamp: number;
    isLocal: boolean;
  }>>([]);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [chatInput, setChatInput] = useState('');
  const cameraErrorShown = useRef(false);
  const roomRef = useRef<Room | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const chatMessagesEndRef = useRef<HTMLDivElement>(null);
  
  const { 
    isRecording: recordingState, 
    egressId, 
    startRecording, 
    stopRecording, 
    isLoading: recordingLoading 
  } = useCallControls();
  
  const { token, serverUrl, isConnecting, error } = useLiveKit(
    hasJoined ? callId : undefined,
    displayName
  );
  
  // Redirect to login if not authenticated
  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      const returnTo = encodeURIComponent(`/live-call/${callId}`);
      navigate(`/login?returnTo=${returnTo}`, { replace: true });
    }
  }, [isAuthenticated, authLoading, callId, navigate]);
  
  // Fetch call info to check if user is organizer
  useEffect(() => {
    if (callId && hasJoined) {
      fetch(apiUrl(`calls/${callId}`), { credentials: 'include' })
        .then(res => res.json())
        .then(data => setCall(data))
        .catch(err => console.error('Failed to fetch call:', err));
    }
  }, [callId, hasJoined]);
  
  // Sync recording state
  useEffect(() => {
    setIsRecording(recordingState);
  }, [recordingState]);
  
  // Check if user is organizer (can control recording)
  const isOrganizer = call?.createdBy === profile?.id;

  // Show loading while checking auth
  if (authLoading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background">
        <Loader2 className="size-12 animate-spin text-primary" />
        <p className="mt-4 text-sm text-muted-foreground">Loading...</p>
      </div>
    );
  }

  // Don't render if not authenticated (will redirect)
  if (!isAuthenticated) {
    return null;
  }

  if (!hasJoined) {
    return (
      <div className="flex h-screen items-center justify-center bg-background p-4">
        <div className="w-full max-w-md space-y-4 rounded-lg border border-border bg-card p-6 shadow-lg">
          <div className="space-y-1 text-center">
            <Video className="mx-auto size-10 text-primary" />
            <h2 className="text-xl font-bold tracking-tight">Join Video Call</h2>
            <p className="text-xs text-muted-foreground">
              Enter your name to join the call
            </p>
          </div>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="displayName" className="text-sm font-medium">
                Your Name
              </label>
              <Input
                id="displayName"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Enter your name"
                className="w-full"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && displayName.trim()) {
                    setHasJoined(true);
                  }
                }}
              />
            </div>

            <div className="flex gap-2 pt-2">
              <Button
                onClick={() => setHasJoined(true)}
                disabled={!displayName.trim()}
                className="flex-1"
                size="lg"
              >
                <Video className="mr-2 size-4" />
                Join Call
              </Button>

              <Button
                variant="outline"
                onClick={() => navigate('/')}
                className="flex-1"
                size="lg"
              >
                Cancel
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (isConnecting) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background">
        <Loader2 className="size-12 animate-spin text-primary" />
        <p className="mt-4 text-lg font-medium">Joining call...</p>
        <p className="text-sm text-muted-foreground">Please wait a moment</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background">
        <div className="w-full max-w-md space-y-4 rounded-lg border border-destructive/50 bg-card p-8 text-center">
          <AlertCircle className="mx-auto size-12 text-destructive" />
          <h2 className="text-xl font-semibold">Failed to Join Call</h2>
          <p className="text-sm text-muted-foreground">{error}</p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => setHasJoined(false)}
              className="flex-1"
            >
              Try Again
            </Button>
            <Button onClick={() => navigate('/')} className="flex-1">
              Go Home
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!token || !serverUrl) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="size-12 animate-spin text-primary" />
      </div>
    );
  }

  const handleToggleRecording = async () => {
    if (!callId) return;
    
    try {
      if (isRecording && egressId) {
        await stopRecording(callId, egressId);
        // Toast will be shown by RecordingStatusHandler
      } else {
        await startRecording(callId);
        // Toast will be shown by RecordingStatusHandler
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to control recording';
      toast.error(errorMsg);
    }
  };

  const handleShare = async () => {
    if (!callId) return;

    setIsSharing(true);
    try {
      // Create share link
      const response = await fetch(apiUrl(`calls/${callId}/sharelinks`), {
        method: 'POST',
        credentials: 'include',
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const errorMessage = errorData.error || 'Failed to create share link';
        console.error('Share link creation failed:', errorMessage, response.status);
        throw new Error(errorMessage);
      }

      const shareLink = await response.json();
      const shareUrl = `${window.location.origin}/shared/call/${shareLink.id}`;
      
      // Copy to clipboard
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setShareLinkCopied(true);
        toast.success('Share link copied to clipboard!');
        setTimeout(() => setShareLinkCopied(false), 2000);
      } else {
        toast.error('Clipboard not available');
      }
    } catch (err) {
      console.error('Failed to share call:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to create share link';
      toast.error(errorMessage);
    } finally {
      setIsSharing(false);
    }
  };


  // Participant Video Component - Handles video track attachment
  function ParticipantVideo({ track }: { track: any }) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const participant = track.participant;
    const isLocal = participant instanceof LocalParticipant;
    // Handle both track formats: track.publication?.track or track.track
    const videoTrack = track.publication?.track || track.track;

    useEffect(() => {
      const element = videoRef.current;
      if (!element || !videoTrack) return;

      videoTrack.attach(element);

      return () => {
        videoTrack.detach(element);
      };
    }, [videoTrack]);

    return (
      <div className="relative bg-gray-900 rounded-lg overflow-hidden aspect-video">
        {videoTrack ? (
          <video
            ref={videoRef}
            className="w-full h-full object-cover"
            playsInline
            muted={isLocal}
          />
        ) : (
          <div className="flex items-center justify-center h-full w-full bg-gray-800">
            <div className="text-center text-gray-400">
              <Video className="mx-auto size-8 mb-2 opacity-50" />
              <p className="text-xs">{participant.name || participant.identity}</p>
            </div>
          </div>
        )}
        {/* Participant name overlay */}
        <div className="absolute bottom-0 left-0 right-0 bg-black/50 text-white text-xs p-2">
          {participant.name || participant.identity}
        </div>
      </div>
    );
  }

  // Wrapper to capture room instance
  function RecordingStatusHandlerWrapper() {
    const { localParticipant } = useLocalParticipant();
    
    useEffect(() => {
      if (localParticipant && 'room' in localParticipant) {
        roomRef.current = (localParticipant as any).room as Room;
      }
    }, [localParticipant]);
    
    return <RecordingStatusHandler />;
  }

  // Recording Status Handler - Listens for data messages and manages recording state
  function RecordingStatusHandler() {
    const { localParticipant } = useLocalParticipant();
    
    useEffect(() => {
      const room = roomRef.current;
      if (!room || !localParticipant) return;

      // Listen for data messages
      const handleDataReceived = (payload: Uint8Array) => {
        try {
          const decoder = new TextDecoder();
          const message = JSON.parse(decoder.decode(payload));
          
          if (message.type === 'recording' && message.status) {
            const wasRecording = isRecording;
            setIsRecording(message.status === 'started');
            
            // Show toast notification
            if (message.status === 'started' && !wasRecording) {
              toast.info('Recording started', {
                duration: 3000,
              });
            } else if (message.status === 'stopped' && wasRecording) {
              toast.info('Recording stopped', {
                duration: 3000,
              });
            }
          }
        } catch (err) {
          console.error('Failed to parse data message:', err);
        }
      };

      room.on('dataReceived', handleDataReceived);

      // Poll recording status as fallback (every 10 seconds)
      const pollInterval = setInterval(async () => {
        if (!callId) return;
        
        try {
          const response = await fetch(apiUrl(`calls/${callId}/recordings`), {
            credentials: 'include',
          });
          
          if (response.ok) {
            const recordings = await response.json();
            const activeRecording = recordings.find((r: any) => 
              r.status === 'processing' || r.status === 'active'
            );
            
            const shouldBeRecording = !!activeRecording;
            if (shouldBeRecording !== isRecording) {
              setIsRecording(shouldBeRecording);
            }
          }
        } catch (err) {
          console.error('Failed to poll recording status:', err);
        }
      }, 10000);

      return () => {
        room.off('dataReceived', handleDataReceived);
        clearInterval(pollInterval);
      };
    }, [localParticipant, callId, isRecording]);

    // Send data message when organizer starts/stops recording
    useEffect(() => {
      const room = roomRef.current;
      if (!room || !localParticipant || !isOrganizer) return;
      
      const sendRecordingMessage = async (status: 'started' | 'stopped') => {
        try {
          const encoder = new TextEncoder();
          const message = JSON.stringify({
            type: 'recording',
            status,
            timestamp: Date.now(),
          });
          
          await localParticipant.publishData(
            encoder.encode(message),
            { reliable: true }
          );
        } catch (err) {
          console.error('Failed to send recording status:', err);
        }
      };

      // Only send if state changed from useCallControls
      if (recordingState && !isRecording) {
        sendRecordingMessage('started');
      } else if (!recordingState && isRecording) {
        sendRecordingMessage('stopped');
      }
    }, [localParticipant, isOrganizer, recordingState, isRecording]);

    return null;
  }

  // Custom Chat Component - Better UI/UX than LiveKit's default
  // NOT CURRENTLY USED: Using LiveKit's built-in chat instead
  // Can be re-enabled if we want custom chat UI in the future
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  // function _CustomChat() {
  //   const { localParticipant } = useLocalParticipant();
  //   const chatInputRef = useRef<HTMLInputElement>(null);

  //   // Auto-scroll to bottom when new messages arrive
  //   useEffect(() => {
  //     chatMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  //   }, [chatMessages]);

  //   // Listen for chat messages via data channel
  //   useEffect(() => {
  //     const room = roomRef.current;
  //     if (!room || !localParticipant) return;

  //     const handleDataReceived = (payload: Uint8Array, participant?: RemoteParticipant | LocalParticipant) => {
  //       try {
  //         const decoder = new TextDecoder();
  //         const message = JSON.parse(decoder.decode(payload));
          
  //         if (message.type === 'chat' && message.text) {
  //           // Skip if this is our own message (we already added it optimistically)
  //           if (participant?.identity === localParticipant.identity) {
  //             return;
  //           }
            
  //           const participantName = participant?.name || participant?.identity || 'Unknown';
  //           const participantId = participant?.identity || 'unknown';
            
  //           setChatMessages(prev => {
  //             // Check if message already exists (prevent duplicates)
  //             const exists = prev.some(m => 
  //               m.participantId === participantId && 
  //               m.text === message.text && 
  //               Math.abs(m.timestamp - message.timestamp) < 1000
  //             );
  //             if (exists) return prev;
              
  //             return [...prev, {
  //               id: `${message.timestamp}-${participantId}-${Math.random()}`,
  //               participantId,
  //               participantName,
  //               text: message.text,
  //               timestamp: message.timestamp || Date.now(),
  //               isLocal: false,
  //             }];
  //           });
  //         }
  //       } catch (err) {
  //         console.error('Failed to parse chat message:', err);
  //       }
  //     };

  //     room.on('dataReceived', handleDataReceived);

  //     return () => {
  //       room.off('dataReceived', handleDataReceived);
  //     };
  //   }, [localParticipant]);

  //   const handleSendMessage = async () => {
  //     if (!chatInput.trim() || !localParticipant) return;

  //     const room = roomRef.current;
  //     if (!room) return;

  //     const messageText = chatInput.trim();
  //     const timestamp = Date.now();
  //     const participantName = localParticipant.name || localParticipant.identity || 'You';
  //     const participantId = localParticipant.identity;

  //     // Add message optimistically (show immediately)
  //     const optimisticMessage = {
  //       id: `${timestamp}-${participantId}-optimistic`,
  //       participantId,
  //       participantName,
  //       text: messageText,
  //       timestamp,
  //       isLocal: true,
  //     };

  //     setChatMessages(prev => [...prev, optimisticMessage]);
  //     setChatInput('');
  //     chatInputRef.current?.focus();

  //     // Scroll to bottom
  //     setTimeout(() => {
  //       chatMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  //     }, 100);

  //     try {
  //       const encoder = new TextEncoder();
  //       const message = JSON.stringify({
  //         type: 'chat',
  //         text: messageText,
  //         timestamp,
  //       });

  //       await localParticipant.publishData(
  //         encoder.encode(message),
  //         { reliable: true }
  //       );
  //     } catch (err) {
  //       console.error('Failed to send message:', err);
  //       toast.error('Failed to send message');
  //       // Remove optimistic message on error
  //       setChatMessages(prev => prev.filter(m => m.id !== optimisticMessage.id));
  //     }
  //   };

  //   const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
  //     if (e.key === 'Enter' && !e.shiftKey) {
  //       e.preventDefault();
  //       handleSendMessage();
  //     }
  //   };

  //   const getParticipantInitials = (name: string) => {
  //     return name
  //       .split(' ')
  //       .map(n => n[0])
  //       .join('')
  //       .toUpperCase()
  //       .slice(0, 2) || '?';
  //   };

  //   const formatTime = (timestamp: number) => {
  //     const date = new Date(timestamp);
  //     const now = new Date();
  //     const diffMs = now.getTime() - date.getTime();
  //     const diffMins = Math.floor(diffMs / 60000);
      
  //     if (diffMins < 1) return 'just now';
  //     if (diffMins < 60) return `${diffMins}m ago`;
  //     return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  //   };

  //   return (
  //     <div className="flex flex-col h-full bg-background">
  //       {/* Messages Area */}
  //       <div className="flex-1 overflow-y-auto p-4 space-y-4 min-h-0">
  //         {chatMessages.length === 0 ? (
  //           <div className="flex items-center justify-center h-full text-center text-muted-foreground">
  //             <div>
  //               <MessageSquare className="mx-auto size-12 mb-4 opacity-50" />
  //               <p className="text-sm font-medium">No messages yet</p>
  //               <p className="text-xs mt-1 opacity-70">Start the conversation!</p>
  //             </div>
  //           </div>
  //         ) : (
  //           chatMessages.map((message) => {
  //             const isLocal = message.isLocal;
  //             return (
  //               <div
  //                 key={message.id}
  //                 className={`flex gap-3 ${isLocal ? 'flex-row-reverse' : 'flex-row'}`}
  //               >
  //                 <Avatar className="size-8 shrink-0">
  //                   <AvatarFallback className={`text-xs ${isLocal ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'}`}>
  //                     {getParticipantInitials(message.participantName)}
  //                   </AvatarFallback>
  //                 </Avatar>
  //                 <div className={`flex flex-col gap-1 max-w-[75%] ${isLocal ? 'items-end' : 'items-start'}`}>
  //                   <div className={`flex items-center gap-2 ${isLocal ? 'flex-row-reverse' : 'flex-row'}`}>
  //                     <span className="text-xs font-medium text-muted-foreground">
  //                       {isLocal ? 'You' : message.participantName}
  //                     </span>
  //                     <span className="text-xs text-muted-foreground/60">
  //                       {formatTime(message.timestamp)}
  //                     </span>
  //                   </div>
  //                   <div
  //                     className={`rounded-lg px-3 py-2 text-sm break-words ${
  //                       isLocal
  //                         ? 'bg-primary text-primary-foreground rounded-br-sm'
  //                         : 'bg-muted text-foreground rounded-bl-sm'
  //                     }`}
  //                   >
  //                     {message.text}
  //                   </div>
  //                 </div>
  //               </div>
  //             );
  //           })
  //         )}
  //         <div ref={chatMessagesEndRef} />
  //       </div>

  //       {/* Input Area */}
  //       <div className="border-t border-border p-4 bg-background shrink-0">
  //         <div className="flex gap-2">
  //           <Input
  //             ref={chatInputRef}
  //             value={chatInput}
  //             onChange={(e) => setChatInput(e.target.value)}
  //             onKeyDown={handleKeyPress}
  //             placeholder="Type a message..."
  //             className="flex-1"
  //           />
  //           <Button
  //             onClick={handleSendMessage}
  //             disabled={!chatInput.trim()}
  //             size="icon"
  //             className="shrink-0"
  //           >
  //             <Send className="size-4" />
  //           </Button>
  //         </div>
  //       </div>
  //     </div>
  //   );
  // }

  // Chat Toggle Handler - Syncs chat state with ControlBar chat button using useChatToggle
  function ChatToggleHandler({ 
    setIsChatOpen 
  }: { 
    setIsChatOpen: (value: boolean | ((prev: boolean) => boolean)) => void;
  }) {
    // Sync sidebar state with LiveKit's chat toggle state by observing the chat button
    useEffect(() => {
      const checkChatState = () => {
        const chatButton = document.querySelector('[data-lk-control="chat"]');
        if (chatButton) {
          const isPressed = chatButton.getAttribute('aria-pressed') === 'true';
          setIsChatOpen(isPressed);
        }
      };
      
      // Initial check
      checkChatState();
      
      // Listen for changes to the chat button state
      const observer = new MutationObserver(checkChatState);
      
      const chatButton = document.querySelector('[data-lk-control="chat"]');
      if (chatButton) {
        observer.observe(chatButton, {
          attributes: true,
          attributeFilter: ['aria-pressed', 'class'],
        });
      }
      
      // Also listen for click events as a fallback
      const handleClick = () => {
        setTimeout(checkChatState, 50);
      };
      
      if (chatButton) {
        chatButton.addEventListener('click', handleClick);
      }
      
      return () => {
        observer.disconnect();
        if (chatButton) {
          chatButton.removeEventListener('click', handleClick);
        }
      };
    }, [setIsChatOpen]);
    
    return null;
  }

  // Simple Video Conference Component - Shows all participants
  function SimpleVideoConference() {
    const { localParticipant } = useLocalParticipant();
    const remoteTracks = useTracks(
      [{ source: Track.Source.Camera, withPlaceholder: true }],
      { onlySubscribed: false }
    );

    // Try to enable camera when component mounts
    useEffect(() => {
      if (localParticipant && !cameraErrorShown.current) {
        const enableMedia = async () => {
          try {
            if (!localParticipant.isCameraEnabled) {
              await localParticipant.setCameraEnabled(true);
            }
            if (!localParticipant.isMicrophoneEnabled) {
              await localParticipant.setMicrophoneEnabled(true);
            }
          } catch (error: any) {
            console.warn('Camera/microphone not available:', error?.message);
            cameraErrorShown.current = true;
          }
        };
        enableMedia();
      }
    }, [localParticipant]);

    // Get local participant's camera track
    const localCameraTrack = localParticipant?.getTrackPublication(Track.Source.Camera);
    
    // Combine local and remote tracks, ensuring local participant is included
    const tracks = useMemo(() => {
      const allTracks: any[] = [...remoteTracks];
      
      // Check if local participant is already in tracks
      const hasLocalParticipant = allTracks.some(
        (track) => track.participant instanceof LocalParticipant
      );
      
      // Add local participant track if not already present and available
      if (!hasLocalParticipant && localParticipant && localCameraTrack) {
        allTracks.unshift({
          participant: localParticipant,
          publication: localCameraTrack,
          source: Track.Source.Camera,
        });
      }
      
      return allTracks;
    }, [localParticipant, localCameraTrack, remoteTracks]);

    // Calculate grid columns based on number of participants
    const getGridCols = () => {
      if (tracks.length === 0) return 1;
      if (tracks.length === 1) return 1;
      if (tracks.length === 2) return 2;
      if (tracks.length <= 4) return 2;
      if (tracks.length <= 9) return 3;
      if (tracks.length <= 16) return 4;
      return 5;
    };

    const gridCols = getGridCols();

    // If no tracks available, show empty state
    if (tracks.length === 0) {
      return (
        <div className="flex h-full w-full items-center justify-center">
          <div className="text-center text-muted-foreground">
            <Video className="mx-auto size-12 mb-4 opacity-50" />
            <p>Waiting for participants...</p>
          </div>
        </div>
      );
    }

    return (
      <LayoutContextProvider>
        <div className="h-full w-full relative bg-black flex">
          {/* Video Grid Container - Adjusts width when chat is open */}
          <div 
            className={cn(
              "relative transition-all duration-300 ease-in-out",
              "h-full overflow-hidden",
              isChatOpen ? "w-[calc(100%-400px)]" : "w-full"
            )}
          >
            {/* Simple Grid Layout - Show all participants */}
            <div 
              className="h-full w-full p-2 overflow-auto"
              style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                gap: '0.5rem',
              }}
            >
              {tracks.map((track) => {
                return (
                  <ParticipantVideo
                    key={track.participant.identity}
                    track={track}
                  />
                );
              })}
            </div>

            {/* Control Bar - Always visible at bottom */}
            <div className="absolute bottom-0 left-0 right-0 z-40">
              <ControlBar
                controls={{
                  microphone: true,
                  camera: true,
                  chat: true,
                  screenShare: true,
                  leave: true,
                  settings: true,
                }}
                variation="minimal"
              />
            </div>
          </div>

          {/* Chat Sidebar - Desktop: Right side, slide-in animation */}
          <div
            className={cn(
              "hidden md:flex flex-col",
              "absolute right-0 top-0 h-full w-[400px]",
              "bg-background border-l border-border",
              "transform transition-transform duration-300 ease-in-out",
              "z-50 shadow-2xl",
              isChatOpen 
                ? "translate-x-0" 
                : "translate-x-full"
            )}
          >
            {/* Sidebar Header */}
            <div className="flex items-center p-4 border-b border-border shrink-0">
              <h2 className="text-lg font-semibold">Chat</h2>
            </div>
            
            {/* Chat Component - Properly styled container */}
            <div className="flex-1 overflow-hidden min-h-0 flex flex-col relative">
              <style>{`
                /* Fix LiveKit Chat component in sidebar */
                .lk-chat {
                  display: flex !important;
                  flex-direction: column !important;
                  height: 100% !important;
                  width: 100% !important;
                  max-width: 100% !important;
                  background: transparent !important;
                }
                
                /* Fix chat input field - ensure proper padding and visibility */
                .lk-chat input[type="text"],
                .lk-chat textarea,
                .lk-chat input {
                  padding-left: 1rem !important;
                  padding-right: 1rem !important;
                  width: 100% !important;
                  max-width: 100% !important;
                  box-sizing: border-box !important;
                  position: relative !important;
                  left: 0 !important;
                  right: auto !important;
                }
                
                /* Fix chat input container */
                .lk-chat form,
                .lk-chat .lk-form,
                .lk-chat [class*="input"],
                .lk-chat [class*="form"],
                .lk-chat [class*="entry"] {
                  width: 100% !important;
                  max-width: 100% !important;
                  padding: 0.75rem 1rem !important;
                  box-sizing: border-box !important;
                  position: relative !important;
                  left: 0 !important;
                  right: 0 !important;
                  margin: 0 !important;
                }
                
                /* Fix chat messages container */
                .lk-chat [class*="messages"],
                .lk-chat [class*="message-list"],
                .lk-chat ul,
                .lk-chat [class*="list"] {
                  padding: 1rem !important;
                  width: 100% !important;
                  max-width: 100% !important;
                  box-sizing: border-box !important;
                  overflow-x: hidden !important;
                }
                
                /* Ensure all chat elements respect container bounds */
                .lk-chat * {
                  max-width: 100% !important;
                  box-sizing: border-box !important;
                }
                
                /* Hide "Messages" label */
                .lk-chat > [class*="header"]:not([class*="message"]):not([class*="bubble"]):not([class*="content"]),
                .lk-chat > [class*="title"]:not([class*="message"]):not([class*="bubble"]):not([class*="content"]),
                .lk-chat > h2:not([class*="message"]),
                .lk-chat > h3:not([class*="message"]),
                .lk-chat [class*="lk-chat-header"],
                .lk-chat [class*="chat-header"],
                .lk-chat [class*="Messages"]:not([class*="message"]):not([class*="bubble"]):not([class*="content"]):not([class*="item"]) {
                  display: none !important;
                }
                
                /* Reduce spacing between username and message */
                .lk-chat [class*="message"] [class*="name"],
                .lk-chat [class*="message"] [class*="sender"],
                .lk-chat [class*="message"] [class*="author"],
                .lk-chat li [class*="name"],
                .lk-chat li [class*="sender"],
                .lk-chat li [class*="author"] {
                  margin-bottom: 0.25rem !important;
                }
                
                .lk-chat [class*="message"] [class*="bubble"],
                .lk-chat [class*="message"] [class*="content"],
                .lk-chat li [class*="bubble"],
                .lk-chat li [class*="content"] {
                  margin-top: 0 !important;
                }
              `}</style>
              <div className="absolute inset-0 flex flex-col">
                <Chat />
              </div>
            </div>
          </div>
        </div>
      </LayoutContextProvider>
    );
  }

  return (
    <div className="relative h-screen w-screen bg-black">
      <LiveKitRoom
        video={true}
        audio={true}
        token={token}
        serverUrl={serverUrl}
        connect={true}
        data-lk-theme="default"
        className="h-full w-full"
        options={{
          // Optimize for performance
          adaptiveStream: true,
          dynacast: true,
          publishDefaults: {
            videoCodec: 'vp9',
            red: true,
            dtx: true,
          },
          // Explicitly enable camera and microphone
        }}
        onDisconnected={() => {
          roomRef.current = null;
          console.log('Disconnected from call');
          navigate('/');
        }}
        onError={(error) => {
          console.error('LiveKit room error:', error);
          const errorMessage = error?.message || '';
          if ((errorMessage.includes('camera') || errorMessage.includes('permission') || errorMessage.includes('NotAllowedError')) && !cameraErrorShown.current) {
            cameraErrorShown.current = true;
            toast.error('Camera permission denied. Please allow camera access in your browser settings and refresh the page.', {
              duration: 5000,
            });
          }
        }}
      >
        <RecordingStatusHandlerWrapper />
        <SimpleVideoConference />
        <RoomAudioRenderer />
        
        {/* Recording Indicator - More prominent, visible to all participants */}
        {isRecording && (
          <div className="absolute top-6 left-1/2 -translate-x-1/2 z-50">
            <div className="flex items-center gap-3 rounded-full bg-red-600 px-6 py-3 text-white text-base font-semibold shadow-2xl border-2 border-red-400 animate-pulse">
              <Circle className="size-4 fill-white animate-pulse" />
              <span>Recording</span>
            </div>
          </div>
        )}
        
        {/* Action Buttons Container - Top Right, always visible */}
        <div className="absolute top-4 right-4 z-50 flex gap-2">
          {/* Share Button */}
          <Button
            onClick={handleShare}
            variant="secondary"
            size="icon"
            className="size-10 rounded-full shadow-lg bg-background/80 backdrop-blur-sm"
            disabled={isSharing}
            title={shareLinkCopied ? 'Link copied!' : 'Share call link'}
          >
            {isSharing ? (
              <Loader2 className="size-4 animate-spin" />
            ) : shareLinkCopied ? (
              <Check className="size-4 text-green-500" />
            ) : (
              <Share2 className="size-4" />
            )}
          </Button>
          
          {/* Recording Button - Only visible to organizer */}
          {isOrganizer && (
            <Button
              onClick={handleToggleRecording}
              variant={isRecording ? "destructive" : "secondary"}
              size="icon"
              className="size-10 rounded-full shadow-lg bg-background/80 backdrop-blur-sm"
              disabled={recordingLoading}
              title={isRecording ? 'Stop recording' : 'Start recording'}
            >
              {recordingLoading ? (
                <Loader2 className="size-4 animate-spin" />
              ) : isRecording ? (
                <Circle className="size-4 fill-red-500 text-red-500" />
              ) : (
                <Circle className="size-4" />
              )}
            </Button>
          )}
        </div>

        {/* Chat Panel - Mobile: Full-screen sheet overlay */}
        <Sheet open={isChatOpen} onOpenChange={setIsChatOpen}>
          <SheetContent side="right" className="w-full sm:w-96 p-0 flex flex-col bg-background md:hidden">
            <SheetHeader className="px-4 py-3 border-b border-border shrink-0">
              <SheetTitle className="text-lg">
                Chat
              </SheetTitle>
            </SheetHeader>
            <div className="flex-1 overflow-hidden min-h-0 flex flex-col relative">
              <style>{`
                /* Fix LiveKit Chat component in mobile sheet */
                .lk-chat {
                  display: flex !important;
                  flex-direction: column !important;
                  height: 100% !important;
                  width: 100% !important;
                  max-width: 100% !important;
                  background: transparent !important;
                }
                
                /* Fix chat input field - ensure proper padding and visibility */
                .lk-chat input[type="text"],
                .lk-chat textarea,
                .lk-chat input {
                  padding-left: 1rem !important;
                  padding-right: 1rem !important;
                  width: 100% !important;
                  max-width: 100% !important;
                  box-sizing: border-box !important;
                  position: relative !important;
                  left: 0 !important;
                  right: auto !important;
                }
                
                /* Fix chat input container */
                .lk-chat form,
                .lk-chat .lk-form,
                .lk-chat [class*="input"],
                .lk-chat [class*="form"],
                .lk-chat [class*="entry"] {
                  width: 100% !important;
                  max-width: 100% !important;
                  padding: 0.75rem 1rem !important;
                  box-sizing: border-box !important;
                  position: relative !important;
                  left: 0 !important;
                  right: 0 !important;
                  margin: 0 !important;
                  display: flex !important;
                  gap: 0.5rem !important;
                  align-items: center !important;
                }
                
                /* Input field styling */
                .lk-chat form input[type="text"],
                .lk-chat form textarea,
                .lk-chat form input,
                .lk-chat .lk-form input[type="text"],
                .lk-chat [class*="form"] input[type="text"],
                .lk-chat [class*="entry"] input[type="text"] {
                  flex: 1 1 auto !important;
                  width: auto !important;
                  max-width: 100% !important;
                  padding-left: 1rem !important;
                  padding-right: 1rem !important;
                  padding-top: 0.75rem !important;
                  padding-bottom: 0.75rem !important;
                  box-sizing: border-box !important;
                  position: relative !important;
                  left: 0 !important;
                  right: auto !important;
                }
                
                /* Send button - square icon button */
                .lk-chat form button[type="submit"],
                .lk-chat form button[class*="send"],
                .lk-chat [class*="form"] button[type="submit"],
                .lk-chat [class*="form"] button[class*="send"],
                .lk-chat [class*="send-button"],
                .lk-chat [aria-label*="send" i],
                .lk-chat [class*="entry"] button {
                  flex: 0 0 auto !important;
                  width: 2.5rem !important;
                  height: 2.5rem !important;
                  min-width: 2.5rem !important;
                  min-height: 2.5rem !important;
                  max-width: 2.5rem !important;
                  max-height: 2.5rem !important;
                  aspect-ratio: 1 !important;
                  font-size: 0 !important;
                  padding: 0 !important;
                  display: flex !important;
                  align-items: center !important;
                  justify-content: center !important;
                  position: relative !important;
                }
                
                /* Send icon using ::after pseudo-element */
                .lk-chat form button[type="submit"]::after,
                .lk-chat form button[class*="send"]::after,
                .lk-chat [class*="form"] button[type="submit"]::after,
                .lk-chat [class*="form"] button[class*="send"]::after,
                .lk-chat [class*="send-button"]::after,
                .lk-chat [aria-label*="send" i]::after,
                .lk-chat [class*="entry"] button::after {
                  content: "" !important;
                  display: block !important;
                  width: 1rem !important;
                  height: 1rem !important;
                  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m22 2-7 20-4-9-9-4Z'/%3E%3Cpath d='M22 2 11 13'/%3E%3C/svg%3E") !important;
                  background-size: contain !important;
                  background-repeat: no-repeat !important;
                  background-position: center !important;
                  position: absolute !important;
                }
                
                /* Hide text content in send button */
                .lk-chat form button[type="submit"] > *,
                .lk-chat form button[class*="send"] > *,
                .lk-chat [class*="form"] button[type="submit"] > *,
                .lk-chat [class*="form"] button[class*="send"] > *,
                .lk-chat [class*="send-button"] > *,
                .lk-chat [aria-label*="send" i] > *,
                .lk-chat [class*="entry"] button > * {
                  display: none !important;
                }
                
                /* Fix chat messages container */
                .lk-chat [class*="messages"],
                .lk-chat [class*="message-list"],
                .lk-chat ul,
                .lk-chat [class*="list"] {
                  padding: 1rem !important;
                  width: 100% !important;
                  max-width: 100% !important;
                  box-sizing: border-box !important;
                  overflow-x: hidden !important;
                }
                
                /* Ensure all chat elements respect container bounds */
                .lk-chat * {
                  max-width: 100% !important;
                  box-sizing: border-box !important;
                }
                
                /* Hide "Messages" label */
                .lk-chat > [class*="header"]:not([class*="message"]):not([class*="bubble"]):not([class*="content"]),
                .lk-chat > [class*="title"]:not([class*="message"]):not([class*="bubble"]):not([class*="content"]),
                .lk-chat > h2:not([class*="message"]),
                .lk-chat > h3:not([class*="message"]),
                .lk-chat [class*="lk-chat-header"],
                .lk-chat [class*="chat-header"],
                .lk-chat [class*="Messages"]:not([class*="message"]):not([class*="bubble"]):not([class*="content"]):not([class*="item"]) {
                  display: none !important;
                }
                
                /* Reduce spacing between username and message */
                .lk-chat [class*="message"] [class*="name"],
                .lk-chat [class*="message"] [class*="sender"],
                .lk-chat [class*="message"] [class*="author"],
                .lk-chat li [class*="name"],
                .lk-chat li [class*="sender"],
                .lk-chat li [class*="author"] {
                  margin-bottom: 0.25rem !important;
                }
                
                .lk-chat [class*="message"] [class*="bubble"],
                .lk-chat [class*="message"] [class*="content"],
                .lk-chat li [class*="bubble"],
                .lk-chat li [class*="content"] {
                  margin-top: 0 !important;
                }
              `}</style>
              <div className="absolute inset-0 flex flex-col">
                <Chat />
              </div>
            </div>
          </SheetContent>
        </Sheet>
        
        {/* Chat Toggle Handler - Syncs with LiveKit's chat state */}
        <ChatToggleHandler setIsChatOpen={setIsChatOpen} />
      </LiveKitRoom>
    </div>
  );
}

