import * as React from 'react';

/**
 * Contenedor con filete de 1 px, cabecera serif opcional y pie.
 */
export interface CardProps { eyebrow?: string; title?: React.ReactNode; action?: React.ReactNode; footer?: React.ReactNode; children?: React.ReactNode; padding?: number; variant?: 'default'|'sunken'|'inverse'; style?: React.CSSProperties; }

export declare function Card(props: CardProps): React.JSX.Element;
