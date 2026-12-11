import * as React from 'react';

/**
 * Indicador sintético de riesgo (SRI 1–7) de los documentos KID.
 */
export interface RiskScaleProps { level: 1|2|3|4|5|6|7; showLabels?: boolean; size?: 'sm'|'md'; style?: React.CSSProperties; }

export declare function RiskScale(props: RiskScaleProps): React.JSX.Element;
