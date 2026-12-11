import * as React from 'react';

/**
 * Variación con signo, color y flecha; formato es-ES.
 */
export interface DeltaProps { value: number; suffix?: string; decimals?: number; showIcon?: boolean; variant?: 'text'|'badge'; size?: 'sm'|'md'; style?: React.CSSProperties; }

export declare function Delta(props: DeltaProps): React.JSX.Element;
