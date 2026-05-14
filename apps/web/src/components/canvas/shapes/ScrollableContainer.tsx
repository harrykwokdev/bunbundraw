import { useEffect, useRef, useState, useCallback } from 'react';

if (typeof document !== 'undefined' && !document.getElementById('scrollbar-hide-style')) {
  const s = document.createElement('style');
  s.id = 'scrollbar-hide-style';
  s.textContent = '.node-scroll::-webkit-scrollbar{display:none}';
  document.head.appendChild(s);
}

interface ScrollableContainerProps {
  children: React.ReactNode;
  contentStyle?: React.CSSProperties;
}

const TRACK_PAD = 3;

export function ScrollableContainer({ children, contentStyle }: ScrollableContainerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [thumbHeight, setThumbHeight] = useState(0);
  const [thumbTop, setThumbTop] = useState(0);
  const [isHovering, setIsHovering] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [showScrollbar, setShowScrollbar] = useState(false);
  const dragRef = useRef({ startY: 0, startScrollTop: 0 });

  const updateThumb = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const { scrollHeight, clientHeight, scrollTop } = el;
    if (scrollHeight <= clientHeight + 1) {
      setShowScrollbar(false);
      return;
    }
    setShowScrollbar(true);
    const trackH = clientHeight - TRACK_PAD * 2;
    const ratio = clientHeight / scrollHeight;
    const h = Math.max(Math.min(14, trackH), trackH * ratio);
    const maxTop = Math.max(0, trackH - h);
    const t = maxTop > 0 ? (scrollTop / (scrollHeight - clientHeight)) * maxTop : 0;
    setThumbHeight(h);
    setThumbTop(Math.max(0, Math.min(t, maxTop)));
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    updateThumb();
    el.addEventListener('scroll', updateThumb, { passive: true });
    const ro = new ResizeObserver(updateThumb);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', updateThumb);
      ro.disconnect();
    };
  }, [updateThumb, children]);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = containerRef.current;
    if (!el) return;
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const clickY = e.clientY - rect.top;
    if (e.target === e.currentTarget) {
      const { scrollHeight, clientHeight } = el;
      el.scrollTop = (clickY / rect.height) * scrollHeight - clientHeight / 2;
    }
    setIsDragging(true);
    dragRef.current = { startY: e.clientY, startScrollTop: el.scrollTop };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }, []);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;
    const el = containerRef.current;
    if (!el) return;
    const delta = e.clientY - dragRef.current.startY;
    const { scrollHeight, clientHeight } = el;
    const trackH = clientHeight - TRACK_PAD * 2;
    const ratio = clientHeight / scrollHeight;
    const thumbH = Math.max(Math.min(14, trackH), trackH * ratio);
    const maxTravel = Math.max(0, trackH - thumbH);
    if (maxTravel <= 0) return;
    const scrollDelta = (delta / maxTravel) * (scrollHeight - clientHeight);
    el.scrollTop = dragRef.current.startScrollTop + scrollDelta;
  }, [isDragging]);

  const onPointerUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  return (
    <div style={{ position: 'relative', flex: 1, minHeight: 0, overflow: 'hidden' }}>
      <div
        ref={containerRef}
        style={{
          ...contentStyle,
          position: 'absolute',
          top: 0,
          left: 0,
          right: 10,
          bottom: 0,
          overflowY: 'scroll',
          overflowX: 'hidden',
          scrollbarWidth: 'none',
        }}
      >
        {children}
      </div>
      {showScrollbar && (
        <div
          onMouseEnter={() => setIsHovering(true)}
          onMouseLeave={() => { setIsHovering(false); setIsDragging(false); }}
          style={{
            position: 'absolute',
            right: 0,
            top: TRACK_PAD,
            bottom: TRACK_PAD,
            width: 10,
            zIndex: 10,
            pointerEvents: 'all',
            display: 'flex',
            justifyContent: 'center',
          }}
        >
          <div
            ref={trackRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            style={{
              width: 6,
              height: '100%',
              borderRadius: 9999,
              backgroundColor: isHovering || isDragging ? 'rgba(148,163,184,0.12)' : 'transparent',
              transition: isDragging ? 'none' : 'background-color 0.15s',
              position: 'relative',
              cursor: 'pointer',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: thumbTop,
                left: 0,
                width: 6,
                height: thumbHeight,
                borderRadius: 9999,
                backgroundColor: isDragging ? 'rgba(148,163,184,0.55)' : isHovering ? 'rgba(148,163,184,0.4)' : 'rgba(148,163,184,0.25)',
                transition: isDragging ? 'none' : 'background-color 0.15s',
                cursor: 'grab',
                pointerEvents: 'all',
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
