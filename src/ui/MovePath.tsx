import { useLayoutEffect, useRef, useState } from 'react';

// Both anchors are rendered by the live time grid. Calculate in its coordinates
// so the link stays attached when Forge resizes the iframe or the user scrolls.
export function MovePath({ identity }: { identity: string }) {
  const svg = useRef<SVGSVGElement>(null);
  const [path, setPath] = useState('');
  useLayoutEffect(() => {
    const layer = svg.current;
    const sheet = layer?.parentElement;
    if (!sheet || !layer) return;
    const update = () => {
      const fromBox = sheet.querySelector('.trace-origin')?.getBoundingClientRect();
      const toBox = sheet.querySelector('.trace-target')?.getBoundingClientRect();
      const matrix = layer.getScreenCTM();
      if (!fromBox || !toBox || !matrix || !matrix.a || !matrix.d) {
        setPath('');
        return;
      }
      // Browser rectangles are viewport pixels. SVG paths are in local units,
      // which differ under a scaled Jira embed or CSS zoom.
      const inverse = matrix.inverse();
      const anchor = (box: DOMRect) => {
        const center = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(inverse);
        return {
          x: center.x,
          y: center.y,
          width: box.width * Math.abs(inverse.a),
          height: box.height * Math.abs(inverse.d),
        };
      };
      const a = anchor(fromBox),
        b = anchor(toBox);
      const { x: x1, y: y1 } = a,
        { x: x2, y: y2 } = b;
      if (Math.abs(y2 - y1) < 1) {
        const sign = x1 < x2 ? 1 : -1;
        const xd1 = x1 + sign * Math.min(a.width * 0.3, 20),
          xd2 = x2 - sign * Math.min(b.width * 0.3, 20);
        const y = y1 - a.height / 2 - 1;
        setPath(
          'M ' +
            xd1 +
            ' ' +
            y +
            ' Q ' +
            (xd1 + sign * 4) +
            ' ' +
            (y - 7) +
            ' ' +
            (xd1 + sign * 12) +
            ' ' +
            (y - 7) +
            ' L ' +
            (xd2 - sign * 12) +
            ' ' +
            (y - 7) +
            ' Q ' +
            (xd2 - sign * 4) +
            ' ' +
            (y - 7) +
            ' ' +
            xd2 +
            ' ' +
            (y - 1),
        );
      } else {
        const sign = y1 < y2 ? 1 : -1;
        const from = y1 + sign * (a.height / 2 + 1),
          to = y2 - sign * (b.height / 2 + 3);
        setPath(
          'M ' +
            x1 +
            ' ' +
            from +
            ' C ' +
            x1 +
            ' ' +
            (from + to) / 2 +
            ' ' +
            x2 +
            ' ' +
            (from + to) / 2 +
            ' ' +
            x2 +
            ' ' +
            to,
        );
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(sheet);
    return () => observer.disconnect();
  }, [identity]);
  return (
    <svg className="move-path" ref={svg} aria-hidden="true">
      <defs>
        <marker
          id="arrow-head"
          markerWidth="7"
          markerHeight="7"
          refX="5"
          refY="3.5"
          orient="auto"
          markerUnits="userSpaceOnUse"
        >
          <path d="M0 0L6 3.5L0 7Z" fill="#1d43b5" />
        </marker>
      </defs>
      {path && (
        <g key={path}>
          <path d={path} stroke="white" strokeWidth="5" fill="none" />
          <path
            className="draw"
            d={path}
            pathLength="1"
            stroke="#1d43b5"
            strokeWidth="2.3"
            strokeLinecap="round"
            fill="none"
            markerEnd="url(#arrow-head)"
          />
        </g>
      )}
    </svg>
  );
}
