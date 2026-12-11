import * as React from 'react';

/**
 * Icono de trazo Lucide (requiere lucide UMD en window); úsalo para cualquier glifo de UI.
 */
export interface IconProps { name: string; size?: number; strokeWidth?: number; color?: string; style?: React.CSSProperties; }

export declare function Icon(props: IconProps): React.JSX.Element;
