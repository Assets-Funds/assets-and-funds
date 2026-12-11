import * as React from 'react';

/**
 * Ayuda breve al pasar el ratón, en tinta oscura.
 */
export interface TooltipProps { content: React.ReactNode; side?: 'top'|'bottom'; children: React.ReactNode; }

export declare function Tooltip(props: TooltipProps): React.JSX.Element;
