import type { Components } from 'react-markdown'
import {
  renderMarkdownChildrenWithDiscordTimes,
} from '@/components/time/discord-time-text'

/**
 * Shared markdown components configuration for rendering video summaries.
 * Opens all links in new tabs with security attributes.
 */
export const summaryMarkdownComponents: Components = {
  a: (props) => (
    <a
      {...props}
      target="_blank"
      rel="noopener noreferrer"
      className="text-primary underline decoration-dotted underline-offset-4 transition hover:decoration-solid"
    />
  ),
}

/**
 * Markdown components for comments - minimal styling for inline rendering
 */
export const commentMarkdownComponents: Components = {
  a: (props) => (
    <a
      {...props}
      target="_blank"
      rel="noopener noreferrer"
      className="text-primary underline hover:underline"
    >
      {renderMarkdownChildrenWithDiscordTimes(props.children)}
    </a>
  ),
  // Inline code styling
  code: (props) => (
    <code
      {...props}
      className="rounded bg-muted/50 px-1.5 py-0.5 font-mono text-sm text-muted-foreground"
    />
  ),
  // Block-level elements in comments are minimal
  p: (props) => (
    <p {...props} className="mb-1">
      {renderMarkdownChildrenWithDiscordTimes(props.children)}
    </p>
  ),
  em: (props) => (
    <em {...props} className="italic">
      {renderMarkdownChildrenWithDiscordTimes(props.children)}
    </em>
  ),
  strong: (props) => (
    <strong {...props} className="font-semibold">
      {renderMarkdownChildrenWithDiscordTimes(props.children)}
    </strong>
  ),
}
