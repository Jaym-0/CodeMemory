'use client';

import { useEffect, useMemo, useRef, useState, useCallback } from 'react';

const NODE_WIDTH = 160;
const NODE_HEIGHT = 34;
const LAYER_GAP_X = 220;
const NODE_GAP_Y = 50;
const MIN_SCALE = 0.15;
const MAX_SCALE = 3;
const WHEEL_ZOOM_STEP = 1.1;
const BUTTON_ZOOM_STEP = 1.3;
const PAN_STEP = 60;
const MINI_MAX_W = 168;
const MINI_MAX_H = 120;

/* ---------- layout ---------- */

/**
 * Topological layering via Kahn's algorithm. Falls back to dumping any
 * remaining nodes (part of a cycle, which static import graphs occasionally
 * have) into one extra layer rather than looping forever.
 */
function computeLayers(nodes, edges) {
  const inDegree = new Map(nodes.map((n) => [n.path, 0]));
  const outgoing = new Map(nodes.map((n) => [n.path, []]));

  for (const e of edges) {
    if (!outgoing.has(e.from) || !inDegree.has(e.to)) continue;
    outgoing.get(e.from).push(e.to);
    inDegree.set(e.to, (inDegree.get(e.to) || 0) + 1);
  }

  const layer = new Map();
  let frontier = nodes.filter((n) => inDegree.get(n.path) === 0).map((n) => n.path);
  let depth = 0;
  const visited = new Set();

  while (frontier.length > 0) {
    const next = [];
    for (const path of frontier) {
      if (visited.has(path)) continue;
      visited.add(path);
      layer.set(path, depth);
      for (const target of outgoing.get(path) || []) {
        if (!visited.has(target)) next.push(target);
      }
    }
    frontier = [...new Set(next)];
    depth += 1;
  }

  for (const n of nodes) {
    if (!layer.has(n.path)) layer.set(n.path, depth);
  }

  return layer;
}

function layoutGraph(nodes, edges) {
  const layerOf = computeLayers(nodes, edges);
  const byLayer = new Map();

  for (const n of nodes) {
    const l = layerOf.get(n.path);
    if (!byLayer.has(l)) byLayer.set(l, []);
    byLayer.get(l).push(n.path);
  }

  const positions = new Map();
  for (const [l, paths] of byLayer) {
    paths.forEach((path, i) => {
      positions.set(path, { x: l * LAYER_GAP_X + 20, y: i * NODE_GAP_Y + 20 });
    });
  }

  const width = (Math.max(...byLayer.keys(), 0) + 1) * LAYER_GAP_X + NODE_WIDTH + 40;
  const height = Math.max(...[...byLayer.values()].map((p) => p.length)) * NODE_GAP_Y + 60;

  return { positions, width, height };
}

/* ---------- cycle detection (Tarjan SCC) ---------- */

