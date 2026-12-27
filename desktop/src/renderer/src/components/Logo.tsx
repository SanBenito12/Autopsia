import { useId } from 'react';

const LETTER = 'M21 3H43L56.500 61H41L38.600 49.500H25.400L23 61H7.500ZM32 17L27.600 38H36.400Z';
const SCALPEL = 'M-29.500 -3.800H-3L-1 -2.800V2.800L-3 3.800H-28Q-31 3.800 -31 1V-2.300Q-31 -3.800 -29.500 -3.800ZM1.200 -2.800H5L8 -5.200H33Q28 5.400 15 5.800 8.500 6 5 2.800H1.200Z';
const GRIP = 'M-14 -3.8V3.8M-11 -3.8V3.8M-8 -3.8V3.8';
const TILT = 'translate(31.5 39) rotate(-28)';

/** La «A» cortada por un bisturí. La letra toma el color del texto. */
export function Logo() {
  const cut = useId();
  return (
    <svg className="logo" viewBox="0 0 64 64" aria-hidden="true">
      <mask id={cut}>
        <path fill="white" fillRule="evenodd" d={LETTER} />
        <path d={SCALPEL} transform={TILT} stroke="black" strokeWidth="5.4" />
      </mask>
      <rect width="64" height="64" fill="currentColor" mask={`url(#${cut})`} />
      <g transform={TILT}>
        <path className="logo-scalpel" d={SCALPEL} />
        <path className="logo-grip" d={GRIP} />
      </g>
    </svg>
  );
}
