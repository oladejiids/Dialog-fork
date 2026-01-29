import { toast } from 'sonner';

export interface ChatBannerOptions {
  senderName: string;
  messageText: string;
  avatarUrl?: string;
  onOpenChat: () => void;
}

/**
 * Shows a chat message banner notification in the top-right corner
 * when a new message arrives during a meeting (chat closed).
 * 
 * Features:
 * - Avatar display with initials fallback
 * - Dark theme styling
 * - Auto-dismiss after 4.5 seconds
 * - Click to open chat
 */
export function showChatMessageBanner({
  senderName,
  messageText,
  avatarUrl,
  onOpenChat,
}: ChatBannerOptions) {
  const MAX_LENGTH = 50;
  const truncatedMessage = messageText.length > MAX_LENGTH 
    ? messageText.substring(0, MAX_LENGTH) + '...' 
    : messageText;

  const initials = senderName
    .split(' ')
    .map(n => n[0])
    .join('')
    .toUpperCase()
    .substring(0, 2);

  toast(
    <div 
      className="flex items-start gap-3 cursor-pointer w-full p-1"
      onClick={(e) => {
        e.stopPropagation();
        onOpenChat();
        toast.dismiss();
      }}
    >
      <div className="flex-shrink-0">
        {avatarUrl ? (
          <img 
            src={avatarUrl} 
            alt={senderName}
            className="size-10 rounded-full object-cover"
          />
        ) : (
          <div className="size-10 rounded-full bg-orange-500 flex items-center justify-center text-white font-semibold text-sm">
            {initials}
          </div>
        )}
      </div>
      
      <div className="flex-1 min-w-0 pt-0.5">
        <p className="font-semibold text-sm text-white truncate">{senderName}</p>
        <p className="text-sm text-gray-300 truncate leading-snug mt-0.5">{truncatedMessage}</p>
      </div>
    </div>,
    {
      duration: 4500,
      position: 'top-right',
      dismissible: true,
      className: 'bg-gray-900/95 border-none shadow-xl',
    }
  );
}
