import { useEffect, useRef, useState, type PointerEvent } from 'react';

interface HangingAcmLogoProps {
  lampOn: boolean;
  onToggleLamp: () => void;
}

const DUST_MOTES = [
  { x: 155, y: 135, r: 1.4, delay: '0s', dur: '5.5s' },
  { x: 350, y: 148, r: 1.2, delay: '1.2s', dur: '6.2s' },
  { x: 215, y: 210, r: 1.6, delay: '0.6s', dur: '4.8s' },
  { x: 305, y: 195, r: 1.3, delay: '2.1s', dur: '5.9s' },
  { x: 255, y: 280, r: 1.5, delay: '1.5s', dur: '6.5s' },
  { x: 190, y: 315, r: 1.1, delay: '2.8s', dur: '5.2s' },
  { x: 330, y: 305, r: 1.2, delay: '0.9s', dur: '5.7s' },
];

const GLITTER_SPARKS = [
  { left: '6%', top: '20%', size: 5.5, delay: '0s', dur: '2.6s' },
  { left: '16%', top: '58%', size: 4, delay: '0.7s', dur: '3.1s' },
  { left: '28%', top: '26%', size: 5, delay: '1.3s', dur: '2.4s' },
  { left: '42%', top: '76%', size: 4.5, delay: '0.4s', dur: '2.9s' },
  { left: '53%', top: '38%', size: 6, delay: '1.9s', dur: '2.5s' },
  { left: '67%', top: '74%', size: 4, delay: '1.1s', dur: '3.0s' },
  { left: '78%', top: '28%', size: 5.5, delay: '0.3s', dur: '2.7s' },
  { left: '89%', top: '54%', size: 4.5, delay: '1.6s', dur: '2.8s' },
  { left: '95%', top: '22%', size: 4, delay: '2.2s', dur: '3.2s' },
];

const SLAB_DEPTH_OFFSETS = [-7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7];
const DIAMOND_CLIP = 'polygon(50% 2.2%, 97.8% 50%, 50% 97.8%, 2.2% 50%)';
const CHAIN_LINKS = Array.from({ length: 11 }, (_, idx) => ({
  idx,
  cy: 18 + idx * 11,
  isEdgeOn: idx % 2 === 1,
}));

