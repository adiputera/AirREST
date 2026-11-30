'use client';

import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import {
  parseMarkdown,
  type MarkdownBlockNode,
  type MarkdownInlineNode,
  type MarkdownTableAlignment,
} from '../lib/markdownRenderer';

interface SafeMarkdownProps {
  content: string;
  className?: string;
}

const CodeBlockView: React.FC<{ language: string; value: string }> = ({ language, value }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        void navigator.clipboard.writeText(value);
      } else {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-lg border border-line bg-surface">
      <div className="flex items-center justify-between border-b border-line bg-card/70 px-3 py-1 text-[10.5px] text-tx-muted">
        <span className="font-mono uppercase tracking-wider">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition cursor-pointer"
          title="Copy code"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-500" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-xs leading-relaxed font-mono text-tx-primary select-text">
        <code>{value}</code>
      </pre>
    </div>
  );
};

function renderInlines(nodes: MarkdownInlineNode[], keyPrefix: string): React.ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-i-${index}`;
    switch (node.type) {
      case 'text':
        return <React.Fragment key={key}>{node.value}</React.Fragment>;
      case 'code':
        return (
          <code
            key={key}
            className="rounded border border-line/70 bg-element px-1.5 py-0.5 font-mono text-[0.85em] text-sky-600 dark:text-sky-300"
          >
            {node.value}
          </code>
        );
      case 'strong':
        return (
          <strong key={key} className="font-semibold text-tx-primary">
            {renderInlines(node.children, key)}
          </strong>
        );
      case 'emphasis':
        return (
          <em key={key} className="italic">
            {renderInlines(node.children, key)}
          </em>
        );
      case 'strike':
        return (
          <del key={key} className="line-through text-tx-muted">
            {renderInlines(node.children, key)}
          </del>
        );
      case 'link':
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="inline-flex items-center gap-0.5 font-medium text-sky-600 dark:text-sky-400 underline decoration-sky-500/40 underline-offset-2 hover:text-sky-500 dark:hover:text-sky-300 transition"
          >
            <span>{renderInlines(node.children, key)}</span>
            <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
          </a>
        );
    }
  });
}

function getAlignmentClass(alignment: MarkdownTableAlignment): string {
  if (alignment === 'center') return 'text-center';
  if (alignment === 'right') return 'text-right';
  return 'text-left';
}

function renderBlocks(blocks: MarkdownBlockNode[], keyPrefix: string): React.ReactNode[] {
  return blocks.map((block, index) => {
    const key = `${keyPrefix}-b-${index}`;
    switch (block.type) {
      case 'heading': {
        const children = renderInlines(block.children, key);
        switch (block.level) {
          case 1:
            return (
              <h1 key={key} className="mt-4 mb-2 border-b border-line pb-1.5 text-lg font-bold text-tx-primary first:mt-0">
                {children}
              </h1>
            );
          case 2:
            return (
              <h2 key={key} className="mt-4 mb-1.5 text-base font-bold text-tx-primary first:mt-0">
                {children}
              </h2>
            );
          case 3:
            return (
              <h3 key={key} className="mt-3 mb-1 text-sm font-semibold text-tx-primary first:mt-0">
                {children}
              </h3>
            );
          case 4:
            return (
              <h4 key={key} className="mt-2.5 mb-1 text-xs font-semibold uppercase tracking-wide text-tx-primary first:mt-0">
                {children}
              </h4>
            );
          case 5:
            return (
              <h5 key={key} className="mt-2 mb-1 text-xs font-semibold text-tx-secondary first:mt-0">
                {children}
              </h5>
            );
          case 6:
            return (
              <h6 key={key} className="mt-2 mb-1 text-xs font-medium text-tx-muted first:mt-0">
                {children}
              </h6>
            );
        }
        break;
      }
      case 'paragraph':
        return (
          <p key={key} className="my-2 text-[13px] leading-6 text-tx-secondary first:mt-0 last:mb-0">
            {renderInlines(block.children, key)}
          </p>
        );
      case 'code':
        return <CodeBlockView key={key} language={block.language} value={block.value} />;
      case 'blockquote':
        return (
          <blockquote
            key={key}
            className="my-2.5 border-l-3 border-sky-500/60 bg-sky-500/5 pl-3.5 pr-2 py-1.5 text-tx-secondary rounded-r-md"
          >
            {renderBlocks(block.children, key)}
          </blockquote>
        );
      case 'hr':
        return <hr key={key} className="my-4 border-line" />;
      case 'list': {
        const isTaskList = block.items.some((item) => item.checked !== undefined);
        const ListTag = block.ordered ? 'ol' : 'ul';
        return (
          <ListTag
            key={key}
            start={block.ordered && block.start !== 1 ? block.start : undefined}
            className={`my-2 space-y-1 text-[13px] leading-6 text-tx-secondary ${
              isTaskList
                ? 'list-none pl-1'
                : block.ordered
                ? 'list-decimal pl-5'
                : 'list-disc pl-5'
            }`}
          >
            {block.items.map((item, itemIdx) => {
              const itemKey = `${key}-li-${itemIdx}`;
              return (
                <li key={itemKey} className={item.checked !== undefined ? 'flex items-start gap-2' : ''}>
                  {item.checked !== undefined && (
                    <span
                      aria-label={item.checked ? 'Completed task' : 'Open task'}
                      className={`mt-1 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${
                        item.checked
                          ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-500'
                          : 'border-line bg-surface'
                      }`}
                    >
                      {item.checked && <Check className="h-2.5 w-2.5" />}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div>{renderInlines(item.children, itemKey)}</div>
                    {item.subBlocks && item.subBlocks.length > 0 && (
                      <div className="mt-1">{renderBlocks(item.subBlocks, `${itemKey}-sub`)}</div>
                    )}
                  </div>
                </li>
              );
            })}
          </ListTag>
        );
      }
      case 'table':
        return (
          <div key={key} className="my-3 overflow-x-auto rounded-lg border border-line">
            <table className="w-full border-collapse text-xs">
              <thead className="bg-card/80 text-tx-primary">
                <tr>
                  {block.headers.map((cell, cellIdx) => (
                    <th
                      key={`${key}-th-${cellIdx}`}
                      className={`border-b border-line px-3 py-2 font-semibold ${getAlignmentClass(
                        block.alignments[cellIdx] ?? null,
                      )}`}
                    >
                      {renderInlines(cell, `${key}-th-${cellIdx}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60 bg-surface/50 text-tx-secondary">
                {block.rows.map((row, rowIdx) => (
                  <tr key={`${key}-tr-${rowIdx}`} className="hover:bg-hover/40">
                    {row.map((cell, cellIdx) => (
                      <td
                        key={`${key}-td-${rowIdx}-${cellIdx}`}
                        className={`px-3 py-1.5 ${getAlignmentClass(block.alignments[cellIdx] ?? null)}`}
                      >
                        {renderInlines(cell, `${key}-td-${rowIdx}-${cellIdx}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  });
}

/**
 * Pure React AST Markdown renderer. Never uses dangerouslySetInnerHTML or raw HTML parsing.
 */
export const SafeMarkdown: React.FC<SafeMarkdownProps> = ({ content, className = '' }) => {
  const blocks = useMemo(() => parseMarkdown(content), [content]);

  return (
    <div className={`select-text break-words ${className}`}>
      {renderBlocks(blocks, 'md')}
    </div>
  );
};
