export type DiscordLinkStatus = {
  linked: boolean;
  link?: {
    status?: string;
    discordUserId?: string;
    discordUsername?: string;
  };
};