function findCycles(nodes, edges) {
  const adj = new Map(nodes.map((n) => [n.path, []]));
  for (const e of edges) {
    if (adj.has(e.from)) adj.get(e.from).push(e.to);
  }

  let index = 0;
  const indices = new Map();
  const lowlink = new Map();
  const onStack = new Map();
  const stack = [];
  const sccOf = new Map();
  let sccId = 0;

  // iterative Tarjan to avoid stack-depth issues on large graphs
  for (const n of nodes) {
    if (indices.has(n.path)) continue;
    const work = [{ v: n.path, iter: 0 }];
    while (work.length) {
      const frame = work[work.length - 1];
      const { v } = frame;
      if (frame.iter === 0) {
        indices.set(v, index);
        lowlink.set(v, index);
        index++;
        stack.push(v);
        onStack.set(v, true);
      }
      const neighbors = adj.get(v) || [];
      if (frame.iter < neighbors.length) {
        const w = neighbors[frame.iter];
        frame.iter++;
        if (!indices.has(w)) {
          work.push({ v: w, iter: 0 });
        } else if (onStack.get(w)) {
          lowlink.set(v, Math.min(lowlink.get(v), indices.get(w)));
        }
      } else {
        work.pop();
        if (work.length) {
          const parent = work[work.length - 1];
          lowlink.set(parent.v, Math.min(lowlink.get(parent.v), lowlink.get(v)));
        }
        if (lowlink.get(v) === indices.get(v)) {
          let w;
          do {
            w = stack.pop();
            onStack.set(w, false);
            sccOf.set(w, sccId);
          } while (w !== v);
          sccId++;
        }
      }
    }
  }

  const sccSize = new Map();
  for (const id of sccOf.values()) sccSize.set(id, (sccSize.get(id) || 0) + 1);

  const cycleNodes = new Set();
  for (const [path, id] of sccOf) if (sccSize.get(id) > 1) cycleNodes.add(path);
  for (const e of edges) if (e.from === e.to) cycleNodes.add(e.from);

  const cycleEdges = new Set();
  for (const e of edges) {
    const key = `${e.from}=>${e.to}`;
    if (e.from === e.to) {
      cycleEdges.add(key);
      continue;
    }
    const a = sccOf.get(e.from);
    const b = sccOf.get(e.to);
    if (a !== undefined && a === b && sccSize.get(a) > 1) cycleEdges.add(key);
  }

  return { cycleNodes, cycleEdges };
}

/* ---------- folder color coding ---------- */

function basename(filePath) {
  return filePath.split('/').pop();
}

function folderGroup(filePath) {
  const parts = filePath.split('/').filter(Boolean);
  if (parts.length <= 1) return 'root';
  return parts.slice(0, Math.min(2, parts.length - 1)).join('/');
}

