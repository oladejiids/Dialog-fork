import { Room } from 'livekit-client';

export interface CustomChatProps {
    room: Room | null;
    onClose?: () => void;
}

export interface ChatMessage {
    id: string;
    participantId: string;
    participantName: string;
    text: string;
    timestamp: number;
    isLocal: boolean;
}
