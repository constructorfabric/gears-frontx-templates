import React from 'react';
import frontxMark from './frontx-mark.svg';

/** The FrontX mark, an SVG file imported from this folder. */
export const FrontXLogoIcon: React.FC<{ className?: string }> = ({ className = '' }) => {
  return (
    <img
      src={frontxMark}
      width={30}
      height={30}
      alt=""
      className={className}
    />
  );
};
