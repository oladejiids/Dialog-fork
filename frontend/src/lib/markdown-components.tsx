import type { Components } from 'react-markdown'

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
