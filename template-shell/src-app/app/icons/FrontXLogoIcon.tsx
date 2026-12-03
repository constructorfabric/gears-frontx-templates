import React from 'react';

/** The FrontX mark, served from public/. */
export const FrontXLogoIcon: React.FC<{ className?: string }> = ({ className = '' }) => {
  return (
    <img
      src={`${import.meta.env.BASE_URL}frontx-mark.svg`}
      width={30}
      height={30}
      alt=""
      className={className}
    />
  );
};
