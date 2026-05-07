export type DiscordLinkStatus = {
  linked: boolean;
  link?: {
    status?: string;
    discordUserId?: string;
    discordUsername?: string;
  };
};

export type DiscordTimeConverterSettings = {
  enabled: boolean;
  defaultTimezone: string;
  maxMatches: number;
  discordServerId?: string;
};

export type DiscordTimeConverterMe = {
  linked: boolean;
  discordUserId?: string;
  defaultTimezone: string;
  manualTimezone?: string;
  inferredTimezone?: string;
  effectiveTimezone: string;
  effectiveSource: string;
};
