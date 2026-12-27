import React, { useMemo } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

interface MarkdownRendererProps {
  content: string;
  className?: string;
  emptyPlaceholder?: string;
}

marked.setOptions({
  breaks: true,
  gfm: true,
});

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({
  content,
  className = '',
  emptyPlaceholder = 'Nothing written yet.',
}) => {
  const sanitizedHtml = useMemo(() => {
    if (!content.trim()) return '';
    const rawHtml = marked.parse(content, { async: false }) as string;
    return DOMPurify.sanitize(rawHtml, {
      USE_PROFILES: { html: true },
    });
  }, [content]);

  if (!content.trim()) {
    return <p className={`text-sm text-text-muted italic ${className}`}>{emptyPlaceholder}</p>;
  }

  return (
    <div
      className={`nexus-prose ${className}`}
      dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
    />
  );
};
