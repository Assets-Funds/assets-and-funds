import * as React from 'react';

/**
 * Indicador clave: overline, cifra serif grande y variación.
 */
export interface StatProps { label?: string; value: React.ReactNode; delta?: number; deltaSuffix?: string; caption?: React.ReactNode; size?: 'sm'|'md'|'lg'; style?: React.CSSProperties; }

export declare function Stat(props: StatProps): React.JSX.Element;