export function HangingAcmLogo({
  lampOn,
  onToggleLamp,
}: HangingAcmLogoProps) {
  // Double-pendulum spring physics:
  // `angle`: cable swing angle (deg) from ceiling anchor
  // `hingeAngle`: secondary lag angle (deg) of the diamond hanging from the swivel clasp
  const stateRef = useRef({
    angle: 1.6,
    vel: 0,
    hingeAngle: 0,
    hingeVel: 0,
    spin: 0,
    spinVel: 0,
    tiltX: 0,
    dragging: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    throwVel: 0,
    moved: false,
  });

  const [render, setRender] = useState({
    angle: 1.6,
    hingeAngle: 0,
    spin: 0,
    tiltX: 0,
    dragging: false,
  });

  useEffect(() => {
    let raf = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.032, (now - lastTime) / 1000);
      lastTime = now;

      const s = stateRef.current;
      if (!s.dragging) {
        // Primary pendulum (steel wire) with subtle micro air current
        const breeze =
          Math.sin(now * 0.0012) * 1.15 + Math.sin(now * 0.0023) * 0.45;
        const stiffness = 17;
        const damping = 1.45;
        const accel = -stiffness * (s.angle - breeze) - damping * s.vel;
        s.vel += accel * dt;
        s.angle += s.vel * dt;

        // Secondary articulated hinge at the swivel clasp (natural inertia lag)
        const targetHinge = -s.vel * 0.14;
        const hingeAccel =
          -26 * (s.hingeAngle - targetHinge) - 3.6 * s.hingeVel;
        s.hingeVel += hingeAccel * dt;
        s.hingeAngle += s.hingeVel * dt;

        // Damped 3D spin around vertical wire axis
        const targetSpin = Math.round(s.spin / 360) * 360;
        const spinAccel = -12 * (s.spin - targetSpin) - 2.2 * s.spinVel;
        s.spinVel += spinAccel * dt;
        s.spin += s.spinVel * dt;

        s.tiltX += (0 - s.tiltX) * 6 * dt;
      }

      setRender({
        angle: s.angle,
        hingeAngle: s.hingeAngle,
        spin: s.spin,
        tiltX: s.tiltX,
        dragging: s.dragging,
      });

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const s = stateRef.current;
    s.dragging = true;
    s.startX = e.clientX;
    s.startY = e.clientY;
    s.lastX = e.clientX;
    s.lastTime = performance.now();
    s.throwVel = 0;
    s.moved = false;
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const s = stateRef.current;
    const now = performance.now();
    if (s.dragging) {
      const dx = e.clientX - s.startX;
      const dy = e.clientY - s.startY;
      const dt = Math.max(0.008, (now - s.lastTime) / 1000);
      const stepVx = (e.clientX - s.lastX) / dt;
      s.throwVel = s.throwVel * 0.5 + stepVx * 0.5;
      s.lastX = e.clientX;
      s.lastTime = now;

      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) s.moved = true;

      const nextAngle = Math.max(-32, Math.min(32, -dx * 0.16));
      s.hingeAngle = Math.max(-14, Math.min(14, stepVx * 0.015));
      s.angle = nextAngle;
      s.spin = Math.max(-50, Math.min(50, dx * 0.25));
      s.tiltX = Math.max(-16, Math.min(16, -dy * 0.1));
      s.vel = 0;
    } else {
      const rect = e.currentTarget.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width - 0.5;
      s.spinVel += nx * 14;
      s.vel += -nx * 7;
    }
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const s = stateRef.current;
    const wasClick = !s.moved;
    s.dragging = false;
    if (wasClick) {
      s.spinVel += 440;
      s.vel += (Math.random() > 0.5 ? 1 : -1) * 42;
      s.hingeVel += 65;
    } else {
      // Carry release momentum into realistic swing
      s.vel = Math.max(-140, Math.min(140, -s.throwVel * 0.14));
      s.spinVel += Math.max(-180, Math.min(180, s.throwVel * 0.22));
    }
  };

  // Grounded floor shadow & spotlight sheen tracking pendulum motion
  const shadowOffsetX = -render.angle * 2.1;
  const shadowScale = Math.max(0.76, 1 - Math.abs(render.angle) * 0.008);

  // Specular sheen angle shift as diamond swings/spins
  const sheenPos = 50 + Math.sin(((render.spin + render.angle) * Math.PI) / 180) * 38;

  return (
    <div className="relative flex w-full max-w-[520px] flex-col items-center select-none">
      {/* 520x500 optical stage */}
      <div className="relative h-[440px] w-full sm:h-[490px]">
        {/* SVG Volumetric Spotlight Beams, Dynamic Suspension Cable & Hardware */}
        <svg
          viewBox="0 0 520 500"
          preserveAspectRatio="xMidYMin meet"
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
        >
          <defs>
            <linearGradient
              id="spotBeamLeft"
              gradientUnits="userSpaceOnUse"
              x1="84"
              y1="52"
              x2="375"
              y2="430"
            >
              <stop offset="0%" stopColor="#f0f9ff" stopOpacity="0.65" />
              <stop offset="18%" stopColor="#bae6fd" stopOpacity="0.3" />
              <stop offset="52%" stopColor="#7dd3fc" stopOpacity="0.14" />
              <stop offset="82%" stopColor="#38bdf8" stopOpacity="0.04" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
            </linearGradient>

            <linearGradient
              id="spotBeamRight"
              gradientUnits="userSpaceOnUse"
              x1="436"
              y1="52"
              x2="145"
              y2="430"
            >
              <stop offset="0%" stopColor="#f0f9ff" stopOpacity="0.65" />
              <stop offset="18%" stopColor="#bae6fd" stopOpacity="0.3" />
              <stop offset="52%" stopColor="#7dd3fc" stopOpacity="0.14" />
              <stop offset="82%" stopColor="#38bdf8" stopOpacity="0.04" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
            </linearGradient>

            <linearGradient
              id="spotCoreLeft"
              gradientUnits="userSpaceOnUse"
              x1="84"
              y1="52"
              x2="310"
              y2="340"
            >
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.58" />
              <stop offset="40%" stopColor="#e0f2fe" stopOpacity="0.17" />
              <stop offset="100%" stopColor="#bae6fd" stopOpacity="0" />
            </linearGradient>

            <linearGradient
              id="spotCoreRight"
              gradientUnits="userSpaceOnUse"
              x1="436"
              y1="52"
              x2="210"
              y2="340"
            >
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.58" />
              <stop offset="40%" stopColor="#e0f2fe" stopOpacity="0.17" />
              <stop offset="100%" stopColor="#bae6fd" stopOpacity="0" />
            </linearGradient>

            <linearGradient id="chainMetal" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={lampOn ? '#f4f4f5' : '#52525b'} />
              <stop offset="45%" stopColor={lampOn ? '#bae6fd' : '#3f3f46'} />
              <stop offset="80%" stopColor={lampOn ? '#71717a' : '#27272a'} />
              <stop offset="100%" stopColor={lampOn ? '#d4d4d8' : '#3f3f46'} />
            </linearGradient>

            <linearGradient id="chainCoreMetal" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={lampOn ? '#52525b' : '#18181b'} />
              <stop offset="45%" stopColor={lampOn ? '#f4f4f5' : '#52525b'} />
              <stop offset="100%" stopColor={lampOn ? '#3f3f46' : '#18181b'} />
            </linearGradient>

            <radialGradient id="floorPoolGrad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.3" />
              <stop offset="45%" stopColor="#7dd3fc" stopOpacity="0.11" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
            </radialGradient>

            <filter id="beamSoft" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="12" />
            </filter>
            <filter id="beamCore" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="5" />
            </filter>
            <filter id="lensGlow" x="-100%" y="-100%" width="300%" height="300%">
              <feGaussianBlur stdDeviation="6" />
            </filter>
          </defs>

          {/* Volumetric Cones starting at each spotlight lens */}
          <g
            className={`transition-opacity duration-500 ${
              lampOn ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <ellipse
              cx="260"
              cy="458"
              rx="190"
              ry="28"
              fill="url(#floorPoolGrad)"
            />

            <polygon
              points="75,59 93,44 435,380 285,465"
              fill="url(#spotBeamLeft)"
              filter="url(#beamSoft)"
            />
            <polygon
              points="427,44 445,59 235,465 85,380"
              fill="url(#spotBeamRight)"
              filter="url(#beamSoft)"
            />

            <polygon
              points="78,56 90,47 355,340 245,385"
              fill="url(#spotCoreLeft)"
              filter="url(#beamCore)"
            />
            <polygon
              points="430,47 442,56 275,385 165,340"
              fill="url(#spotCoreRight)"
              filter="url(#beamCore)"
            />

            {DUST_MOTES.map((m, i) => (
              <circle
                key={i}
                cx={m.x}
                cy={m.y}
                r={m.r}
                fill="#e0f2fe"
                opacity="0.45"
              >
                <animate
                  attributeName="cy"
                  values={`${m.y};${m.y - 14};${m.y}`}
                  dur={m.dur}
                  begin={m.delay}
                  repeatCount="indefinite"
                />
                <animate
                  attributeName="opacity"
                  values="0.15;0.58;0.15"
                  dur={m.dur}
                  begin={m.delay}
                  repeatCount="indefinite"
                />
              </circle>
            ))}
          </g>

          {/* Realistic Bolted Ceiling Mount, 3D Interlocking Steel Chain & Swivel Shackle */}
          <g>
            {/* Bolted ceiling anchor bracket */}
            <rect
              x="240"
              y="0"
              width="40"
              height="6"
              rx="2"
              fill="#27272a"
              stroke="#3f3f46"
              strokeWidth="0.8"
            />
            <circle cx="247" cy="3" r="1.4" fill="#71717a" />
            <circle cx="273" cy="3" r="1.4" fill="#71717a" />
            {/* Fixed upper clevis bracket + pin */}
            <path
              d="M 254,6 L 254,10 A 6,6 0 0,0 266,10 L 266,6"
              fill="none"
              stroke={lampOn ? '#a1a1aa' : '#52525b'}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <line
              x1="253"
              y1="9.5"
              x2="267"
              y2="9.5"
              stroke={lampOn ? '#e4e4e7' : '#52525b'}
              strokeWidth="1.8"
              strokeLinecap="round"
            />

            {/* Swinging interlocking chain rotated around top anchor */}
            <g transform={`rotate(${render.angle} 260 0)`}>
              {/* Even front-facing forged oval chain links */}
              {CHAIN_LINKS.filter((l) => !l.isEdgeOn).map(({ idx, cy }) => (
                <g key={idx}>
                  <ellipse
                    cx="260"
                    cy={cy}
                    rx="3.9"
                    ry="6.8"
                    fill="none"
                    stroke="#09090b"
                    strokeWidth="3.8"
                  />
                  <ellipse
                    cx="260"
                    cy={cy}
                    rx="3.9"
                    ry="6.8"
                    fill="none"
                    stroke="url(#chainMetal)"
                    strokeWidth="2.4"
                  />
                  <path
                    d={`M 257,${cy - 4.5} A 3.9,6.8 0 0,0 257,${cy + 4.5}`}
                    fill="none"
                    stroke={
                      lampOn
                        ? 'rgba(255,255,255,0.65)'
                        : 'rgba(161,161,170,0.18)'
                    }
                    strokeWidth="0.7"
                    strokeLinecap="round"
                  />
                </g>
              ))}

              {/* Odd edge-on interlocking steel links */}
              {CHAIN_LINKS.filter((l) => l.isEdgeOn).map(({ idx, cy }) => (
                <g key={idx}>
                  <line
                    x1="260"
                    y1={cy - 6.4}
                    x2="260"
                    y2={cy + 6.4}
                    stroke="#09090b"
                    strokeWidth="4.2"
                    strokeLinecap="round"
                  />
                  <line
                    x1="260"
                    y1={cy - 6.4}
                    x2="260"
                    y2={cy + 6.4}
                    stroke="url(#chainCoreMetal)"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                  />
                  <line
                    x1="259.4"
                    y1={cy - 5.2}
                    x2="259.4"
                    y2={cy + 5.2}
                    stroke={
                      lampOn
                        ? 'rgba(255,255,255,0.75)'
                        : 'rgba(161,161,170,0.22)'
                    }
                    strokeWidth="0.7"
                    strokeLinecap="round"
                  />
                </g>
              ))}

              {/* Ball-bearing barrel swivel + U-shackle clasp meeting top vertex */}
              <g transform={`rotate(${render.hingeAngle * 0.45} 260 135)`}>
                {/* Upper swivel eye hooking into bottom oval link */}
                <circle
                  cx="260"
                  cy="135.5"
                  r="3.2"
                  fill="#18181b"
                  stroke={lampOn ? '#e4e4e7' : '#52525b'}
                  strokeWidth="1.7"
                />
                {/* Machined swivel barrel */}
                <rect
                  x="256.5"
                  y="138"
                  width="7"
                  height="6.5"
                  rx="1.8"
                  fill="url(#chainCoreMetal)"
                  stroke="#09090b"
                  strokeWidth="0.8"
                />
                {/* Swivel collar groove */}
                <line
                  x1="257"
                  y1="141.2"
                  x2="263"
                  y2="141.2"
                  stroke="#18181b"
                  strokeWidth="0.9"
                />
                {/* U-shackle bail & pin gripping the diamond apex */}
                <path
                  d="M 255.8,144.5 L 255.8,149.5 A 4.2,4.2 0 0,0 264.2,149.5 L 264.2,144.5"
                  fill="none"
                  stroke={lampOn ? '#d4d4d8' : '#52525b'}
                  strokeWidth="1.9"
                  strokeLinecap="round"
                />
                <line
                  x1="254.5"
                  y1="149.5"
                  x2="265.5"
                  y2="149.5"
                  stroke={lampOn ? '#f4f4f5' : '#71717a'}
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </g>
            </g>
          </g>

          {/* Left Studio Spotlight Fixture */}
          <g>
            <rect x="46" y="0" width="32" height="6" rx="2" fill="#27272a" />
            <line
              x1="62"
              y1="6"
              x2="62"
              y2="26"
              stroke="#52525b"
              strokeWidth="3"
            />
            <g transform="translate(62 26) rotate(50)">
              <rect
                x="-22"
                y="-11"
                width="10"
                height="22"
                rx="2"
                fill="#18181b"
                stroke="#3f3f46"
              />
              <rect
                x="-12"
                y="-13"
                width="34"
                height="26"
                rx="3"
                fill="#27272a"
                stroke="#52525b"
              />
              <polygon
                points="22,-15 32,-18 32,18 22,15"
                fill="#18181b"
                stroke="#52525b"
              />
              <ellipse
                cx="30"
                cy="0"
                rx="4"
                ry="13"
                fill={lampOn ? '#ffffff' : '#3f3f46'}
              />
              {lampOn && (
                <ellipse
                  cx="31"
                  cy="0"
                  rx="8"
                  ry="16"
                  fill="#bae6fd"
                  opacity="0.75"
                  filter="url(#lensGlow)"
                />
              )}
              <circle
                cx="-5"
                cy="-8"
                r="1.5"
                fill={lampOn ? '#7dd3fc' : '#38bdf8'}
              >
                {!lampOn && (
                  <animate
                    attributeName="opacity"
                    values="0.35;0.95;0.35"
                    dur="2.2s"
                    repeatCount="indefinite"
                  />
                )}
              </circle>
            </g>
            <circle cx="62" cy="26" r="3" fill="#71717a" />
          </g>

          {/* Right Studio Spotlight Fixture */}
          <g>
            <rect x="442" y="0" width="32" height="6" rx="2" fill="#27272a" />
            <line
              x1="458"
              y1="6"
              x2="458"
              y2="26"
              stroke="#52525b"
              strokeWidth="3"
            />
            <g transform="translate(458 26) scale(-1 1) rotate(50)">
              <rect
                x="-22"
                y="-11"
                width="10"
                height="22"
                rx="2"
                fill="#18181b"
                stroke="#3f3f46"
              />
              <rect
                x="-12"
                y="-13"
                width="34"
                height="26"
                rx="3"
                fill="#27272a"
                stroke="#52525b"
              />
              <polygon
                points="22,-15 32,-18 32,18 22,15"
                fill="#18181b"
                stroke="#52525b"
              />
              <ellipse
                cx="30"
                cy="0"
                rx="4"
                ry="13"
                fill={lampOn ? '#ffffff' : '#3f3f46'}
              />
              {lampOn && (
                <ellipse
                  cx="31"
                  cy="0"
                  rx="8"
                  ry="16"
                  fill="#bae6fd"
                  opacity="0.75"
                  filter="url(#lensGlow)"
                />
              )}
              <circle
                cx="-5"
                cy="-8"
                r="1.5"
                fill={lampOn ? '#7dd3fc' : '#38bdf8'}
              >
                {!lampOn && (
                  <animate
                    attributeName="opacity"
                    values="0.35;0.95;0.35"
                    dur="2.2s"
                    repeatCount="indefinite"
                  />
                )}
              </circle>
            </g>
            <circle cx="458" cy="26" r="3" fill="#71717a" />
          </g>
        </svg>

        {/* Invisible clickable hitboxes over both spotlights */}
        <button
          type="button"
          onClick={onToggleLamp}
          aria-label="Toggle left spotlight"
          title={lampOn ? 'Click to switch spotlights off' : 'Click to switch spotlights on'}
          className="absolute left-[4%] top-0 z-30 h-16 w-24 cursor-pointer rounded-full focus:outline-none"
        />
        <button
          type="button"
          onClick={onToggleLamp}
          aria-label="Toggle right spotlight"
          title={lampOn ? 'Click to switch spotlights off' : 'Click to switch spotlights on'}
          className="absolute right-[4%] top-0 z-30 h-16 w-24 cursor-pointer rounded-full focus:outline-none"
        />

        {/* Articulated Double-Pendulum Hanging ACM Logo */}
        <div className="relative z-20 flex h-full w-full flex-col items-center">
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            style={{
              transformOrigin: 'top center',
              transform: `rotate(${render.angle}deg)`,
              perspective: '1000px',
            }}
            className={`flex flex-col items-center ${
              render.dragging ? 'cursor-grabbing' : 'cursor-grab'
            }`}
          >
            {/* Invisible spacer matching exact SVG cableLen so hinge sits on clasp */}
            <div className="h-[146px] w-10" />

            {/* Secondary Clasp Hinge + Solid 3D Extruded Spin/Tilt Plaque */}
            <div
              style={{
                transformOrigin: 'top center',
                transform: `rotate(${render.hingeAngle}deg) rotateY(${render.spin}deg) rotateX(${render.tiltX}deg)`,
                transformStyle: 'preserve-3d',
              }}
              className="relative h-44 w-44 sm:h-52 sm:w-52"
            >
              {/* Soft cross-lit halo behind 3D plaque */}
              <div
                aria-hidden="true"
                style={{ transform: 'translateZ(-28px)' }}
                className={`pointer-events-none absolute inset-4 rounded-full blur-2xl transition-opacity duration-500 ${
                  lampOn ? 'bg-sky-200/35 opacity-100' : 'opacity-0'
                }`}
              />

              {/* Solid Engraved Brushed-Metal Back Plate */}
              <div
                aria-hidden="true"
                style={{
                  transform: 'translateZ(-8px) rotateY(180deg)',
                  backfaceVisibility: 'hidden',
                  clipPath: DIAMOND_CLIP,
                }}
                className={`pointer-events-none absolute inset-0 transition-colors duration-700 ${
                  lampOn
                    ? 'bg-gradient-to-br from-slate-700 via-slate-900 to-zinc-950'
                    : 'bg-gradient-to-br from-zinc-800 via-zinc-900 to-zinc-950'
                }`}
              >
                <img
                  src={`${import.meta.env.BASE_URL}acm-logo.png`}
                  alt=""
                  draggable={false}
                  className={`h-full w-full object-contain transition-[filter,opacity] duration-700 ${
                    lampOn
                      ? 'opacity-45 grayscale brightness-75 contrast-125'
                      : 'opacity-20 grayscale brightness-50'
                  }`}
                />
              </div>

              {/* 16px Solid Extruded Metallic Slab Slices (z = -7px .. +7px) */}
              {SLAB_DEPTH_OFFSETS.map((z) => {
                const isBevel = Math.abs(z) >= 6;
                const background = lampOn
                  ? isBevel
                    ? 'linear-gradient(135deg, #bae6fd 0%, #38bdf8 38%, #1e3a8a 75%, #7dd3fc 100%)'
                    : 'linear-gradient(135deg, #60a5fa 0%, #1e40af 45%, #0f172a 82%, #2563eb 100%)'
                  : isBevel
                    ? 'linear-gradient(135deg, #52525b 0%, #27272a 55%, #3f3f46 100%)'
                    : 'linear-gradient(135deg, #27272a 0%, #18181b 60%, #27272a 100%)';

                return (
                  <div
                    key={z}
                    aria-hidden="true"
                    style={{
                      transform: `translateZ(${z}px)`,
                      clipPath: DIAMOND_CLIP,
                      background,
                    }}
                    className="pointer-events-none absolute inset-0"
                  />
                );
              })}

              {/* Solid Front Face of Hanging ACM Diamond */}
              <img
                src={`${import.meta.env.BASE_URL}acm-logo.png`}
                alt="Interactive Hanging ACM Logo"
                draggable={false}
                style={{
                  transform: 'translateZ(8px)',
                  backfaceVisibility: 'hidden',
                }}
                className={`relative h-full w-full object-contain transition-[filter] duration-700 ${
                  lampOn
                    ? 'drop-shadow-[0_16px_28px_rgba(0,0,0,0.92)] drop-shadow-[0_0_24px_rgba(186,230,253,0.4)] brightness-110 contrast-105'
                    : 'drop-shadow-[0_14px_20px_rgba(0,0,0,0.95)] brightness-[0.26] contrast-110'
                }`}
              />

              {/* Crisp Machined Chamfer Rim Highlight */}
              <svg
                viewBox="0 0 100 100"
                aria-hidden="true"
                style={{
                  transform: 'translateZ(8.2px)',
                  backfaceVisibility: 'hidden',
                }}
                className="pointer-events-none absolute inset-0 h-full w-full"
              >
                <polygon
                  points="50,2.2 97.8,50 50,97.8 2.2,50"
                  fill="none"
                  stroke={
                    lampOn
                      ? 'rgba(224,242,254,0.45)'
                      : 'rgba(161,161,170,0.14)'
                  }
                  strokeWidth="0.9"
                />
              </svg>

              {/* Dynamic Spotlight Specular Sweep on Solid Front Surface */}
              {lampOn && (
                <div
                  aria-hidden="true"
                  style={{
                    transform: 'translateZ(8.4px)',
                    backfaceVisibility: 'hidden',
                    background: `linear-gradient(125deg, transparent ${sheenPos - 24}%, rgba(255,255,255,0.28) ${sheenPos}%, transparent ${sheenPos + 24}%)`,
                    clipPath: DIAMOND_CLIP,
                  }}
                  className="pointer-events-none absolute inset-0"
                />
              )}
            </div>
          </div>

          {/* Grounded shadow directly below the hanging diamond */}
          <div
            aria-hidden="true"
            style={{
              transform: `translateX(${shadowOffsetX}px) scale(${shadowScale})`,
            }}
            className={`pointer-events-none mt-auto mb-5 h-4 w-36 rounded-full bg-black/95 blur-lg transition-opacity duration-500 ${
              lampOn ? 'opacity-90' : 'opacity-10'
            }`}
          />
        </div>
      </div>

      {/* Self-Luminous Straight Double-Sized Bold ACM Full Form */}
      <div className="relative -mt-3 flex w-full flex-col items-center px-2 text-center">
        {/* Twinkling fine 4-point glitter stars rising off the text */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-x-2 -inset-y-2 overflow-visible"
        >
          {GLITTER_SPARKS.map((sp, idx) => (
            <svg
              key={idx}
              viewBox="0 0 24 24"
              style={{
                left: sp.left,
                top: sp.top,
                width: sp.size,
                height: sp.size,
                animationDelay: sp.delay,
                animationDuration: sp.dur,
              }}
              className={`animate-glitter-spark absolute ${
                lampOn ? 'opacity-100' : 'opacity-40'
              }`}
            >
              <path
                d="M12 0 L14.5 9.5 L24 12 L14.5 14.5 L12 24 L9.5 14.5 L0 12 L9.5 9.5 Z"
                fill="#f0f9ff"
              />
            </svg>
          ))}
        </div>

        <p className="relative text-balance text-3xl font-extrabold leading-tight tracking-[0.06em] uppercase transition-all duration-300 sm:text-4xl">
          {[
            { initial: 'A', rest: 'ssociation for ' },
            { initial: 'C', rest: 'omputing ' },
            { initial: 'M', rest: 'achinery' },
          ].map(({ initial, rest }) => (
            <span key={initial}>
              <span
                className={`bg-gradient-to-b bg-clip-text text-4xl font-black text-transparent sm:text-[42px] ${
                  lampOn
                    ? 'from-white via-cyan-200 to-sky-400 brightness-125'
                    : 'from-sky-300/70 to-sky-500/60'
                }`}
              >
                {initial}
              </span>
              <span
                className={`bg-gradient-to-b bg-clip-text text-transparent ${
                  lampOn
                    ? 'from-white via-sky-100 to-sky-200/80 brightness-110'
                    : 'from-zinc-400 to-zinc-600'
                }`}
              >
                {rest}
              </span>
            </span>
          ))}
        </p>
      </div>
    </div>
  );
}
