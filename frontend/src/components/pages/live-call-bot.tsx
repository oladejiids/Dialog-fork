import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { useCall } from '@/context/CallContext';
import { RoomEvent } from 'livekit-client';
import { Loader2 } from 'lucide-react';
import { BotLayout } from '@/components/livekit/bot-layout';
import { CustomVideoConference } from '@/components/livekit/custom-video-conference';
import { apiUrl } from '@/lib/api';

export default function LiveCallBot() {
  const { meetingCode: rawMeetingCode } = useParams<{ meetingCode: string }>();
  const meetingCode = rawMeetingCode ? decodeURIComponent(rawMeetingCode).replace(/\s+/g, '-') : undefined;
  const recordingBotBypassEnabled = import.meta.env.VITE_DISABLE_LIVE_CALL_AUTH === 'true';

  const {
    room,
    participants,
    hasJoined,
    isConnecting,
    isRecording,
    error: callError,
    joinCall,
  } = useCall();

  const [hasChatMessages, setHasChatMessages] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const collapseTimerRef = useRef<NodeJS.Timeout | null>(null);
  const joinRequestedRef = useRef(false);
  
  // Default to always-open chat for recording bot sessions.
  // Auto-collapse is enabled only when explicitly set to "false".
  const chatAlwaysOpen = import.meta.env.VITE_BOT_CHAT_ALWAYS_OPEN?.trim().toLowerCase() !== 'false';

  useEffect(() => {
    joinRequestedRef.current = false;
  }, [meetingCode]);

  useEffect(() => {
    if (recordingBotBypassEnabled && !hasJoined && meetingCode && !joinRequestedRef.current) {
      joinRequestedRef.current = true;
      joinCall(meetingCode, 'Recording Bot');
    }
  }, [recordingBotBypassEnabled, hasJoined, meetingCode, joinCall]);

  useEffect(() => {
    if (!room || !isRecording) return;

    const handleDataReceived = (payload: Uint8Array) => {
      try {
        const decoder = new TextDecoder();
        const message = JSON.parse(decoder.decode(payload));
        
        if (message.type === 'call_ended' || message.type === 'recording' && message.status === 'stopped') {
          console.log('[Bot] Meeting ending or recording stopped, ensuring clean state');
        }
      } catch (err) {
        console.error('Failed to parse meeting end message:', err);
      }
    };

    room.on(RoomEvent.DataReceived, handleDataReceived);
    return () => {
      room.off(RoomEvent.DataReceived, handleDataReceived);
    };
  }, [room, isRecording]);

  useEffect(() => {
    if (!isRecording || !meetingCode || hasChatMessages) return;

    const fetchHistory = async () => {
      try {
        const res = await fetch(apiUrl(`calls/${meetingCode}/chat`), { 
          credentials: 'include' 
        });
        if (res.ok) {
          const messages = await res.json();
          if (messages.length > 0) {
            setHasChatMessages(true);
            setIsChatOpen(true);
            
            if (!chatAlwaysOpen && isRecording) {
              if (collapseTimerRef.current) {
                clearTimeout(collapseTimerRef.current);
              }
              
              collapseTimerRef.current = setTimeout(() => {
                setIsChatOpen(false);
              }, 60000);
            }
          }
        }
      } catch (err) {
        console.error("Failed to fetch chat history for bot:", err);
      }
    };

    if (hasJoined) {
      fetchHistory();
    }
  }, [isRecording, meetingCode, hasChatMessages, hasJoined, chatAlwaysOpen]);

  const handleChatMessage = useCallback(() => {
    setIsChatOpen(true);
    setHasChatMessages(true);
    
    if (!chatAlwaysOpen && isRecording) {
      if (collapseTimerRef.current) {
        clearTimeout(collapseTimerRef.current);
      }
      
      collapseTimerRef.current = setTimeout(() => {
        setIsChatOpen(false);
      }, 60000);
    }
  }, [chatAlwaysOpen, isRecording]);

  useEffect(() => {
    if (!room || !isRecording) return;

    const handleDataReceived = (payload: Uint8Array) => {
      try {
        const decoder = new TextDecoder();
        const strData = decoder.decode(payload);
        const json = JSON.parse(strData);

        if (json.type === 'chat') {
          handleChatMessage();
        }
      } catch (error) {
        console.error('Failed to parse chat message:', error);
      }
    };

    room.on(RoomEvent.DataReceived, handleDataReceived);
    return () => {
      room.off(RoomEvent.DataReceived, handleDataReceived);
    };
  }, [room, isRecording, handleChatMessage]);

  useEffect(() => {
    return () => {
      if (collapseTimerRef.current) {
        clearTimeout(collapseTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isRecording && isChatOpen) {
      setIsChatOpen(false);
      if (collapseTimerRef.current) {
        clearTimeout(collapseTimerRef.current);
        collapseTimerRef.current = null;
      }
    }
  }, [isRecording, isChatOpen]);

  useEffect(() => {
    if (isRecording && hasChatMessages) {
      const chatElement = document.querySelector('[data-bot-chat]');
      if (chatElement) {
        (chatElement as HTMLElement).style.display = 'block';
        (chatElement as HTMLElement).style.visibility = 'visible';
      }
    }
  }, [isRecording, hasChatMessages]);

  if (isConnecting) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-background">
        <Loader2 className="size-12 animate-spin text-primary" />
        <p className="mt-4 text-sm text-muted-foreground">Connecting to call...</p>
      </div>
    );
  }

  if (callError) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-background p-4">
        <div className="text-center space-y-4">
          <h2 className="text-xl font-bold text-destructive">Connection Error</h2>
          <p className="text-muted-foreground max-w-md mx-auto break-words">{callError}</p>
        </div>
      </div>
    );
  }

  if (!hasJoined) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-background">
        <Loader2 className="size-12 animate-spin text-primary" />
        <p className="mt-4 text-sm text-muted-foreground">Joining call as recording bot...</p>
      </div>
    );
  }

  return (
      <BotLayout 
      room={room} 
      meetingCode={meetingCode} 
      isRecording={isRecording}
      isChatOpen={isChatOpen || chatAlwaysOpen}
      onChatMessage={handleChatMessage}
    >
      <div className="w-full h-full flex flex-col bg-black">
        <div className="flex-1 w-full min-h-0 relative">
          <CustomVideoConference participants={participants} room={room} />
        </div>
      </div>
    </BotLayout>
  );
}

