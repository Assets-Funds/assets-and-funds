import * as React from 'react';

/**
 * Etiqueta de estado en versalitas.
 */
export interface BadgeProps { tone?: 'neutral'|'primary'|'positive'|'negative'|'warning'; variant?: 'soft'|'outline'|'solid'; children: React.ReactNode; style?: React.CSSProperties; }

export declare function Badge(props: BadgeProps): React.JSX.Element;