function colorForGroup(group) {
  let hash = 0;
  for (let i = 0; i < group.length; i++) hash = group.charCodeAt(i) + ((hash << 5) - hash);
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 62%, 58%)`;
}

/* ---------- misc helpers ---------- */

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function dist(t1, t2) {
  return Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
}

function midpoint(t1, t2) {
  return { x: (t1.clientX + t2.clientX) / 2, y: (t1.clientY + t2.clientY) / 2 };
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Recursively copies computed fill/stroke/font styles from the live (rendered,
 *  Tailwind-styled) SVG tree onto a detached clone, so exported files carry
 *  real colors instead of unresolved utility class names. */
function inlineComputedStyles(source, target) {
  const props = ['fill', 'stroke', 'stroke-width', 'opacity', 'font-size', 'font-family', 'color'];
  const cs = window.getComputedStyle(source);
  for (const p of props) {
    const v = cs.getPropertyValue(p);
    if (v) target.style.setProperty(p, v);
  }
  for (let i = 0; i < source.children.length; i++) {
    if (target.children[i]) inlineComputedStyles(source.children[i], target.children[i]);
  }
}

export default function DependencyGraph({ graph }) {
  const [selected, setSelected] = useState(null);
  const [transform, setTransform] = useState({ scale: 1, x: 0, y: 0 });
  const [isAnimating, setIsAnimating] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [query, setQuery] = useState('');
  const [showLegend, setShowLegend] = useState(true);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [containerSize, setContainerSize] = useState({ w: 0, h: 0 });

  const containerRef = useRef(null);
  const svgRef = useRef(null);
  const searchInputRef = useRef(null);
  const miniRef = useRef(null);
  const lastPointRef = useRef({ x: 0, y: 0 });
  const draggedRef = useRef(false);
  const pinchRef = useRef(null);
  const animTimeoutRef = useRef(null);
  const transformRef = useRef(transform);

  useEffect(() => {
    transformRef.current = transform;
  }, [transform]);

  const { positions, width, height } = useMemo(() => layoutGraph(graph.nodes, graph.edges), [graph]);
  const { cycleNodes, cycleEdges } = useMemo(() => findCycles(graph.nodes, graph.edges), [graph]);

  const groups = useMemo(() => {
    const m = new Map();
    for (const n of graph.nodes) {
      const g = folderGroup(n.path);
      if (!m.has(g)) m.set(g, colorForGroup(g));
    }
    return m;
  }, [graph.nodes]);

  const connected = useMemo(() => {
    if (!selected) return null;
    const dependsOn = graph.edges.filter((e) => e.from === selected).map((e) => e.to);
    const dependedOnBy = graph.edges.filter((e) => e.to === selected).map((e) => e.from);
    return { dependsOn, dependedOnBy, all: new Set([selected, ...dependsOn, ...dependedOnBy]) };
  }, [selected, graph.edges]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return graph.nodes.filter((n) => n.path.toLowerCase().includes(q)).slice(0, 8);
  }, [query, graph.nodes]);

  const matchSet = useMemo(() => new Set(matches.map((m) => m.path)), [matches]);

  const runAnimated = useCallback((updater) => {
    if (prefersReducedMotion()) {
      updater();
      return;
    }
    setIsAnimating(true);
    updater();
    clearTimeout(animTimeoutRef.current);
    animTimeoutRef.current = setTimeout(() => setIsAnimating(false), 300);
  }, []);

  const fitToScreen = useCallback(
    (animated = true) => {
      const el = containerRef.current;
      if (!el) return;
      const cw = el.clientWidth;
      const ch = el.clientHeight;
      const scale = clamp(Math.min(cw / width, ch / height, 1), MIN_SCALE, MAX_SCALE);
      const x = (cw - width * scale) / 2;
      const y = (ch - height * scale) / 2;
      const apply = () => setTransform({ scale, x, y });
      animated ? runAnimated(apply) : apply();
    },
    [width, height, runAnimated]
  );

  useEffect(() => {
    fitToScreen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height]);

  // Re-fit when entering/leaving fullscreen, after layout settles.
  useEffect(() => {
    const t = setTimeout(() => fitToScreen(true), 50);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFullscreen]);

  useEffect(() => {
    document.body.style.overflow = isFullscreen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [isFullscreen]);

  // Track container size for the minimap viewport rectangle.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      setContainerSize({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const zoomAtPoint = useCallback((factor, clientX, clientY) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    setTransform((t) => {
      const newScale = clamp(t.scale * factor, MIN_SCALE, MAX_SCALE);
      const ratio = newScale / t.scale;
      return { scale: newScale, x: px - (px - t.x) * ratio, y: py - (py - t.y) * ratio };
    });
  }, []);

  const stepZoom = useCallback(
    (factor) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      runAnimated(() => zoomAtPoint(factor, rect.left + rect.width / 2, rect.top + rect.height / 2));
    },
    [zoomAtPoint, runAnimated]
  );

  const centerOnNode = useCallback(
    (path, targetScale) => {
      const el = containerRef.current;
      const pos = positions.get(path);
      if (!el || !pos) return;
      const cw = el.clientWidth;
      const ch = el.clientHeight;
      setTransform((t) => {
        const scale = clamp(targetScale ?? Math.max(t.scale, 1), MIN_SCALE, MAX_SCALE);
        const nx = pos.x + NODE_WIDTH / 2;
        const ny = pos.y + NODE_HEIGHT / 2;
        return { scale, x: cw / 2 - nx * scale, y: ch / 2 - ny * scale };
      });
    },
    [positions]
  );

  const panBy = useCallback((dx, dy) => {
    runAnimated(() => setTransform((t) => ({ ...t, x: t.x + dx, y: t.y + dy })));
  }, [runAnimated]);

  /* ---- wheel + touch (native listeners, need passive:false) ---- */
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? WHEEL_ZOOM_STEP : 1 / WHEEL_ZOOM_STEP;
      zoomAtPoint(factor, e.clientX, e.clientY);
    };

    const onTouchStart = (e) => {
      if (e.touches.length === 2) {
        const [t1, t2] = e.touches;
        const live = transformRef.current;
        pinchRef.current = {
          startDist: dist(t1, t2),
          startScale: live.scale,
          startX: live.x,
          startY: live.y,
          mid: midpoint(t1, t2),
        };
      } else if (e.touches.length === 1) {
        draggedRef.current = false;
        lastPointRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }
    };

    const onTouchMove = (e) => {
      if (e.touches.length === 2 && pinchRef.current) {
        e.preventDefault();
        const [t1, t2] = e.touches;
        const rect = el.getBoundingClientRect();
        const { startDist, startScale, mid, startX, startY } = pinchRef.current;
        const newScale = clamp(startScale * (dist(t1, t2) / startDist), MIN_SCALE, MAX_SCALE);
        const px = mid.x - rect.left;
        const py = mid.y - rect.top;
        const ratio = newScale / startScale;
        setTransform({ scale: newScale, x: px - (px - startX) * ratio, y: py - (py - startY) * ratio });
      } else if (e.touches.length === 1 && pinchRef.current === null) {
        e.preventDefault();
        const t = e.touches[0];
        const dx = t.clientX - lastPointRef.current.x;
        const dy = t.clientY - lastPointRef.current.y;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) draggedRef.current = true;
        setTransform((prev) => ({ ...prev, x: prev.x + dx, y: prev.y + dy }));
        lastPointRef.current = { x: t.clientX, y: t.clientY };
      }
    };

    const onTouchEnd = (e) => {
      if (e.touches.length < 2) pinchRef.current = null;
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomAtPoint]);

  /* ---- mouse drag-to-pan ---- */
  const handleMouseDown = (e) => {
    if (e.button !== 0) return;
    setIsPanning(true);
    draggedRef.current = false;
    lastPointRef.current = { x: e.clientX, y: e.clientY };
  };

  useEffect(() => {
    if (!isPanning) return;
    const onMove = (e) => {
      const dx = e.clientX - lastPointRef.current.x;
      const dy = e.clientY - lastPointRef.current.y;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) draggedRef.current = true;
      setTransform((prev) => ({ ...prev, x: prev.x + dx, y: prev.y + dy }));
      lastPointRef.current = { x: e.clientX, y: e.clientY };
    };
    const onUp = () => setIsPanning(false);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isPanning]);

  const handleNodeClick = (path) => {
    if (draggedRef.current) return;
    setSelected((prev) => (prev === path ? null : path));
  };

  const handleDoubleClick = (e) => {
    runAnimated(() => zoomAtPoint(BUTTON_ZOOM_STEP, e.clientX, e.clientY));
  };

  const jumpToMatch = (path) => {
    setSelected(path);
    runAnimated(() => centerOnNode(path, Math.max(transform.scale, 1.2)));
    setQuery('');
  };

  /* ---- keyboard shortcuts ---- */
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA';

      if (e.key === 'Escape') {
        if (isFullscreen) setIsFullscreen(false);
        else if (query) setQuery('');
        else if (selected) setSelected(null);
        return;
      }
      if (typing) return;

      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        stepZoom(BUTTON_ZOOM_STEP);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        stepZoom(1 / BUTTON_ZOOM_STEP);
      } else if (e.key === '0') {
        e.preventDefault();
        fitToScreen(true);
      } else if (e.key === 'f') {
        e.preventDefault();
        setIsFullscreen((v) => !v);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        panBy(0, PAN_STEP);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        panBy(0, -PAN_STEP);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        panBy(PAN_STEP, 0);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        panBy(-PAN_STEP, 0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, query, selected, stepZoom, fitToScreen, panBy]);

  /* ---- export ---- */
  const buildExportClone = useCallback(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return null;
    const clone = svgEl.cloneNode(true);
    inlineComputedStyles(svgEl, clone);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(width));
    clone.setAttribute('height', String(height));
    clone.setAttribute('viewBox', `0 0 ${width} ${height}`);
    const g = clone.querySelector('[data-graph-root]');
    if (g) g.removeAttribute('transform');
    return clone;
  }, [width, height]);

  const exportSVG = useCallback(() => {
    const clone = buildExportClone();
    if (!clone) return;
    const src = new XMLSerializer().serializeToString(clone);
    const blob = new Blob([src], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dependency-graph.svg';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setShowExportMenu(false);
  }, [buildExportClone]);

  const exportPNG = useCallback(() => {
    const clone = buildExportClone();
    if (!clone) return;
    const src = new XMLSerializer().serializeToString(clone);
    const svg64 = window.btoa(unescape(encodeURIComponent(src)));
    const img = new Image();
    img.onload = () => {
      const scaleFactor = 2; // retina-ish output
      const canvas = document.createElement('canvas');
      canvas.width = width * scaleFactor;
      canvas.height = height * scaleFactor;
      const ctx = canvas.getContext('2d');
      const bg = getComputedStyle(containerRef.current || document.body).getPropertyValue('background-color') || '#0a0a0b';
      ctx.fillStyle = bg.trim() || '#0a0a0b';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scaleFactor, scaleFactor);
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'dependency-graph.png';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 'image/png');
    };
    img.src = 'data:image/svg+xml;base64,' + svg64;
    setShowExportMenu(false);
  }, [buildExportClone, width, height]);

  /* ---- minimap interaction ---- */
  const miniScale = Math.min(MINI_MAX_W / width, MINI_MAX_H / height);
  const miniW = width * miniScale;
  const miniH = height * miniScale;
  const viewport = containerSize.w
    ? {
        x: clamp((-transform.x / transform.scale) * miniScale, 0, miniW),
        y: clamp((-transform.y / transform.scale) * miniScale, 0, miniH),
        w: clamp((containerSize.w / transform.scale) * miniScale, 0, miniW),
        h: clamp((containerSize.h / transform.scale) * miniScale, 0, miniH),
      }
    : null;

  const navigateFromMinimap = (e) => {
    const el = miniRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const mx = clamp(e.clientX - rect.left, 0, miniW);
    const my = clamp(e.clientY - rect.top, 0, miniH);
    const graphX = mx / miniScale;
    const graphY = my / miniScale;
    const cw = containerRef.current?.clientWidth || 0;
    const ch = containerRef.current?.clientHeight || 0;
    setTransform((t) => ({ scale: t.scale, x: cw / 2 - graphX * t.scale, y: ch / 2 - graphY * t.scale }));
  };

  const [miniDragging, setMiniDragging] = useState(false);
  useEffect(() => {
    if (!miniDragging) return;
    const onMove = (e) => navigateFromMinimap(e);
    const onUp = () => setMiniDragging(false);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [miniDragging]);

  if (graph.nodes.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-bg-border p-12 text-center">
        <p className="text-sm text-text-secondary">No dependency graph yet. Build one to see how files relate.</p>
      </div>
    );
  }

  const zoomPct = Math.round(transform.scale * 100);
  const transitionClass = isAnimating ? 'transition-transform duration-300 ease-out' : '';

  const graphPanel = (
    <div
      ref={containerRef}
      onMouseDown={handleMouseDown}
      onDoubleClick={handleDoubleClick}
      className={`relative min-w-0 flex-1 select-none overflow-hidden rounded-2xl border border-bg-border bg-bg-surface focus:outline-none ${
        isPanning ? 'cursor-grabbing' : 'cursor-grab'
      }`}
      style={isFullscreen ? { height: '100%' } : { height: 'min(60vh, 560px)' }}
      tabIndex={0}
      role="application"
      aria-label="Dependency graph. Use arrow keys to pan, plus and minus to zoom."
    >
      <svg ref={svgRef} width="100%" height="100%">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="fill-bg-border" />
          </marker>
          <marker id="arrow-cycle" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="#f87171" />
          </marker>
        </defs>

        <g data-graph-root transform={`translate(${transform.x}, ${transform.y}) scale(${transform.scale})`} className={transitionClass}>
          {graph.edges.map((e, i) => {
            const from = positions.get(e.from);
            const to = positions.get(e.to);
            if (!from || !to) return null;
            const isCycle = cycleEdges.has(`${e.from}=>${e.to}`);
            const searching = query.trim().length > 0;
            const dimmedBySearch = searching && !(matchSet.has(e.from) || matchSet.has(e.to));
            const dimmedBySelection = connected && !(connected.all.has(e.from) && connected.all.has(e.to));
            const dimmed = searching ? dimmedBySearch : dimmedBySelection;
            return (
              <line
                key={i}
                x1={from.x + NODE_WIDTH}
                y1={from.y + NODE_HEIGHT / 2}
                x2={to.x}
                y2={to.y + NODE_HEIGHT / 2}
                stroke={isCycle ? '#f87171' : dimmed ? '#27272a' : '#6366f1'}
                strokeWidth={isCycle ? 1.75 : dimmed ? 1 : 1.5}
                strokeDasharray={isCycle ? '4 3' : undefined}
                markerEnd={isCycle ? 'url(#arrow-cycle)' : 'url(#arrow)'}
                opacity={dimmed ? 0.25 : isCycle ? 0.9 : 0.8}
              />
            );
          })}

          {graph.nodes.map((n) => {
            const pos = positions.get(n.path);
            if (!pos) return null;
            const isSelected = selected === n.path;
            const isCycle = cycleNodes.has(n.path);
            const searching = query.trim().length > 0;
            const isMatch = matchSet.has(n.path);
            const dimmed = searching ? !isMatch : connected && !connected.all.has(n.path);
            const groupColor = colorForGroup(folderGroup(n.path));

            return (
              <g
                key={n.path}
                transform={`translate(${pos.x}, ${pos.y})`}
                onClick={() => handleNodeClick(n.path)}
                className="cursor-pointer"
                opacity={dimmed ? 0.3 : 1}
              >
                <title>{n.path}</title>
                <rect
                  width={NODE_WIDTH}
                  height={NODE_HEIGHT}
                  rx={8}
                  className={isSelected ? 'fill-accent' : 'fill-bg-elevated'}
                  stroke={isCycle ? '#f87171' : isSelected ? '#818cf8' : '#27272a'}
                  strokeWidth={isCycle ? 1.75 : 1}
                  strokeDasharray={isCycle ? '3 2' : undefined}
                />
                <rect x={0} y={0} width={4} height={NODE_HEIGHT} rx={2} fill={groupColor} />
                <text x={14} y={NODE_HEIGHT / 2 + 4} className={`text-[11px] ${isSelected ? 'fill-white' : 'fill-zinc-200'}`}>
                  {basename(n.path).slice(0, 17)}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      {/* Search */}
      <div className="absolute left-3 top-3 w-[calc(100%-5.5rem)] max-w-xs">
        <div className="flex items-center gap-2 rounded-lg border border-bg-border bg-bg-elevated/95 px-2.5 py-1.5 shadow-lg backdrop-blur">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-text-muted">
            <circle cx="11" cy="11" r="7" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            ref={searchInputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search files... ( / )"
            className="w-full bg-transparent text-[11px] text-text-primary placeholder:text-text-muted focus:outline-none"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="shrink-0 text-text-muted hover:text-text-primary">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}
        </div>
        {matches.length > 0 && (
          <ul className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-bg-border bg-bg-elevated/95 py-1 text-[11px] shadow-lg backdrop-blur">
            {matches.map((m) => (
              <li key={m.path}>
                <button
                  type="button"
                  onClick={() => jumpToMatch(m.path)}
                  className="block w-full truncate px-2.5 py-1 text-left font-mono text-text-secondary hover:bg-bg-surface hover:text-text-primary"
                  title={m.path}
                >
                  {m.path}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Fullscreen toggle */}
      <button
        type="button"
        onClick={() => setIsFullscreen((v) => !v)}
        aria-label={isFullscreen ? 'Exit fullscreen' : 'Open fullscreen'}
        title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Open fullscreen (F)'}
        className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-lg border border-bg-border bg-bg-elevated/95 text-text-primary shadow-lg backdrop-blur hover:bg-bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        {isFullscreen ? (
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 3v3a2 2 0 0 1-2 2H3" />
            <path d="M21 8h-3a2 2 0 0 1-2-2V3" />
            <path d="M3 16h3a2 2 0 0 1 2 2v3" />
            <path d="M16 21v-3a2 2 0 0 1 2-2h3" />
          </svg>
        ) : (
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 3H5a2 2 0 0 0-2 2v3" />
            <path d="M16 3h3a2 2 0 0 1 2 2v3" />
            <path d="M8 21H5a2 2 0 0 1-2-2v-3" />
            <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
          </svg>
        )}
      </button>

      {/* Export */}
      <div className="absolute right-3 top-14">
        <button
          type="button"
          onClick={() => setShowExportMenu((v) => !v)}
          aria-label="Export graph"
          title="Export graph"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-bg-border bg-bg-elevated/95 text-text-primary shadow-lg backdrop-blur hover:bg-bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
        </button>
        {showExportMenu && (
          <div className="absolute right-0 mt-1 w-32 overflow-hidden rounded-lg border border-bg-border bg-bg-elevated/95 shadow-lg backdrop-blur">
            <button type="button" onClick={exportSVG} className="block w-full px-3 py-2 text-left text-[11px] text-text-primary hover:bg-bg-surface">
              Download SVG
            </button>
            <button type="button" onClick={exportPNG} className="block w-full px-3 py-2 text-left text-[11px] text-text-primary hover:bg-bg-surface">
              Download PNG
            </button>
          </div>
        )}
      </div>

      {/* Zoom controls */}
      <div className="absolute bottom-3 right-3 flex flex-col items-stretch gap-1 rounded-xl border border-bg-border bg-bg-elevated/95 p-1 shadow-lg backdrop-blur">
        <button type="button" onClick={() => stepZoom(BUTTON_ZOOM_STEP)} aria-label="Zoom in" className="flex h-8 w-8 items-center justify-center rounded-lg text-text-primary hover:bg-bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </button>
        <div className="text-center text-[10px] text-text-secondary">{zoomPct}%</div>
        <button type="button" onClick={() => stepZoom(1 / BUTTON_ZOOM_STEP)} aria-label="Zoom out" className="flex h-8 w-8 items-center justify-center rounded-lg text-text-primary hover:bg-bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </button>
        <div className="my-0.5 h-px bg-bg-border" />
        <button type="button" onClick={() => fitToScreen(true)} aria-label="Fit to screen" title="Fit to screen (0)" className="flex h-8 w-8 items-center justify-center rounded-lg text-text-primary hover:bg-bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 3H5a2 2 0 0 0-2 2v3" />
            <path d="M16 3h3a2 2 0 0 1 2 2v3" />
            <path d="M8 21H5a2 2 0 0 1-2-2v-3" />
            <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
          </svg>
        </button>
      </div>

      {/* Minimap */}
      <div className="absolute bottom-3 left-3 overflow-hidden rounded-lg border border-bg-border bg-bg-elevated/95 shadow-lg backdrop-blur">
        <svg
          ref={miniRef}
          width={miniW}
          height={miniH}
          onMouseDown={(e) => {
            setMiniDragging(true);
            navigateFromMinimap(e);
          }}
          className="cursor-crosshair"
        >
          {graph.edges.map((e, i) => {
            const from = positions.get(e.from);
            const to = positions.get(e.to);
            if (!from || !to) return null;
            return (
              <line
                key={i}
                x1={(from.x + NODE_WIDTH) * miniScale}
                y1={(from.y + NODE_HEIGHT / 2) * miniScale}
                x2={to.x * miniScale}
                y2={(to.y + NODE_HEIGHT / 2) * miniScale}
                stroke="#3f3f46"
                strokeWidth={0.5}
              />
            );
          })}
          {graph.nodes.map((n) => {
            const pos = positions.get(n.path);
            if (!pos) return null;
            return (
              <rect
                key={n.path}
                x={pos.x * miniScale}
                y={pos.y * miniScale}
                width={Math.max(NODE_WIDTH * miniScale, 1.5)}
                height={Math.max(NODE_HEIGHT * miniScale, 1.5)}
                fill={cycleNodes.has(n.path) ? '#f87171' : colorForGroup(folderGroup(n.path))}
                opacity={0.85}
              />
            );
          })}
          {viewport && (
            <rect x={viewport.x} y={viewport.y} width={viewport.w} height={viewport.h} fill="rgba(99,102,241,0.15)" stroke="#818cf8" strokeWidth={1} />
          )}
        </svg>
      </div>

      <p className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] text-text-muted">
        Scroll/pinch to zoom &middot; drag to pan &middot; arrows to nudge &middot; F for fullscreen
      </p>
    </div>
  );

  const legendPanel = showLegend && groups.size > 0 && (
    <div className="rounded-2xl border border-bg-border bg-bg-surface p-3 text-xs">
      <div className="mb-2 flex items-center justify-between">
        <p className="font-medium text-text-secondary">Folders</p>
        <button type="button" onClick={() => setShowLegend(false)} className="text-text-muted hover:text-text-primary" aria-label="Hide legend">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
      <ul className="custom-scrollbar max-h-28 space-y-1 overflow-y-auto pr-1">
        {[...groups.entries()].map(([g, color]) => (
          <li key={g} className="flex items-center gap-2 truncate">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: color }} />
            <span className="truncate font-mono text-text-muted">{g}</span>
          </li>
        ))}
      </ul>
      {cycleNodes.size > 0 && (
        <div className="mt-3 flex items-center gap-2 border-t border-bg-border pt-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-sm border border-dashed" style={{ borderColor: '#f87171' }} />
          <span className="text-text-muted">{cycleNodes.size} file{cycleNodes.size === 1 ? '' : 's'} in a circular dependency</span>
        </div>
      )}
    </div>
  );

  const sidePanel = (
    <div className="w-full shrink-0 rounded-2xl border border-bg-border bg-bg-surface p-4 text-xs lg:w-64">
      {!selected ? (
        <p className="text-text-secondary">Click a file to see what it depends on and what depends on it.</p>
      ) : (
        <div className="custom-scrollbar max-h-[40vh] overflow-y-auto pr-1 lg:max-h-full lg:h-full">
          <div className="flex items-start justify-between gap-2">
            <p className="break-all font-mono text-text-primary">{selected}</p>
            {cycleNodes.has(selected) && (
              <span className="shrink-0 rounded-full border border-red-400/40 bg-red-400/10 px-1.5 py-0.5 text-[10px] text-red-400">cycle</span>
            )}
          </div>

          <p className="mb-1 mt-4 font-medium text-text-secondary">Depends on ({connected.dependsOn.length})</p>
          <ul className="space-y-1">
            {connected.dependsOn.map((p) => (
              <li key={p} className="break-all font-mono text-text-muted">
                {p}
              </li>
            ))}
          </ul>

          <p className="mb-1 mt-4 font-medium text-text-secondary">Depended on by ({connected.dependedOnBy.length})</p>
          <ul className="space-y-1">
            {connected.dependedOnBy.map((p) => (
              <li key={p} className="break-all font-mono text-text-muted">
                {p}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!showLegend && (
        <button type="button" onClick={() => setShowLegend(true)} className="mt-4 text-[11px] text-accent hover:underline">
          Show folder legend
        </button>
      )}
    </div>
  );

  if (isFullscreen) {
    return (
      <div className="fixed inset-0 z-[100] flex flex-col gap-3 bg-bg-surface/98 p-4 backdrop-blur-sm">
        <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
          {graphPanel}
          <div className="flex w-full shrink-0 flex-col gap-3 lg:w-64">
            {legendPanel}
            <div className="min-h-0 flex-1 overflow-hidden">{sidePanel}</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-4 lg:h-[70vh] lg:flex-row">
      {graphPanel}
      <div className="flex w-full shrink-0 flex-col gap-4 lg:w-64">
        {legendPanel}
        {sidePanel}
      </div>
    </div>
  );
}