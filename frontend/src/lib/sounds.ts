
export const SOUNDS = {
  join: '/assets/sounds/542044__rob_marion__gasp_ui_confirm.wav',
  leave: '/assets/sounds/542040__rob_marion__gasp_ui_reject.wav',
  alert: '/assets/sounds/542014__rob_marion__gasp_ui_alert_1.wav',
  message: '/assets/sounds/542011__rob_marion__gasp_ui_notification_6.wav',
  pop: '/assets/sounds/541993__rob_marion__gasp_ui_pop_1.wav',
  share: '/assets/sounds/542004__rob_marion__gasp_marimba_correct_1.wav',
} as const;

export type SoundName = keyof typeof SOUNDS;

/**
 * Plays a pre-defined sound effect with optimized volume and error handling.
 */
export const playSound = (name: SoundName, volume = 0.4) => {
  try {
    const audio = new Audio(SOUNDS[name]);
    audio.volume = volume;
    
    // Use play().catch() to handle browser auto-play restrictions gracefully
    audio.play().catch(err => {
      // Background play is often blocked until user interacts with page
      console.debug(`[Sounds] Playback blocked for ${name}:`, err.message);
    });
  } catch (err) {
    console.warn(`[Sounds] Failed to initialize audio for ${name}:`, err);
  }
};
