'use client';

import React, { useCallback, useEffect, useRef } from 'react';
import type { CitationItem } from '../lib/api';

let cachedDisplayTransitionSupport: boolean | undefined;

/**
 * Probes whether discrete display transitions actually hold `display: block`
 * (guards against Firefox parsing allow-discrete without transitioning display).
 */
function canTransitionDisplay(): boolean {
  if (cachedDisplayTransitionSupport !== undefined) return cachedDisplayTransitionSupport;
  if (
    typeof window === 'undefined' ||
    !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  const initialDisplay = getComputedStyle(probe).display;
  probe.style.display = 'none';
  cachedDisplayTransitionSupport =
    initialDisplay === 'block' && getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedDisplayTransitionSupport;
}

function supportsTopLayerExit(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.CSS?.supports?.('overlay', 'auto')) &&
    canTransitionDisplay()
  );
}

interface CitationDialogProps {
  citation: CitationItem | null;
  onClose: () => void;
}

export function CitationDialog({ citation, onClose }: CitationDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const closeWithAnimation = useCallback(async () => {
    const dialog = dialogRef.current;
    if (!dialog || !dialog.open) return;

    if (!supportsTopLayerExit()) {
      dialog.setAttribute('data-closing', '');
      const animations = dialog.getAnimations({ subtree: true });
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((resolve) => setTimeout(resolve, 400)),
        ]);
      }
      if (!dialog.hasAttribute('data-closing')) return;
      dialog.removeAttribute('data-closing');
    }

    dialog.close();
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (citation && !dialog.open) {
      dialog.removeAttribute('data-closing');
      dialog.showModal();
    } else if (!citation && dialog.open) {
      dialog.close();
    }
  }, [citation]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleCancel = (event: Event) => {
      event.preventDefault();
      void closeWithAnimation();
    };

    const handleClose = () => {
      dialog.returnValue = '';
      dialog.removeAttribute('data-closing');
      onClose();
    };

    dialog.addEventListener('cancel', handleCancel);
    dialog.addEventListener('close', handleClose);

    // Light-dismiss fallback for browsers without native closedby="any"
    let cleanupOutside: (() => void) | undefined;
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) {
          void closeWithAnimation();
        }
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupOutside = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('cancel', handleCancel);
      dialog.removeEventListener('close', handleClose);
      cleanupOutside?.();
    };
  }, [closeWithAnimation, onClose]);

  const dialogAttrs: Record<string, unknown> = { closedby: 'any' };

  return (
    <dialog
      ref={dialogRef}
      className="citation-dialog"
      aria-labelledby="citation-dialog-title"
      {...dialogAttrs}
    >
      <div className="dialog-head">
        <div>
          <h1 id="citation-dialog-title" className="dialog-title">
            Nguồn trích dẫn tài liệu
          </h1>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-label="Đóng cửa sổ trích dẫn"
          onClick={() => void closeWithAnimation()}
        >
          ✕
        </button>
      </div>

      {citation && (
        <div className="dialog-body">
          <div className="dialog-meta">
            <span className="badge badge-primary">
              <span aria-hidden="true">📄</span>
              {citation.fileName}
            </span>
            <span className="badge badge-neutral">Trang {citation.pageNumber ?? 1}</span>
            <span className="badge badge-neutral">Chunk #{citation.chunkIndex}</span>
            {typeof citation.score === 'number' && (
              <span className="badge badge-ready">Điểm RRF {citation.score.toFixed(3)}</span>
            )}
          </div>
          <blockquote className="citation-quote">{citation.excerpt}</blockquote>
        </div>
      )}

      <div className="dialog-foot">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          autoFocus
          onClick={() => void closeWithAnimation()}
        >
          Đóng
        </button>
      </div>
    </dialog>
  );
}
