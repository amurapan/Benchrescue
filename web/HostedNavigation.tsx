import React from 'react';
import './navigation.css';

// These links only appear in the public sample. Opening another tab keeps the
// lab's in-memory schedule intact while the visitor looks at the walkthrough.
export function HostedNavigation() {
  return (
    <div className="project hosted-nav">
      <span className="environment">Demo lab</span>
      <a className="more-cases" href="/study" target="_blank" rel="noopener">
        330 scenarios
      </a>
      <a className="film-link" href="/video" target="_blank" rel="noopener">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <path d="M4 2.8v10.4a.7.7 0 0 0 1.1.6l8.2-5.2a.7.7 0 0 0 0-1.2L5.1 2.2a.7.7 0 0 0-1.1.6Z" />
        </svg>
        Watch demo
      </a>
    </div>
  );
}
